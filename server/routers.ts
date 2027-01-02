import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { bookings, clients, salonMembers, salons, services, users } from "../drizzle/schema";
import { describeDbQueryError, getDb, safeDbErrorCode } from "./db";
import {
  computeTrialInfo,
  createPublicBooking,
  decideSalonInDb,
  filterNotificationsForViewer,
  getPublicBooking,
  getPublicSalon,
  getPublicSalonStatus,
  getReservedIntervals,
  getReservedStarts,
  listAllBookingsForAdmin,
  listAllSalonsForAdmin,
  listBookingsForClientPhone,
  listMockNotifications,
  listPublicSalons,
  listSubscriptionPaymentsForAdmin,
  pushInAppNotification,
  recordSalonRequestedPlan,
  registerSalonInDb,
  updateBookingStatusByAdmin,
  updateSalonPlanInDb,
} from "./booking";
import {
  cancelBookingReminder,
  dispatchReminderByReference,
  getNotificationCapabilities,
  listScheduledReminders,
  scheduleBookingReminder,
  updateReminderPolicy,
} from "./notificationsHub";
import {
  getVapidPublicKey,
  isValidBase64UrlKey,
  isValidPushEndpoint,
  isWebPushConfigured,
  removePushSubscription,
  savePushSubscription,
} from "./webPush";
import {
  ensureAdminDedicatedSalon,
  getAdminAuthStatus,
  setupInitialAdminPassword,
  verifyAdminMfaOtp,
  verifyAdminPasswordAndSendOtp,
} from "./adminAuth";
import {
  changeOwnPin,
  completePhonePinSetup,
  createAccountByAdmin,
  createClientPinFromTicket,
  deleteAccountByAdmin,
  hasPhoneAccount,
  listAccountsForAdmin,
  loginWithPhonePin,
  registerPendingAccount,
  requestOtpCode,
  requestPhonePinOtp,
  resetAccountPinByAdmin,
  setAccountStatusByAdmin,
  verifyOtpCode,
  verifyPhonePinOtp,
} from "./otpAuth";
import {
  addSalonBlockedRange,
  addSalonPortfolioPhoto,
  deleteSalonBlockedRange,
  deleteSalonPortfolioPhoto,
  deleteSalonStaffMember,
  loadServicePhotosMap,
  loadWorkspaceMapForSalons,
  MAX_IMAGE_URL_LENGTH,
  saveSalonLogo,
  saveSalonPortfolioCategories,
  saveServicePhoto,
  toPublicStaff,
  updateSalonPortfolioPhotoDuration,
  updateSalonStaffPatch,
  upsertSalonStaffMember,
} from "./salonWorkspace";
import { ENV } from "./_core/env";
import { checkRateLimit } from "./_core/rateLimit";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";

const publicCode = z.string().trim().min(3).max(32).transform(value => value.toUpperCase());
const bookingDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const bookingTime = z.string().regex(/^\d{2}:\d{2}$/);

function parseStartsAt(date: string, time: string) {
  const parsed = new Date(`${date}T${time}:00.000Z`);
  if (Number.isNaN(parsed.getTime())) throw new TRPCError({ code: "BAD_REQUEST", message: "Date et heure invalides." });
  return parsed;
}

function getClientIp(req: { headers: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) return fwd.split(",")[0]!.trim();
  return req.socket?.remoteAddress || "unknown";
}

function toSafeInternalError(scope: string, error: unknown, userMessage: string): TRPCError {
  if (error instanceof TRPCError) return error;
  console.error(`[API] ${scope} failed (code=${safeDbErrorCode(error)})`);
  return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: userMessage });
}

async function getOwnedSalonCodesForUser(userId: number): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db
    .select({ publicCode: salons.publicCode })
    .from(salons)
    .where(eq(salons.ownerUserId, userId));
  return rows.map(row => row.publicCode.toUpperCase());
}

async function getOwnedSalonForUser(userId: number, requestedSalonId?: number) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Service momentanément indisponible." });
  }
  const whereClause = requestedSalonId
    ? and(eq(salons.id, requestedSalonId), eq(salons.ownerUserId, userId))
    : eq(salons.ownerUserId, userId);
  const rows = await db
    .select({
      id: salons.id,
      ownerUserId: salons.ownerUserId,
      name: salons.name,
      publicCode: salons.publicCode,
      description: salons.description,
      city: salons.city,
      address: salons.address,
      phone: salons.phone,
      status: salons.status,
      plan: salons.plan,
      requestedPlan: salons.requestedPlan,
      subscriptionExpiresAt: salons.subscriptionExpiresAt,
      createdAt: salons.createdAt,
    })
    .from(salons)
    .where(whereClause)
    .limit(1);
  const salon = rows[0];
  if (!salon) {
    throw new TRPCError({
      code: requestedSalonId ? "FORBIDDEN" : "NOT_FOUND",
      message: requestedSalonId ? "Vous ne pouvez pas modifier ce salon." : "Aucun salon associé à ce compte.",
    });
  }
  return { db, salon };
}

