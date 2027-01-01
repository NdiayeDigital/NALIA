import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { bookings, clients, salonMembers, salons, services, users } from "../drizzle/schema";
import { describeDbQueryError, getDb, safeDbErrorCode } from "./db";
import {
  createPublicBooking,
  decideSalonInDb,
  filterNotificationsForViewer,
  getPublicBooking,
  getPublicSalon,
  getReservedIntervals,
  getReservedStarts,
  listAllBookingsForAdmin,
  listAllSalonsForAdmin,
  listMockNotifications,
  listPublicSalons,
  listSubscriptionPaymentsForAdmin,
  pushInAppNotification,
  registerSalonInDb,
  updateBookingStatusByAdmin,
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
  getAdminAuthStatus,
  setupInitialAdminPassword,
  verifyAdminMfaOtp,
  verifyAdminPasswordAndSendOtp,
} from "./adminAuth";
import {
  changeOwnPin,
  completePhonePinSetup,
  createAccountByAdmin,
  deleteAccountByAdmin,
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
    stylist: "stylist" in value.booking ? value.booking.stylist : "Équipe du salon",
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
    loginWithPin: publicProcedure
      .input(z.object({
        phone: z.string().trim().min(8).max(24),
        pin: z.string().regex(/^\d{6}$/, "Le code secret doit contenir exactement 6 chiffres."),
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
            throw new TRPCError({ code: "BAD_REQUEST", message: "Saisissez votre code secret à 6 chiffres." });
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
              message: "Numéro ou code secret incorrect.",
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
    list: publicProcedure.query(() => listPublicSalons()),
    byCode: publicProcedure.input(z.object({ code: publicCode })).query(async ({ input }) => {
      const value = await getPublicSalon(input.code);
      if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
      return {
        id: value.salon.id,
        name: value.salon.name,
        code: value.salon.publicCode,
        description: value.salon.description ?? "",
        city: value.salon.city,
        address: value.salon.address ?? "",
        phone: value.salon.phone ?? "",
        plan: value.salon.plan,
        stylists: "stylists" in value.salon ? value.salon.stylists : [],
        services: value.services.map(service => ({
          id: service.id,
          name: service.name,
          description: service.description ?? "",
          category: service.category,
          duration: service.durationMinutes,
          price: service.priceXof,
        })),
      };
    }),
    reservedStarts: publicProcedure.input(z.object({ code: publicCode, from: z.string().datetime(), to: z.string().datetime() })).query(({ input }) => getPublicSalon(input.code).then(async value => {
      if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
      return getReservedStarts(value.salon.id, new Date(input.from), new Date(input.to));
    })),
    reservedIntervals: publicProcedure.input(z.object({ code: publicCode, from: z.string().datetime(), to: z.string().datetime(), stylist: z.string().optional() })).query(({ input }) => getPublicSalon(input.code).then(async value => {
      if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
      return getReservedIntervals(value.salon.id, new Date(input.from), new Date(input.to), input.stylist);
    })),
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
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d’enregistrer ce salon." });
        }
      }),
  }),
  booking: router({
    create: publicProcedure.input(z.object({
      salonCode: publicCode,
      serviceId: z.number().int().positive(),
      date: bookingDate,
      time: bookingTime,
      clientName: z.string().trim().min(2).max(160),
      clientPhone: z.string().trim().min(8).max(32),
      clientEmail: z.string().email().max(320).optional().or(z.literal("")),
      stylist: z.string().trim().max(120).optional(),
      durationMinutes: z.number().int().min(15).max(600).optional(),
      whatsappOptIn: z.boolean().optional(),
      reminderMinutesBefore: z.number().int().min(15).max(1440).optional(),
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`booking:${getClientIp(ctx.req)}`, 15, 10 * 60 * 1000);
      if (!rate.allowed) {
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de réservations en peu de temps. Patientez quelques minutes avant de réessayer." });
      }
      try {
        const result = await createPublicBooking({
          publicCode: input.salonCode,
          serviceId: input.serviceId,
          clientName: input.clientName,
          clientPhone: input.clientPhone,
          clientEmail: input.clientEmail || ctx.user?.email || undefined,
          stylist: input.stylist,
          durationMinutes: input.durationMinutes,
          whatsappOptIn: input.whatsappOptIn,
          reminderMinutesBefore: input.reminderMinutesBefore,
          startsAt: parseStartsAt(input.date, input.time),
        });
        return { reference: result.reference, ticketToken: result.rawToken, salonCode: result.salon.publicCode, stylist: result.stylist };
      } catch (error) {
        const code = error instanceof Error ? error.message : "UNKNOWN";
        const messages: Record<string, string> = {
          SALON_NOT_FOUND: "Ce salon n’est plus disponible. Choisissez un autre salon.",
          SERVICE_NOT_FOUND: "Cette prestation n’est plus disponible. Choisissez-en une autre.",
          SLOT_UNAVAILABLE: "Ce créneau vient d’être pris. Choisissez-en un autre.",
          PHONE_INVALID: "Vérifiez votre numéro de téléphone (au moins 8 chiffres).",
          NAME_INVALID: "Indiquez votre prénom ou votre nom pour préparer votre ticket.",
          DATE_IN_PAST: "Ce créneau est déjà passé. Choisissez une heure à venir.",
        };
        if (messages[code]) throw new TRPCError({ code: "CONFLICT", message: messages[code] });
        throw error;
      }
    }),
    byTicket: publicProcedure.input(z.object({ reference: z.string().trim().min(4).max(24), token: z.string().min(20).max(128) })).query(async ({ input }) => {
      const booking = toPublicBooking(await getPublicBooking(input.reference.toUpperCase(), input.token));
      if (!booking) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable ou lien expiré." });
      return booking;
    }),
  }),
  notifications: router({
    list: publicProcedure.query(async ({ ctx }) => {
      const all = await listMockNotifications();
      return filterNotificationsForViewer(all, ctx.user);
    }),
    capabilities: publicProcedure.query(async () => getNotificationCapabilities()),
    listReminders: protectedProcedure.input(z.object({ salonCode: z.string().trim().max(32).optional() }).optional()).query(async ({ input, ctx }) => {
      const all = await listScheduledReminders();
      const targetCode = input?.salonCode?.trim().toUpperCase();
      if (ctx.user.role === "admin") {
        return targetCode ? all.filter(r => r.salonCode.toUpperCase() === targetCode) : all;
      }
      if (ctx.user.accountType === "salon" && targetCode) {
        const db = await getDb();
        if (db) {
          const owned = await db
            .select({ publicCode: salons.publicCode })
            .from(salons)
            .where(and(eq(salons.ownerUserId, Number(ctx.user.id)), eq(salons.publicCode, targetCode)))
            .limit(1);
          if (owned[0]) {
            return all.filter(r => r.salonCode.toUpperCase() === targetCode);
          }
        } else {
          return all.filter(r => r.salonCode.toUpperCase() === targetCode);
        }
      }
      const filtered = targetCode ? all.filter(r => r.salonCode.toUpperCase() === targetCode) : all;
      return filtered.map(({ clientPhone: _hidden, whatsappUrl: _hiddenUrl, ...safe }) => ({ ...safe, clientPhone: "", whatsappUrl: null }));
    }),
    scheduleReminder: publicProcedure.input(z.object({
      reference: z.string().trim().min(4).max(32),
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
      return scheduleBookingReminder(input);
    }),
    cancelReminder: publicProcedure.input(z.object({
      reference: z.string().trim().min(4).max(32),
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`reminder-cancel:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1000);
      if (!rate.allowed) {
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Trop de requêtes. Patientez quelques minutes." });
      }
      await cancelBookingReminder(input.reference);
      return { ok: true } as const;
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
    })).mutation(async ({ input }) => pushInAppNotification(input)),
  }),
  salonDashboard: router({
    summary: protectedProcedure.query(async ({ ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
      const ownerRows = await db.select().from(salons).where(eq(salons.ownerUserId, Number(ctx.user.id))).limit(1);
      const salon = ownerRows[0];
      if (!salon) throw new TRPCError({ code: "NOT_FOUND", message: "Aucun salon associé à ce compte." });
      const serviceRows = await db.select().from(services).where(eq(services.salonId, salon.id));
      const bookingRows = await db.select({ booking: bookings, client: clients, service: services }).from(bookings)
        .innerJoin(clients, eq(bookings.clientId, clients.id))
        .innerJoin(services, eq(bookings.serviceId, services.id))
        .where(eq(bookings.salonId, salon.id));
      const memberRows = await db.select({ member: salonMembers, user: users }).from(salonMembers)
        .innerJoin(users, eq(salonMembers.userId, users.id))
        .where(and(eq(salonMembers.salonId, salon.id), eq(salonMembers.active, true)));
      return {
        salon: {
          id: String(salon.id), name: salon.name, code: salon.publicCode, city: salon.city, address: salon.address ?? "", phone: salon.phone ?? "", status: salon.status, submittedAt: salon.createdAt.toISOString().slice(0, 10), description: salon.description ?? "", plan: salon.status === "approved" ? salon.plan : "free", requestedPlan: salon.plan,
          portfolioCategories: [], portfolioPhotos: [],
          services: serviceRows.map(service => ({ id: String(service.id), name: service.name, description: service.description ?? "", duration: service.durationMinutes, price: service.priceXof, category: service.category })),
        },
        services: serviceRows,
        bookings: bookingRows.map(({ booking, client, service }) => ({ id: booking.reference, ticketToken: "", salonCode: salon.publicCode, salonName: salon.name, serviceId: String(service.id), serviceName: service.name, duration: service.durationMinutes, price: booking.priceXof, stylist: "Équipe du salon", date: booking.startsAt.toISOString().slice(0, 10), time: booking.startsAt.toISOString().slice(11, 16), clientName: client.name, clientPhone: client.phone, status: booking.status })),
        managers: memberRows.filter(({ member }) => member.role !== "principal").map(({ member, user }) => ({ id: String(member.id), salonCode: salon.publicCode, name: user.name ?? "Gestionnaire", email: user.email ?? "", role: member.role === "principal" ? "Planning" : member.role, availableDays: [1, 2, 3, 4, 5, 6], availableSlots: ["09:00", "10:30", "13:00", "14:30", "16:00"] })),
      };
    }),
    createService: protectedProcedure
      .input(z.object({
        salonId: z.number().int().positive(),
        name: z.string().trim().min(2).max(160),
        description: z.string().max(2000).default(""),
        category: z.enum(["coiffure", "maquillage"]),
        priceXof: z.number().int().nonnegative(),
        durationMinutes: z.number().int().min(5).max(720),
      }))
      .mutation(async ({ input, ctx }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
        const owned = await db
          .select({ id: salons.id })
          .from(salons)
          .where(and(eq(salons.id, input.salonId), eq(salons.ownerUserId, Number(ctx.user.id))))
          .limit(1);
        if (!owned[0]) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Vous ne pouvez pas modifier ce salon." });
        }
        const inserted = await db
          .insert(services)
          .values({
            salonId: input.salonId,
            name: input.name,
            description: input.description || "Prestation réalisée sur rendez-vous.",
            category: input.category,
            durationMinutes: input.durationMinutes,
            priceXof: input.priceXof,
            active: true,
          })
          .returning();
        const created = inserted[0]!;
        return {
          id: created.id,
          name: created.name,
          description: created.description ?? "",
          category: created.category,
          duration: created.durationMinutes,
          price: created.priceXof,
          active: created.active,
        };
      }),
    updateService: protectedProcedure.input(z.object({ id: z.number().int().positive(), name: z.string().trim().min(2).max(160), description: z.string().max(2000), priceXof: z.number().int().nonnegative(), durationMinutes: z.number().int().min(5).max(720), active: z.boolean() })).mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
      const salonsOwned = await db.select({ id: salons.id }).from(salons).where(eq(salons.ownerUserId, Number(ctx.user.id))).limit(10);
      const serviceRows = await db.select({ salonId: services.salonId }).from(services).where(eq(services.id, input.id)).limit(1);
      if (!serviceRows[0] || !salonsOwned.some(item => item.id === serviceRows[0].salonId)) throw new TRPCError({ code: "FORBIDDEN", message: "Vous ne pouvez pas modifier cette prestation." });
      await db.update(services).set({ name: input.name, description: input.description, priceXof: input.priceXof, durationMinutes: input.durationMinutes, active: input.active, updatedAt: new Date() }).where(eq(services.id, input.id));
      return { success: true } as const;
    }),
    checkIn: protectedProcedure.input(z.object({ reference: z.string().trim().min(4).max(24), token: z.string().min(20).max(128).optional() })).mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
      const ownedSalons = await db.select({ id: salons.id }).from(salons).where(eq(salons.ownerUserId, Number(ctx.user.id)));
      const ownedIds = new Set(ownedSalons.map(item => item.id));
      const rows = await db.select({ booking: bookings, client: clients }).from(bookings).innerJoin(clients, eq(bookings.clientId, clients.id)).where(eq(bookings.reference, input.reference.toUpperCase())).limit(1);
      const row = rows[0];
      if (!row || !ownedIds.has(row.booking.salonId)) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable pour ce salon." });
      if (row.booking.status !== "confirmed") throw new TRPCError({ code: "CONFLICT", message: "Ce ticket a déjà été pointé ou annulé." });
      if (row.booking.startsAt.toISOString().slice(0, 10) !== new Date().toISOString().slice(0, 10)) throw new TRPCError({ code: "CONFLICT", message: "Ce ticket ne peut être pointé qu’à la date du rendez-vous." });
      await db.update(bookings).set({ status: "checked_in", checkedInAt: new Date(), updatedAt: new Date() }).where(eq(bookings.id, row.booking.id));
      return { success: true } as const;
    }),
  }),
  adminAuth: router({
    status: publicProcedure.query(() => getAdminAuthStatus()),
    setupPassword: publicProcedure
      .input(z.object({
        email: z.string().trim().email().max(254),
        password: z.string().min(10).max(160),
      }))
      .mutation(({ input, ctx }) => {
        try {
          return setupInitialAdminPassword({
            email: input.email,
            password: input.password,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          const messages: Record<string, string> = {
            ADMIN_LOCKED_BY_ENV: "Le mot de passe admin est verrouillé par la variable serveur ADMIN_PASSWORD.",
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
            throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Échec de l’envoi du code OTP par e-mail. Vérifiez RESEND_API_KEY et EMAIL_FROM." });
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
    listAccounts: adminProcedure.query(async () => listAccountsForAdmin()),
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