function toPublicBooking(value: Awaited<ReturnType<typeof getPublicBooking>>) {
  if (!value) return null;
  const durationMinutes = Math.max(
    15,
    Math.round((value.booking.endsAt.getTime() - value.booking.startsAt.getTime()) / 60_000),
  );
  return {
    reference: value.booking.reference,
    salonCode: value.salon.publicCode,
    salonName: value.salon.name,
    salonAddress: value.salon.address ?? value.salon.city,
    serviceName: value.service.name,
    duration: durationMinutes || value.service.durationMinutes,
    price: value.booking.priceXof,
    startsAt: value.booking.startsAt,
    endsAt: value.booking.endsAt,
    clientName: value.client.name,
    clientPhone: value.client.phone,
    staffId: value.booking.staffId,
    stylist: value.staff?.name || ("stylist" in value.booking ? value.booking.stylist : "Équipe principale"),
    status: value.booking.status,
  };
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    config: publicProcedure.query(() => ({
      supabaseConfigured: ENV.isSupabaseConfigured,
    })),
    me: publicProcedure.query(opts => opts.ctx.user),
    requestOtp: publicProcedure
      .input(z.object({
        channel: z.enum(["email", "phone"]),
        identifier: z.string().trim().min(5).max(254),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await requestOtpCode({
            channel: input.channel,
            identifier: input.identifier,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "INVALID_IDENTIFIER") {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: input.channel === "email" ? "Adresse e-mail invalide." : "Numéro de téléphone invalide.",
            });
          }
          if (msg.startsWith("RATE_LIMITED:")) {
            const secs = msg.split(":")[1] || "60";
            throw new TRPCError({
              code: "TOO_MANY_REQUESTS",
              message: `Trop de demandes. Réessayez dans ${secs} secondes.`,
            });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d’envoyer le code OTP." });
        }
      }),
    verifyOtp: publicProcedure
      .input(z.object({
        channel: z.enum(["email", "phone"]),
        identifier: z.string().trim().min(5).max(254),
        code: z.string().trim().min(6).max(8),
        name: z.string().trim().min(2).max(120).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await verifyOtpCode({
            channel: input.channel,
            identifier: input.identifier,
            code: input.code,
            name: input.name,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          const messages: Record<string, string> = {
            INVALID_IDENTIFIER: "Identifiant invalide.",
            INVALID_CODE: "Le code OTP doit contenir 6 chiffres.",
            OTP_EXPIRED: "Ce code a expiré. Demandez un nouveau code.",
            OTP_LOCKED: "Trop de tentatives. Demandez un nouveau code.",
            OTP_MISMATCH: "Code OTP incorrect.",
          };
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques instants." });
          }
          if (messages[msg]) throw new TRPCError({ code: "UNAUTHORIZED", message: messages[msg] });
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Vérification impossible." });
        }
      }),
    requestSignupOtp: publicProcedure
      .input(z.object({
        phone: z.string().trim().min(8).max(24),
        purpose: z.enum(["signup", "reset"]).default("signup"),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await requestPhonePinOtp({
            phone: input.phone,
            purpose: input.purpose,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "INVALID_IDENTIFIER") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Numéro de téléphone invalide." });
          }
          if (msg === "ACCOUNT_EXISTS") {
            throw new TRPCError({
              code: "CONFLICT",
              message: "Impossible de créer un compte avec ce numéro. Essayez de vous connecter.",
            });
          }
          if (msg === "ACCOUNT_NOT_FOUND") {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Impossible de traiter cette demande. Vérifiez le numéro saisi.",
            });
          }
          if (msg.startsWith("RATE_LIMITED:")) {
            const secs = msg.split(":")[1] || "60";
            throw new TRPCError({
              code: "TOO_MANY_REQUESTS",
              message: `Trop de demandes. Réessayez dans ${secs} secondes.`,
            });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d’envoyer le code OTP." });
        }
      }),
    verifyPhoneOtp: publicProcedure
      .input(z.object({
        phone: z.string().trim().min(8).max(24),
        code: z.string().trim().min(6).max(8),
        purpose: z.enum(["signup", "reset"]).default("signup"),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await verifyPhonePinOtp({
            phone: input.phone,
            code: input.code,
            purpose: input.purpose,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          const messages: Record<string, string> = {
            INVALID_IDENTIFIER: "Numéro de téléphone invalide.",
            INVALID_CODE: "Le code OTP doit contenir 6 chiffres.",
            OTP_EXPIRED: "Ce code a expiré. Demandez un nouveau code.",
            OTP_LOCKED: "Trop de tentatives. Demandez un nouveau code.",
            OTP_MISMATCH: "Code OTP incorrect.",
          };
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques instants." });
          }
          if (messages[msg]) throw new TRPCError({ code: "UNAUTHORIZED", message: messages[msg] });
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Vérification impossible." });
        }
      }),
    setSecretPin: publicProcedure
      .input(z.object({
        setupToken: z.string().min(20).max(2048),
        pin: z.string().regex(/^\d{6}$/, "Le code secret doit contenir exactement 6 chiffres."),
        name: z.string().trim().min(2).max(120).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await completePhonePinSetup({
            setupToken: input.setupToken,
            pin: input.pin,
            name: input.name,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "INVALID_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Le code secret doit contenir exactement 6 chiffres." });
          }
          if (msg === "WEAK_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Choisissez un code PIN moins prévisible (évitez 000000, 123456 ou les répétitions)." });
          }
          if (msg === "INVALID_SETUP_TOKEN") {
            throw new TRPCError({ code: "UNAUTHORIZED", message: "La vérification a expiré. Recommencez avec un nouveau code OTP." });
          }
          if (msg === "ACCOUNT_EXISTS") {
            throw new TRPCError({ code: "CONFLICT", message: "Impossible de créer ce compte. Essayez de vous connecter." });
          }
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques instants." });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d’enregistrer le code secret." });
        }
      }),
    ticketPinStatus: publicProcedure
      .input(z.object({
        reference: z.string().trim().min(4).max(24),
        token: z.string().min(20).max(128),
      }))
      .query(async ({ input }) => {
        const record = await getPublicBooking(input.reference.toUpperCase(), input.token);
        if (!record) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable ou expiré." });
        const hasAccount = await hasPhoneAccount(record.client.phone);
        const rawPhone = record.client.phone.trim();
        const maskedPhone = rawPhone.replace(/^(\+?\d{2,3})[\d\s-]+(\d{2})$/, "$1 •••• $2");
        return { hasAccount, maskedPhone };
      }),
    setupClientPinFromTicket: publicProcedure
      .input(z.object({
        reference: z.string().trim().min(4).max(24),
        token: z.string().min(20).max(128),
        pin: z.string().regex(/^\d{4}$/, "Choisissez exactement 4 chiffres."),
      }))
      .mutation(async ({ input, ctx }) => {
        const record = await getPublicBooking(input.reference.toUpperCase(), input.token);
        if (!record) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable ou expiré." });
        }
        try {
          return await createClientPinFromTicket({
            phone: record.client.phone,
            name: record.client.name,
            pin: input.pin,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "ACCOUNT_EXISTS") {
            throw new TRPCError({
              code: "CONFLICT",
              message: "Ce numéro est déjà protégé par un code. Connectez-vous depuis la page Connexion.",
            });
          }
          if (msg === "INVALID_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Choisissez exactement 4 chiffres." });
          }
          if (msg === "INVALID_IDENTIFIER") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Le numéro associé à ce ticket est invalide." });
          }
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques minutes." });
          }
          throw toSafeInternalError("auth.setupClientPinFromTicket", error, "Impossible d’activer le code PIN pour le moment.");
        }
      }),
    loginWithPin: publicProcedure
      .input(z.object({
        phone: z.string().trim().min(8).max(24),
        pin: z.string().regex(/^(?:\d{4}|\d{6})$/, "Saisissez votre code PIN à 4 ou 6 chiffres."),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await loginWithPhonePin({
            phone: input.phone,
            pin: input.pin,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "INVALID_IDENTIFIER") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Numéro de téléphone invalide." });
          }
          if (msg === "INVALID_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Saisissez votre code PIN à 4 ou 6 chiffres." });
          }
          if (msg === "PIN_LOCKED" || msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({
              code: "TOO_MANY_REQUESTS",
              message: "Trop d’essais erronés. Patientez 15 minutes ou utilisez « Code secret oublié ».",
            });
          }
          if (msg === "ACCOUNT_PENDING") {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Votre compte est en attente de validation du paiement par l’administrateur.",
            });
          }
          if (msg === "INVALID_CREDENTIALS") {
            throw new TRPCError({
              code: "UNAUTHORIZED",
              message: "Numéro ou code PIN incorrect.",
            });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Connexion impossible." });
        }
      }),
    registerPending: publicProcedure
      .input(z.object({
        phone: z.string().trim().min(8).max(24),
        pin: z.string().regex(/^\d{6}$/, "Le code secret doit contenir exactement 6 chiffres."),
        name: z.string().trim().min(2).max(120),
        accountType: z.enum(["user", "salon"]).default("user"),
        salonName: z.string().trim().max(160).optional(),
        city: z.string().trim().max(100).optional(),
        plan: z.enum(["free", "monthly", "annual"]).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await registerPendingAccount({
            ...input,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "INVALID_IDENTIFIER") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Numéro de téléphone invalide." });
          }
          if (msg === "INVALID_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Le code secret doit contenir exactement 6 chiffres." });
          }
          if (msg === "WEAK_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Choisissez un code PIN moins prévisible (évitez 000000, 123456 ou les répétitions)." });
          }
          if (msg === "INVALID_NAME") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Indiquez votre prénom et nom." });
          }
          if (msg === "ACCOUNT_EXISTS") {
            throw new TRPCError({ code: "CONFLICT", message: "Impossible de créer un compte avec ce numéro. Essayez de vous connecter." });
          }
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de demandes. Patientez quelques minutes." });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Inscription impossible pour le moment." });
        }
      }),
    changeOwnPin: protectedProcedure
      .input(z.object({
        newPin: z.string().regex(/^\d{6}$/, "Le nouveau code PIN doit contenir exactement 6 chiffres."),
        currentPin: z.string().regex(/^\d{6}$/).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await changeOwnPin({
            openId: ctx.user.openId,
            newPin: input.newPin,
            currentPin: input.currentPin,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "INVALID_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Le nouveau code PIN doit contenir exactement 6 chiffres." });
          }
          if (msg === "WEAK_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Choisissez un code PIN moins prévisible (évitez 000000, 123456 ou les répétitions)." });
          }
          if (msg === "INVALID_CREDENTIALS") {
            throw new TRPCError({ code: "UNAUTHORIZED", message: "Le code PIN actuel est incorrect." });
          }
          if (msg === "ACCOUNT_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "Compte introuvable." });
          }
          if (msg === "ACCOUNT_PENDING") {
            throw new TRPCError({ code: "FORBIDDEN", message: "Votre compte est en attente de validation." });
          }
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques minutes." });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de modifier votre code PIN." });
        }
      }),
    claimAdmin: protectedProcedure.mutation(() => {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "L’accès administrateur exige la double authentification (mot de passe + OTP e-mail) via /#admin.",
      });
    }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  publicSalon: router({
    list: publicProcedure.query(async () => {
      try {
        return await listPublicSalons();
      } catch (error) {
        throw toSafeInternalError("publicSalon.list", error, "Impossible de charger la liste des salons pour le moment.");
      }
    }),
    byCode: publicProcedure.input(z.object({ code: publicCode })).query(async ({ input }) => {
      let value;
      try {
        value = await getPublicSalon(input.code);
      } catch (error) {
        throw toSafeInternalError("publicSalon.byCode", error, "Impossible de charger ce salon pour le moment.");
      }
      if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
      const ws = value.workspace;
      const servicePhotoMap = value.servicePhotoMap;
      return {
        id: value.salon.id,
        name: value.salon.name,
        code: value.salon.publicCode,
        description: value.salon.description ?? "",
        city: value.salon.city,
        address: value.salon.address ?? "",
        phone: value.salon.phone ?? "",
        plan: value.salon.plan,
        requestedPlan: value.salon.requestedPlan ?? value.salon.plan,
        ...computeTrialInfo(
          value.salon.createdAt ?? new Date(),
          value.salon.plan,
          value.salon.subscriptionExpiresAt,
        ),
        logoUrl: ws?.logoUrl,
        portfolioCategories: ws?.portfolioCategories ?? [],
        portfolioPhotos: ws?.portfolioPhotos ?? [],
        staff: ws ? toPublicStaff(ws.staff) : [],
        blockedRanges: ws?.blockedRanges ?? [],
        stylists: ws && ws.staff.length > 0
          ? ws.staff.map(m => m.name)
          : ("stylists" in value.salon ? value.salon.stylists : []),
        services: value.services.map(service => ({
          id: service.id,
          name: service.name,
          description: service.description ?? "",
          category: service.category,
          duration: service.durationMinutes,
          price: service.priceXof,
          photoUrl: servicePhotoMap?.get(service.id),
        })),
      };
    }),
    checkStatus: publicProcedure.input(z.object({ code: publicCode })).query(async ({ input }) => {
      try {
        return await getPublicSalonStatus(input.code);
      } catch (error) {
        throw toSafeInternalError("publicSalon.checkStatus", error, "Impossible de vérifier ce code salon pour le moment.");
      }
    }),
    reservedStarts: publicProcedure.input(z.object({ code: publicCode, from: z.string().datetime(), to: z.string().datetime() })).query(async ({ input }) => {
      try {
        const value = await getPublicSalon(input.code);
        if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
        return await getReservedStarts(value.salon.id, new Date(input.from), new Date(input.to));
      } catch (error) {
        throw toSafeInternalError("publicSalon.reservedStarts", error, "Impossible de vérifier les créneaux disponibles.");
      }
    }),
    reservedIntervals: publicProcedure.input(z.object({ code: publicCode, from: z.string().datetime(), to: z.string().datetime(), staffId: z.string().trim().max(64).optional() })).query(async ({ input }) => {
      try {
        const value = await getPublicSalon(input.code);
        if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
        return await getReservedIntervals(value.salon.id, new Date(input.from), new Date(input.to), input.staffId);
      } catch (error) {
        throw toSafeInternalError("publicSalon.reservedIntervals", error, "Impossible de vérifier les disponibilités.");
      }
    }),
    register: protectedProcedure
      .input(z.object({
        name: z.string().trim().min(2).max(160),
        city: z.string().trim().min(2).max(100),
        address: z.string().trim().max(255).default(""),
        phone: z.string().trim().min(8).max(32),
        plan: z.enum(["free", "monthly", "annual"]),
        description: z.string().trim().max(1000).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        const rate = checkRateLimit(`salon-reg:${ctx.user.id}`, 5, 60 * 60 * 1000);
        if (!rate.allowed) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de demandes d’inscription salon. Patientez avant de réessayer." });
        }
        try {
          return await registerSalonInDb({
            ownerUserId: Number(ctx.user.id),
            ownerOpenId: ctx.user.openId,
            ownerName: ctx.user.name,
            ownerEmail: ctx.user.email,
            ownerPhone: ctx.user.phone,
            ownerLoginMethod: ctx.user.loginMethod,
            name: input.name,
            city: input.city,
            address: input.address,
            phone: input.phone,
            plan: input.plan,
            description: input.description,
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "NAME_INVALID" || msg === "CITY_INVALID") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Renseignez le nom et la ville du salon." });
          }
          if (msg === "OWNER_NOT_FOUND") {
            throw new TRPCError({
              code: "UNAUTHORIZED",
              message: "Votre session a expiré. Reconnectez-vous puis réessayez.",
            });
          }
          throw toSafeInternalError("publicSalon.register", error, "Impossible d’enregistrer ce salon.");
        }
      }),
  }),
  booking: router({
    create: publicProcedure.input(z.object({
      salonCode: publicCode,
      serviceId: z.number().int().positive(),
      photoId: z.string().trim().min(1).max(64).optional(),
      date: bookingDate,
      time: bookingTime,
      clientName: z.string().trim().min(2).max(160),
      clientPhone: z.string().trim().min(8).max(32),
      clientEmail: z.string().email().max(320).optional().or(z.literal("")),
      staffId: z.string().trim().min(1).max(64).optional(),
      whatsappOptIn: z.boolean().optional(),
      reminderMinutesBefore: z.number().int().min(15).max(1440).optional(),
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`booking:${getClientIp(ctx.req)}`, 15, 10 * 60 * 1000);
      if (!rate.allowed) {
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de réservations. Patientez quelques minutes." });
      }
      try {
        const result = await createPublicBooking({
          publicCode: input.salonCode,
          serviceId: input.serviceId,
          photoId: input.photoId,
          clientName: input.clientName,
          clientPhone: input.clientPhone,
          clientEmail: input.clientEmail || ctx.user?.email || undefined,
          staffId: input.staffId,
          whatsappOptIn: input.whatsappOptIn,
          reminderMinutesBefore: input.reminderMinutesBefore,
          startsAt: parseStartsAt(input.date, input.time),
        });
        return {
          reference: result.reference,
          ticketToken: result.rawToken,
          salonCode: result.salon.publicCode,
          staffId: result.staffId,
          stylist: result.stylist,
          serviceName: result.service.name,
          durationMinutes: result.service.durationMinutes,
          priceXof: result.priceXof,
          startsAt: result.startsAt.toISOString(),
          endsAt: result.endsAt.toISOString(),
        };
      } catch (error) {
        const code = error instanceof Error ? error.message : "UNKNOWN";
        const messages: Record<string, { httpCode: "CONFLICT" | "BAD_REQUEST" | "NOT_FOUND" | "FORBIDDEN"; message: string }> = {
          SALON_NOT_FOUND: { httpCode: "NOT_FOUND", message: "Ce salon n’est plus disponible. Choisissez-en un autre." },
          SUBSCRIPTION_EXPIRED: { httpCode: "FORBIDDEN", message: "Ce salon n’accepte pas de nouvelles réservations pour le moment." },
          SERVICE_NOT_FOUND: { httpCode: "NOT_FOUND", message: "Cette prestation n’est plus disponible. Choisissez-en une autre." },
          PHOTO_NOT_FOUND: { httpCode: "BAD_REQUEST", message: "Ce modèle n’appartient pas à ce salon. Choisissez une autre coiffure." },
          STAFF_NOT_FOUND: { httpCode: "BAD_REQUEST", message: "Cette gérante n’appartient pas à ce salon. Choisissez-en une autre." },
          SLOT_UNAVAILABLE: { httpCode: "CONFLICT", message: "Ce créneau vient d’être pris. Choisissez-en un autre." },
          PHONE_INVALID: { httpCode: "BAD_REQUEST", message: "Vérifiez votre téléphone (8 chiffres minimum)." },
          NAME_INVALID: { httpCode: "BAD_REQUEST", message: "Indiquez votre prénom." },
          DATE_IN_PAST: { httpCode: "BAD_REQUEST", message: "Ce créneau est passé. Choisissez une heure à venir." },
        };
        const mapped = messages[code];
        if (mapped) throw new TRPCError({ code: mapped.httpCode, message: mapped.message });
        throw toSafeInternalError("booking.create", error, "Réservation impossible. Réessayez dans un instant.");
      }
    }),
    byTicket: publicProcedure.input(z.object({ reference: z.string().trim().min(4).max(24), token: z.string().min(20).max(128) })).query(async ({ input }) => {
      let booking;
      try {
        booking = toPublicBooking(await getPublicBooking(input.reference.toUpperCase(), input.token));
      } catch (error) {
        throw toSafeInternalError("booking.byTicket", error, "Impossible de consulter ce ticket pour le moment.");
      }
      if (!booking) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable ou lien expiré." });
      return booking;
    }),
    myBookings: protectedProcedure.query(async ({ ctx }) => {
      if (!ctx.user.phone) return [];
      try {
        return await listBookingsForClientPhone(ctx.user.phone);
      } catch (error) {
        throw toSafeInternalError("booking.myBookings", error, "Impossible de récupérer vos rendez-vous pour le moment.");
      }
    }),
  }),
  notifications: router({
    list: publicProcedure.query(async ({ ctx }) => {
      try {
        const all = await listMockNotifications();
        let ownedSalonCodes: string[] | undefined;
        if (ctx.user && ctx.user.role !== "admin" && ctx.user.accountType === "salon") {
          ownedSalonCodes = await getOwnedSalonCodesForUser(Number(ctx.user.id));
        }
        return filterNotificationsForViewer(
          all,
          ctx.user ? { ...ctx.user, ownedSalonCodes } : null,
        );
      } catch (error) {
        throw toSafeInternalError("notifications.list", error, "Impossible de charger les notifications.");
      }
    }),
    capabilities: publicProcedure.query(async () => getNotificationCapabilities()),
    vapidPublicKey: publicProcedure.query(() => ({
      configured: isWebPushConfigured(),
      publicKey: getVapidPublicKey(),
    })),
    subscribePush: publicProcedure
      .input(z.object({
        endpoint: z.string().trim().min(10).max(2048),
        keys: z.object({
          p256dh: z.string().trim().min(20).max(255),
          auth: z.string().trim().min(12).max(255),
        }),
        salonCode: z.string().trim().max(32).optional(),
        clientPhone: z.string().trim().max(32).optional(),
        reference: z.string().trim().max(32).optional(),
        ticketToken: z.string().trim().max(128).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        const rate = checkRateLimit(`push-sub:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1000);
        if (!rate.allowed) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de requêtes. Patientez quelques minutes." });
        }
        if (!isValidPushEndpoint(input.endpoint)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Adresse d’abonnement notification invalide." });
        }
        if (!isValidBase64UrlKey(input.keys.p256dh, 20, 255) || !isValidBase64UrlKey(input.keys.auth, 12, 255)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Clés d’abonnement notification invalides." });
        }

        let scopeRole: "client" | "salon" | "admin" = "client";
        let salonId: number | null = null;
        let salonCode: string | null = null;
        let clientPhoneNormalized: string | null = null;
        let userId: number | null = null;

        if (ctx.user) {
          const parsedId = Number(ctx.user.id);
          if (Number.isInteger(parsedId) && parsedId > 0) userId = parsedId;
        }

        if (ctx.user?.role === "admin" && ctx.isAdminMfa) {
          scopeRole = "admin";
        } else if (ctx.user?.accountType === "salon" && userId) {
          const requestedCode = input.salonCode?.trim().toUpperCase();
          const ownedCodes = await getOwnedSalonCodesForUser(userId);
          if (ownedCodes.length > 0) {
            scopeRole = "salon";
            salonCode = requestedCode && ownedCodes.includes(requestedCode) ? requestedCode : ownedCodes[0]!;
            const db = await getDb();
            if (db && salonCode) {
              const rows = await db
                .select({ id: salons.id })
                .from(salons)
                .where(and(eq(salons.publicCode, salonCode), eq(salons.ownerUserId, userId)))
                .limit(1);
              salonId = rows[0]?.id ?? null;
            }
          }
        }

        // Bind client phone ONLY if authenticated user's own phone OR verified ticket reference+token
        if (ctx.user?.phone) {
          clientPhoneNormalized = ctx.user.phone.replace(/[^\d+]/g, "").slice(0, 32);
        } else if (input.reference && input.ticketToken) {
          const matched = await getPublicBooking(input.reference.trim().toUpperCase(), input.ticketToken);
          if (matched?.client.phone) {
            clientPhoneNormalized = matched.client.phone.replace(/[^\d+]/g, "").slice(0, 32);
          }
        }

        try {
          return await savePushSubscription({
            endpoint: input.endpoint,
            p256dh: input.keys.p256dh,
            auth: input.keys.auth,
            scopeRole,
            salonId,
            salonCode,
            clientPhoneNormalized,
            userId,
          });
        } catch (error) {
          throw toSafeInternalError("notifications.subscribePush", error, "Impossible d’activer les notifications en arrière-plan.");
        }
      }),
    unsubscribePush: publicProcedure
      .input(z.object({
        endpoint: z.string().trim().min(10).max(2048),
      }))
      .mutation(async ({ input, ctx }) => {
        const rate = checkRateLimit(`push-unsub:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1000);
        if (!rate.allowed) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de requêtes." });
        }
        return removePushSubscription(input.endpoint);
      }),
    listReminders: protectedProcedure.input(z.object({ salonCode: z.string().trim().max(32).optional() }).optional()).query(async ({ input, ctx }) => {
      try {
        const all = await listScheduledReminders();
        const targetCode = input?.salonCode?.trim().toUpperCase();
        if (ctx.user.role === "admin" && ctx.isAdminMfa) {
          return targetCode ? all.filter(r => r.salonCode.toUpperCase() === targetCode) : all;
        }
        if (ctx.user.accountType === "salon") {
          const ownedCodes = await getOwnedSalonCodesForUser(Number(ctx.user.id));
          if (ownedCodes.length === 0) return [];
          const ownedSet = new Set(ownedCodes);
          if (targetCode) {
            if (!ownedSet.has(targetCode)) {
              throw new TRPCError({ code: "FORBIDDEN", message: "Accès refusé à ces rappels." });
            }
            return all.filter(r => r.salonCode.toUpperCase() === targetCode);
          }
          return all.filter(r => ownedSet.has(r.salonCode.toUpperCase()));
        }
        return [];
      } catch (error) {
        throw toSafeInternalError("notifications.listReminders", error, "Impossible de charger les rappels.");
      }
    }),
    scheduleReminder: publicProcedure.input(z.object({
      reference: z.string().trim().min(4).max(32),
      ticketToken: z.string().min(20).max(128).optional(),
      salonCode: z.string().trim().min(2).max(32),
      salonName: z.string().trim().min(2).max(160),
      serviceName: z.string().trim().min(2).max(160),
      clientName: z.string().trim().min(2).max(160),
      clientPhone: z.string().trim().min(8).max(32),
      startsAt: z.string().min(10).max(64),
      minutesBefore: z.number().int().min(15).max(1440).optional(),
      channel: z.enum(["push", "whatsapp", "both"]).optional(),
      whatsappOptIn: z.boolean().optional(),
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`reminder-sched:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1000);
      if (!rate.allowed) {
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de requêtes de rappel. Patientez quelques minutes." });
      }
      try {
        const isAdmin = Boolean(ctx.user?.role === "admin" && ctx.isAdminMfa);
        const normalizedSalon = input.salonCode.trim().toUpperCase();
        let authorized = isAdmin;
        if (!authorized && ctx.user?.accountType === "salon") {
          const ownedCodes = await getOwnedSalonCodesForUser(Number(ctx.user.id));
          authorized = ownedCodes.includes(normalizedSalon);
        }
        if (!authorized && input.ticketToken) {
          const match = await getPublicBooking(input.reference.trim().toUpperCase(), input.ticketToken);
          authorized = Boolean(match && match.salon.publicCode.toUpperCase() === normalizedSalon);
        }
        if (!authorized) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Autorisation requise pour programmer ce rappel." });
        }
        const { ticketToken: _unused, ...safeInput } = input;
        return await scheduleBookingReminder(safeInput);
      } catch (error) {
        throw toSafeInternalError("notifications.scheduleReminder", error, "Impossible de programmer le rappel pour le moment.");
      }
    }),
    cancelReminder: publicProcedure.input(z.object({
      reference: z.string().trim().min(4).max(32),
      ticketToken: z.string().min(20).max(128).optional(),
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`reminder-cancel:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1000);
      if (!rate.allowed) {
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de requêtes. Patientez quelques minutes." });
      }
      try {
        const cleanRef = input.reference.trim().toUpperCase();
        const isAdmin = Boolean(ctx.user?.role === "admin" && ctx.isAdminMfa);
        let authorized = isAdmin;
        if (!authorized && ctx.user?.accountType === "salon") {
          const ownedCodes = await getOwnedSalonCodesForUser(Number(ctx.user.id));
          const allReminders = await listScheduledReminders();
          const target = allReminders.find(r => r.reference.toUpperCase() === cleanRef);
          authorized = Boolean(target && ownedCodes.includes(target.salonCode.toUpperCase()));
        }
        if (!authorized && input.ticketToken) {
          const match = await getPublicBooking(cleanRef, input.ticketToken);
          authorized = Boolean(match);
        }
        if (!authorized) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Autorisation requise pour annuler ce rappel." });
        }
        await cancelBookingReminder(cleanRef);
        return { ok: true } as const;
      } catch (error) {
        throw toSafeInternalError("notifications.cancelReminder", error, "Impossible d’annuler le rappel pour le moment.");
      }
    }),
    updatePolicy: adminProcedure.input(z.object({
      autoEnabled: z.boolean().optional(),
      minutesBefore: z.number().int().min(15).max(1440).optional(),
      channel: z.enum(["push", "whatsapp", "both"]).optional(),
    })).mutation(async ({ input }) => updateReminderPolicy(input)),
    sendReminderNow: adminProcedure.input(z.object({
      reference: z.string().trim().min(4).max(32),
    })).mutation(async ({ input }) => {
      const updated = await dispatchReminderByReference(input.reference);
      if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Rappel introuvable ou annulé." });
      return updated;
    }),
    send: adminProcedure.input(z.object({
      title: z.string().trim().min(2).max(120),
      body: z.string().trim().min(2).max(600),
      audience: z.enum(["all", "salons", "clients", "salon"]),
      salonCode: z.string().trim().max(32).optional(),
      kind: z.enum(["announcement", "booking_reminder", "system"]).default("announcement"),
      targetUrl: z
        .string()
        .max(240)
        .refine(val => !val || (val.startsWith("/") && !val.startsWith("//") && !val.includes("\\")), "URL interne requise")
        .optional(),
    })).mutation(async ({ input }) => pushInAppNotification(input, { awaitWebPush: true })),
  }),
  salonDashboard: router({
    summary: protectedProcedure.query(async ({ ctx }) => {
      try {
        if (ctx.user.role === "admin" && ctx.isAdminMfa && ctx.user.email) {
          const ensured = await ensureAdminDedicatedSalon(ctx.user.email);
          const activeDb = await getDb();
          if (!activeDb) {
            const s = ensured.salon;
            return {
              salon: {
                id: String(s.id),
                name: s.name,
                code: s.publicCode,
                city: s.city,
                address: s.address ?? "",
                phone: s.phone ?? "",
                status: s.status,
                submittedAt: s.createdAt.toISOString().slice(0, 10),
                description: s.description ?? "",
                plan: s.plan,
                requestedPlan: s.requestedPlan,
                logoUrl: undefined,
                ...computeTrialInfo(s.createdAt, s.plan, s.subscriptionExpiresAt),
                portfolioCategories: [],
                portfolioPhotos: [],
                services: [],
              },
              services: [],
              bookings: [],
              managers: [],
              blockedRanges: [],
            };
          }
        }
        const { db, salon } = await getOwnedSalonForUser(Number(ctx.user.id));
        const [serviceRows, bookingRows, memberRows, workspaceMap, servicePhotoMap] = await Promise.all([
          db
            .select({
              id: services.id,
              salonId: services.salonId,
              name: services.name,
              description: services.description,
              category: services.category,
              durationMinutes: services.durationMinutes,
              priceXof: services.priceXof,
              active: services.active,
            })
            .from(services)
            .where(eq(services.salonId, salon.id)),
          db
            .select({
              booking: bookings,
              client: clients,
              service: {
                id: services.id,
                name: services.name,
                durationMinutes: services.durationMinutes,
              },
            })
            .from(bookings)
            .innerJoin(clients, eq(bookings.clientId, clients.id))
            .innerJoin(services, eq(bookings.serviceId, services.id))
            .where(eq(bookings.salonId, salon.id)),
          db
            .select({ member: salonMembers, user: users })
            .from(salonMembers)
            .innerJoin(users, eq(salonMembers.userId, users.id))
            .where(and(eq(salonMembers.salonId, salon.id), eq(salonMembers.active, true))),
          loadWorkspaceMapForSalons([salon.id]),
          loadServicePhotosMap([salon.id]),
        ]);
        const ws = workspaceMap.get(salon.id);
        const persistedStaff = (ws?.staff ?? []).map(member => ({
          id: member.id,
          salonCode: salon.publicCode,
          name: member.name,
          email: member.email,
          phone: member.phone,
          role: member.role,
          pinHash: member.pinHash,
          availableDays: member.availableDays,
          availableSlots: member.availableSlots,
        }));
        const memberStaff = memberRows
          .filter(({ member }) => member.role !== "principal")
          .map(({ member, user }) => ({
            id: `member-${member.id}`,
            salonCode: salon.publicCode,
            name: user.name ?? "Gestionnaire",
            email: user.email ?? "",
            phone: user.phone ?? "",
            role: (member.role === "principal" ? "Planning" : member.role) as "Planning" | "Accueil" | "Clientèle" | "Catalogue",
            pinHash: undefined as string | undefined,
            availableDays: [1, 2, 3, 4, 5, 6],
            availableSlots: ["09:00", "10:30", "13:00", "14:30", "16:00"],
          }));
        return {
          salon: {
            id: String(salon.id),
            name: salon.name,
            code: salon.publicCode,
            city: salon.city,
            address: salon.address ?? "",
            phone: salon.phone ?? "",
            status: salon.status,
            submittedAt: salon.createdAt.toISOString().slice(0, 10),
            description: salon.description ?? "",
            plan: salon.plan,
            requestedPlan: salon.requestedPlan ?? salon.plan,
            logoUrl: ws?.logoUrl,
            ...computeTrialInfo(salon.createdAt, salon.plan, salon.subscriptionExpiresAt),
            portfolioCategories: ws?.portfolioCategories ?? [],
            portfolioPhotos: ws?.portfolioPhotos ?? [],
            services: serviceRows.map(service => ({
              id: String(service.id),
              name: service.name,
              description: service.description ?? "",
              duration: service.durationMinutes,
              price: service.priceXof,
              category: service.category,
              photoUrl: servicePhotoMap.get(service.id),
              active: service.active,
            })),
          },
          services: serviceRows.map(s => ({ ...s, photoUrl: servicePhotoMap.get(s.id) })),
          bookings: bookingRows.map(({ booking, client, service }) => {
            const matchedStaff = ws?.staff.find(m => m.id === booking.staffId);
            const actualDuration = Math.max(
              15,
              Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000),
            );
            return {
              id: booking.reference,
              ticketToken: "",
              salonCode: salon.publicCode,
              salonName: salon.name,
              serviceId: String(service.id),
              serviceName: service.name,
              duration: actualDuration || service.durationMinutes,
              price: booking.priceXof,
              staffId: booking.staffId,
              stylist: matchedStaff?.name || "Équipe principale",
              date: booking.startsAt.toISOString().slice(0, 10),
              time: booking.startsAt.toISOString().slice(11, 16),
              clientName: client.name,
              clientPhone: client.phone,
              status: booking.status,
            };
          }),
          managers: [...persistedStaff, ...memberStaff],
          blockedRanges: (ws?.blockedRanges ?? []).map(r => ({
            ...r,
            salonCode: salon.publicCode,
          })),
        };
      } catch (error) {
        throw toSafeInternalError("salonDashboard.summary", error, "Impossible de charger votre tableau de bord pour le moment.");
      }
    }),
    requestPlanActivation: protectedProcedure
      .input(z.object({
        plan: z.enum(["monthly", "annual"]),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id));
          await recordSalonRequestedPlan(salon.id, input.plan);
          const label = input.plan === "annual" ? "Annuel (39 900 FCFA/an)" : "Mensuel (4 900 FCFA/mois)";
          await pushInAppNotification({
            title: `Paiement signalé · Pack ${input.plan === "annual" ? "Annuel" : "Mensuel"}`,
            body: `${salon.name} (${salon.city} · ${salon.publicCode}) signale avoir réglé le forfait ${label}. Activez son pack dans l’admin.`,
            audience: "salons",
            salonCode: salon.publicCode,
            kind: "system",
            targetUrl: "/#admin",
          });
          return { ok: true as const, requestedPlan: input.plan };
        } catch (error) {
          throw toSafeInternalError("salonDashboard.requestPlanActivation", error, "Impossible d’envoyer votre demande pour le moment.");
        }
      }),
    updateLogo: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        logoUrl: z.string().max(MAX_IMAGE_URL_LENGTH).nullable(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await saveSalonLogo(salon.id, input.logoUrl);
        } catch (error) {
          if (error instanceof Error && error.message === "INVALID_IMAGE") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Format ou taille de logo invalide." });
          }
          throw toSafeInternalError("salonDashboard.updateLogo", error, "Impossible d’enregistrer le logo pour le moment.");
        }
      }),
    setPortfolioCategories: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        categories: z.array(z.string().trim().min(1).max(80)).max(40),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await saveSalonPortfolioCategories(salon.id, input.categories);
        } catch (error) {
          throw toSafeInternalError("salonDashboard.setPortfolioCategories", error, "Impossible d’enregistrer les catégories.");
        }
      }),
    addPortfolioPhoto: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        id: z.string().trim().min(2).max(64).optional(),
        title: z.string().trim().min(1).max(160),
        category: z.string().trim().min(1).max(80),
        serviceType: z.enum(["coiffure", "maquillage"]),
        linkedServiceId: z.number().int().positive().nullable().optional(),
        imageUrl: z.string().min(10).max(MAX_IMAGE_URL_LENGTH),
        durationMinutes: z.number().int().min(15).max(720),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await addSalonPortfolioPhoto(salon.id, input);
        } catch (error) {
          if (error instanceof Error && error.message === "INVALID_IMAGE") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Image invalide ou trop lourde." });
          }
          throw toSafeInternalError("salonDashboard.addPortfolioPhoto", error, "Impossible d’enregistrer cette photo.");
        }
      }),
    updatePortfolioPhotoDuration: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        photoId: z.string().trim().min(2).max(64),
        durationMinutes: z.number().int().min(15).max(720),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await updateSalonPortfolioPhotoDuration(salon.id, input.photoId, input.durationMinutes);
        } catch (error) {
          throw toSafeInternalError("salonDashboard.updatePortfolioPhotoDuration", error, "Impossible de modifier la durée.");
        }
      }),
    deletePortfolioPhoto: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        photoId: z.string().trim().min(2).max(64),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await deleteSalonPortfolioPhoto(salon.id, input.photoId);
        } catch (error) {
          throw toSafeInternalError("salonDashboard.deletePortfolioPhoto", error, "Impossible de supprimer cette photo.");
        }
      }),
    upsertStaff: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        id: z.string().trim().min(2).max(64).optional(),
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().max(320).optional(),
        phone: z.string().trim().max(32).optional(),
        role: z.enum(["Planning", "Accueil", "Clientèle", "Catalogue"]),
        pinHash: z.string().max(256).optional(),
        availableDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
        availableSlots: z.array(z.string().regex(/^\d{2}:\d{2}$/)).max(32).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await upsertSalonStaffMember(salon.id, input);
        } catch (error) {
          throw toSafeInternalError("salonDashboard.upsertStaff", error, "Impossible d’enregistrer cette gérante.");
        }
      }),
    updateStaff: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        id: z.string().trim().min(2).max(64),
        role: z.enum(["Planning", "Accueil", "Clientèle", "Catalogue"]).optional(),
        pinHash: z.string().max(256).optional(),
        availableDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
        availableSlots: z.array(z.string().regex(/^\d{2}:\d{2}$/)).max(32).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await updateSalonStaffPatch(salon.id, input.id, input);
        } catch (error) {
          throw toSafeInternalError("salonDashboard.updateStaff", error, "Impossible de mettre à jour cette gérante.");
        }
      }),
    deleteStaff: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        id: z.string().trim().min(2).max(64),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await deleteSalonStaffMember(salon.id, input.id);
        } catch (error) {
          throw toSafeInternalError("salonDashboard.deleteStaff", error, "Impossible de retirer cette gérante.");
        }
      }),
    addBlockedRange: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        id: z.string().trim().min(2).max(64).optional(),
        managerName: z.string().trim().min(1).max(120),
        date: bookingDate,
        startTime: bookingTime,
        endTime: bookingTime,
        reason: z.string().trim().max(240).optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await addSalonBlockedRange(salon.id, input);
        } catch (error) {
          throw toSafeInternalError("salonDashboard.addBlockedRange", error, "Impossible de bloquer cette plage horaire.");
        }
      }),
    deleteBlockedRange: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        id: z.string().trim().min(2).max(64),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          return await deleteSalonBlockedRange(salon.id, input.id);
        } catch (error) {
          throw toSafeInternalError("salonDashboard.deleteBlockedRange", error, "Impossible de débloquer cette plage.");
        }
      }),
    createService: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        name: z.string().trim().min(2).max(160),
        description: z.string().max(2000).default(""),
        category: z.enum(["coiffure", "maquillage"]),
        priceXof: z.number().int().nonnegative(),
        durationMinutes: z.number().int().min(5).max(720),
        photoUrl: z.string().max(MAX_IMAGE_URL_LENGTH).nullable().optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const { db, salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
          const inserted = await db
            .insert(services)
            .values({
              salonId: salon.id,
              name: input.name,
              description: input.description || "Prestation réalisée sur rendez-vous.",
              category: input.category,
              durationMinutes: input.durationMinutes,
              priceXof: input.priceXof,
              active: true,
            })
            .returning({
              id: services.id,
              name: services.name,
              description: services.description,
              category: services.category,
              durationMinutes: services.durationMinutes,
              priceXof: services.priceXof,
              active: services.active,
            });
          const created = inserted[0]!;
          let savedPhotoUrl: string | undefined;
          if (input.photoUrl) {
            const res = await saveServicePhoto(salon.id, created.id, input.photoUrl).catch(() => ({ photoUrl: undefined }));
            savedPhotoUrl = res.photoUrl;
          }
          return {
            id: created.id,
            name: created.name,
            description: created.description ?? "",
            category: created.category,
            duration: created.durationMinutes,
            price: created.priceXof,
            photoUrl: savedPhotoUrl,
            active: created.active,
          };
        } catch (error) {
          throw toSafeInternalError("salonDashboard.createService", error, "Impossible d’ajouter cette prestation pour le moment.");
        }
      }),
    updateService: protectedProcedure
      .input(z.object({
        id: z.number().int().positive(),
        name: z.string().trim().min(2).max(160),
        description: z.string().max(2000),
        category: z.enum(["coiffure", "maquillage"]).optional(),
        priceXof: z.number().int().nonnegative(),
        durationMinutes: z.number().int().min(5).max(720),
        active: z.boolean(),
        photoUrl: z.string().max(MAX_IMAGE_URL_LENGTH).nullable().optional(),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const db = await getDb();
          if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Service momentanément indisponible." });
          const salonsOwned = await db.select({ id: salons.id }).from(salons).where(eq(salons.ownerUserId, Number(ctx.user.id))).limit(10);
          const serviceRows = await db.select({ salonId: services.salonId }).from(services).where(eq(services.id, input.id)).limit(1);
          const targetSalonId = serviceRows[0]?.salonId;
          if (!targetSalonId || !salonsOwned.some(item => item.id === targetSalonId)) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Vous ne pouvez pas modifier cette prestation." });
          }
          await db
            .update(services)
            .set({
              name: input.name,
              description: input.description,
              ...(input.category ? { category: input.category } : {}),
              priceXof: input.priceXof,
              durationMinutes: input.durationMinutes,
              active: input.active,
              updatedAt: new Date(),
            })
            .where(eq(services.id, input.id));
          if (input.photoUrl !== undefined) {
            await saveServicePhoto(targetSalonId, input.id, input.photoUrl).catch(() => undefined);
          }
          return { success: true } as const;
        } catch (error) {
          throw toSafeInternalError("salonDashboard.updateService", error, "Impossible de modifier cette prestation pour le moment.");
        }
      }),
    deleteService: protectedProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input, ctx }) => {
        try {
          const db = await getDb();
          if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Service momentanément indisponible." });
          const salonsOwned = await db.select({ id: salons.id }).from(salons).where(eq(salons.ownerUserId, Number(ctx.user.id))).limit(10);
          const serviceRows = await db.select({ salonId: services.salonId }).from(services).where(eq(services.id, input.id)).limit(1);
          if (!serviceRows[0] || !salonsOwned.some(item => item.id === serviceRows[0].salonId)) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Vous ne pouvez pas supprimer cette prestation." });
          }
          const linkedBookings = await db
            .select({ id: bookings.id })
            .from(bookings)
            .where(eq(bookings.serviceId, input.id))
            .limit(1);
          if (linkedBookings[0]) {
            await db
              .update(services)
              .set({ active: false, updatedAt: new Date() })
              .where(eq(services.id, input.id));
            return { success: true as const, archived: true as const };
          }
          await db.delete(services).where(eq(services.id, input.id));
          return { success: true as const, archived: false as const };
        } catch (error) {
          throw toSafeInternalError("salonDashboard.deleteService", error, "Impossible de supprimer cette prestation pour le moment.");
        }
      }),
    updateBookingStatus: protectedProcedure
      .input(z.object({
        reference: z.string().trim().min(4).max(24),
        status: z.enum(["confirmed", "checked_in", "cancelled"]),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          const db = await getDb();
          if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Service momentanément indisponible." });
          const ownedSalons = await db.select({ id: salons.id }).from(salons).where(eq(salons.ownerUserId, Number(ctx.user.id)));
          const ownedIds = new Set(ownedSalons.map(item => item.id));
          const rows = await db
            .select({ id: bookings.id, salonId: bookings.salonId })
            .from(bookings)
            .where(eq(bookings.reference, input.reference.toUpperCase()))
            .limit(1);
          const row = rows[0];
          if (!row || !ownedIds.has(row.salonId)) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable pour ce salon." });
          }
          await db
            .update(bookings)
            .set({
              status: input.status,
              checkedInAt: input.status === "checked_in" ? new Date() : null,
              updatedAt: new Date(),
            })
            .where(eq(bookings.id, row.id));
          return { success: true as const, status: input.status };
        } catch (error) {
          throw toSafeInternalError("salonDashboard.updateBookingStatus", error, "Impossible de mettre à jour ce rendez-vous.");
        }
      }),
    checkIn: protectedProcedure.input(z.object({ reference: z.string().trim().min(4).max(24), token: z.string().min(20).max(128).optional() })).mutation(async ({ input, ctx }) => {
      try {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Service momentanément indisponible." });
        const ownedSalons = await db.select({ id: salons.id }).from(salons).where(eq(salons.ownerUserId, Number(ctx.user.id)));
        const ownedIds = new Set(ownedSalons.map(item => item.id));
        const rows = await db.select({ booking: bookings, client: clients }).from(bookings).innerJoin(clients, eq(bookings.clientId, clients.id)).where(eq(bookings.reference, input.reference.toUpperCase())).limit(1);
        const row = rows[0];
        if (!row || !ownedIds.has(row.booking.salonId)) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable pour ce salon." });
        if (row.booking.status !== "confirmed") throw new TRPCError({ code: "CONFLICT", message: "Ce ticket a déjà été pointé ou annulé." });
        if (row.booking.startsAt.toISOString().slice(0, 10) !== new Date().toISOString().slice(0, 10)) throw new TRPCError({ code: "CONFLICT", message: "Ce ticket ne peut être pointé qu’à la date du rendez-vous." });
        await db.update(bookings).set({ status: "checked_in", checkedInAt: new Date(), updatedAt: new Date() }).where(eq(bookings.id, row.booking.id));
        return { success: true } as const;
      } catch (error) {
        throw toSafeInternalError("salonDashboard.checkIn", error, "Impossible de pointer ce ticket pour le moment.");
      }
    }),
  }),
  adminAuth: router({
    status: publicProcedure.query(() => getAdminAuthStatus()),
    ensureSalon: adminProcedure.mutation(async ({ ctx }) => {
      if (!ctx.user.email) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Adresse administrateur introuvable." });
      }
      const ensured = await ensureAdminDedicatedSalon(ctx.user.email);
      const s = ensured.salon;
      return {
        ownerUserId: ensured.ownerUserId,
        openId: ensured.openId,
        salon: {
          id: String(s.id),
          code: s.publicCode,
          name: s.name,
          city: s.city,
          address: s.address ?? "",
          phone: s.phone ?? "",
          description: s.description ?? "",
          status: s.status,
          plan: s.plan,
          requestedPlan: s.requestedPlan,
          submittedAt: s.createdAt.toISOString().slice(0, 10),
          subscriptionExpiresAt: s.subscriptionExpiresAt ? s.subscriptionExpiresAt.toISOString() : undefined,
        },
      };
    }),
    setupPassword: publicProcedure
      .input(z.object({
        email: z.string().trim().email().max(254),
        password: z.string().min(10).max(160),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await setupInitialAdminPassword({
            email: input.email,
            password: input.password,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          const messages: Record<string, string> = {
            ADMIN_LOCKED_BY_ENV: "La configuration administrateur est déjà verrouillée côté serveur.",
            ADMIN_ALREADY_CONFIGURED: "Le mot de passe administrateur est déjà configuré.",
            INVALID_EMAIL: "Adresse e-mail invalide.",
            INVALID_CREDENTIALS: "Cette adresse n’est pas autorisée.",
            PASSWORD_TOO_SHORT: "Le mot de passe doit contenir au moins 10 caractères.",
          };
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Réessayez plus tard." });
          }
          if (messages[msg]) throw new TRPCError({ code: "FORBIDDEN", message: messages[msg] });
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Configuration impossible." });
        }
      }),
    verifyPassword: publicProcedure
      .input(z.object({
        email: z.string().trim().email().max(254),
        password: z.string().min(1).max(160),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await verifyAdminPasswordAndSendOtp({
            email: input.email,
            password: input.password,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "SETUP_REQUIRED") {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Configurez d’abord le mot de passe administrateur." });
          }
          if (msg === "EMAIL_DELIVERY_FAILED") {
            throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d’envoyer le code de vérification par e-mail pour le moment." });
          }
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques minutes." });
          }
          throw new TRPCError({ code: "UNAUTHORIZED", message: "Identifiants administrateur invalides." });
        }
      }),
    verifyOtp: publicProcedure
      .input(z.object({
        challengeId: z.string().min(16).max(128),
        code: z.string().trim().min(6).max(8),
      }))
      .mutation(async ({ input, ctx }) => {
        try {
          return await verifyAdminMfaOtp({
            challengeId: input.challengeId,
            code: input.code,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          const messages: Record<string, string> = {
            OTP_EXPIRED: "Ce code a expiré. Recommencez la connexion.",
            OTP_LOCKED: "Trop de tentatives erronées. Recommencez la connexion.",
            INVALID_CODE: "Saisissez le code à 6 chiffres.",
            OTP_MISMATCH: "Code OTP administrateur incorrect.",
          };
          if (msg.startsWith("RATE_LIMITED:")) {
            throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez." });
          }
          if (messages[msg]) throw new TRPCError({ code: "UNAUTHORIZED", message: messages[msg] });
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Vérification impossible." });
        }
      }),
  }),
  admin: router({
    listSalons: adminProcedure.query(async () => {
      try {
        return await listAllSalonsForAdmin();
      } catch (error) {
        console.error(`[Admin] listSalons failed (${safeDbErrorCode(error)})`);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: describeDbQueryError(error, "les salons"),
        });
      }
    }),
    listBookings: adminProcedure.query(async () => {
      try {
        return await listAllBookingsForAdmin();
      } catch (error) {
        console.error(`[Admin] listBookings failed (${safeDbErrorCode(error)})`);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: describeDbQueryError(error, "les réservations"),
        });
      }
    }),
    listPayments: adminProcedure.query(async () => {
      try {
        return await listSubscriptionPaymentsForAdmin();
      } catch (error) {
        console.error(`[Admin] listPayments failed (${safeDbErrorCode(error)})`);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: describeDbQueryError(error, "les paiements"),
        });
      }
    }),
    updateBookingStatus: adminProcedure
      .input(z.object({
        reference: z.string().trim().min(4).max(32),
        status: z.enum(["confirmed", "checked_in", "cancelled"]),
      }))
      .mutation(async ({ input }) => {
        try {
          return await updateBookingStatusByAdmin(input.reference, input.status);
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "BOOKING_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "Réservation introuvable." });
          }
          console.error(`[Admin] updateBookingStatus failed (${safeDbErrorCode(error)})`);
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: describeDbQueryError(error, "la réservation") });
        }
      }),
    pendingSalons: adminProcedure.query(async () => {
      let all;
      try {
        all = await listAllSalonsForAdmin();
      } catch (error) {
        console.error(`[Admin] pendingSalons failed (${safeDbErrorCode(error)})`);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: describeDbQueryError(error, "les salons en attente"),
        });
      }
      return all
        .filter(salon => salon.status === "pending")
        .map(salon => ({
          id: String(salon.id),
          dbId: salon.id,
          name: salon.name,
          code: salon.code,
          city: salon.city,
          address: salon.address,
          phone: salon.phone,
          submittedAt: salon.submittedAt,
          status: salon.status,
        }));
    }),
    decideSalon: adminProcedure.input(z.object({ id: z.number().int().positive(), status: z.enum(["approved", "rejected", "suspended"]) })).mutation(async ({ input }) => {
      try {
        return await decideSalonInDb(input.id, input.status);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "SALON_NOT_FOUND") {
          throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable." });
        }
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de mettre à jour ce salon." });
      }
    }),
    updateSalonPlan: adminProcedure
      .input(z.object({
        id: z.number().int().positive(),
        plan: z.enum(["free", "monthly", "annual"]),
      }))
      .mutation(async ({ input }) => {
        try {
          return await updateSalonPlanInDb(input.id, input.plan);
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "SALON_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable." });
          }
          if (msg === "PLAN_CHANGE_LOCKED") {
            throw new TRPCError({
              code: "CONFLICT",
              message: "Impossible de changer ce pack tant que le pack actuel n’est pas expiré.",
            });
          }
          throw toSafeInternalError("admin.updateSalonPlan", error, "Impossible d’activer ce forfait pour le moment.");
        }
      }),
    listAccounts: adminProcedure.query(async () => {
      try {
        return await listAccountsForAdmin();
      } catch (error) {
        throw toSafeInternalError("admin.listAccounts", error, "Impossible de charger les comptes pour le moment.");
      }
    }),
    createAccount: adminProcedure
      .input(z.object({
        phone: z.string().trim().min(8).max(24),
        pin: z.string().regex(/^\d{6}$/, "Le code PIN doit contenir exactement 6 chiffres."),
        name: z.string().trim().min(2).max(120),
        accountType: z.enum(["user", "salon"]),
        salonName: z.string().trim().max(160).optional(),
        city: z.string().trim().max(100).optional(),
        plan: z.enum(["free", "monthly", "annual"]).optional(),
      }))
      .mutation(async ({ input }) => {
        try {
          return await createAccountByAdmin(input);
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "INVALID_IDENTIFIER") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Numéro de téléphone invalide." });
          }
          if (msg === "INVALID_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Le code PIN doit contenir exactement 6 chiffres." });
          }
          if (msg === "INVALID_NAME") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Indiquez un nom valide (au moins 2 caractères)." });
          }
          if (msg === "ACCOUNT_EXISTS") {
            throw new TRPCError({ code: "CONFLICT", message: "Un compte existe déjà avec ce numéro." });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de créer le compte." });
        }
      }),
    resetAccountPin: adminProcedure
      .input(z.object({
        openId: z.string().min(4).max(128),
        pin: z.string().regex(/^\d{6}$/, "Le code PIN doit contenir exactement 6 chiffres."),
      }))
      .mutation(async ({ input }) => {
        try {
          return await resetAccountPinByAdmin(input);
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "ACCOUNT_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "Compte introuvable." });
          }
          if (msg === "INVALID_PIN") {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Le code PIN doit contenir exactement 6 chiffres." });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de mettre à jour le code PIN." });
        }
      }),
    setAccountStatus: adminProcedure
      .input(z.object({
        openId: z.string().min(4).max(128),
        status: z.enum(["active", "pending_approval", "rejected"]),
      }))
      .mutation(async ({ input }) => {
        try {
          return await setAccountStatusByAdmin(input);
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "ACCOUNT_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "Compte introuvable." });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de mettre à jour le statut." });
        }
      }),
    deleteAccount: adminProcedure
      .input(z.object({
        openId: z.string().min(4).max(128),
      }))
      .mutation(async ({ input }) => {
        try {
          await deleteAccountByAdmin(input);
          return { success: true } as const;
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "ACCOUNT_NOT_FOUND") {
            throw new TRPCError({ code: "NOT_FOUND", message: "Compte introuvable." });
          }
          if (msg === "HAS_LINKED_DATA") {
            throw new TRPCError({ code: "CONFLICT", message: "Ce compte possède des réservations liées : refusez l’accès au lieu de supprimer." });
          }
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de supprimer le compte." });
        }
      }),
  }),
});

export type AppRouter = typeof appRouter;
