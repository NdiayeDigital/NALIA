import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { bookings, clients, salonMembers, salons, services, users } from "../drizzle/schema";
import { getDb } from "./db";
import {
  createPublicBooking,
  getPublicBooking,
  getPublicSalon,
  getReservedIntervals,
  getReservedStarts,
  listMockNotifications,
  listPublicSalons,
  pushInAppNotification,
} from "./booking";
import {
  getAdminAuthStatus,
  setupInitialAdminPassword,
  verifyAdminMfaOtp,
  verifyAdminPasswordAndSendOtp,
} from "./adminAuth";
import {
  hasAnyAdminConfigured,
  requestOtpCode,
  verifyOtpCode,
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
      ownerEmailConfigured: Boolean(ENV.ownerEmail),
      hasAdminConfigured: hasAnyAdminConfigured(),
      otpRequired: true,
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
    list: publicProcedure.query(() => listMockNotifications()),
    send: adminProcedure.input(z.object({
      title: z.string().trim().min(2).max(120),
      body: z.string().trim().min(2).max(600),
      audience: z.enum(["all", "salons", "clients", "salon"]),
      salonCode: z.string().trim().max(32).optional(),
      kind: z.enum(["announcement", "booking_reminder", "system"]).default("announcement"),
      targetUrl: z.string().max(240).refine(val => !val || val.startsWith("/"), "URL interne requise").optional(),
    })).mutation(({ input }) => pushInAppNotification(input)),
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
          id: String(salon.id), name: salon.name, code: salon.publicCode, city: salon.city, address: salon.address ?? "", phone: salon.phone ?? "", status: salon.status, submittedAt: salon.createdAt.toISOString().slice(0, 10), description: salon.description ?? "", plan: salon.plan,
          portfolioCategories: [], portfolioPhotos: [],
          services: serviceRows.map(service => ({ id: String(service.id), name: service.name, description: service.description ?? "", duration: service.durationMinutes, price: service.priceXof, category: service.category })),
        },
        services: serviceRows,
        bookings: bookingRows.map(({ booking, client, service }) => ({ id: booking.reference, ticketToken: "", salonCode: salon.publicCode, salonName: salon.name, serviceId: String(service.id), serviceName: service.name, duration: service.durationMinutes, price: booking.priceXof, stylist: "Équipe du salon", date: booking.startsAt.toISOString().slice(0, 10), time: booking.startsAt.toISOString().slice(11, 16), clientName: client.name, clientPhone: client.phone, status: booking.status })),
        managers: memberRows.filter(({ member }) => member.role !== "principal").map(({ member, user }) => ({ id: String(member.id), salonCode: salon.publicCode, name: user.name ?? "Gestionnaire", email: user.email ?? "", role: member.role === "principal" ? "Planning" : member.role, availableDays: [1, 2, 3, 4, 5, 6], availableSlots: ["09:00", "10:30", "13:00", "14:30", "16:00"] })),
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
      .mutation(({ input, ctx }) => {
        try {
          return verifyAdminPasswordAndSendOtp({
            email: input.email,
            password: input.password,
            ip: getClientIp(ctx.req),
          });
        } catch (error) {
          const msg = error instanceof Error ? error.message : "UNKNOWN";
          if (msg === "SETUP_REQUIRED") {
            throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Configurez d’abord le mot de passe administrateur." });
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
    pendingSalons: adminProcedure.query(async () => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
      const rows = await db.select().from(salons).where(eq(salons.status, "pending"));
      return rows.map(salon => ({ id: String(salon.id), dbId: salon.id, name: salon.name, code: salon.publicCode, city: salon.city, address: salon.address ?? "", phone: salon.phone ?? "", submittedAt: salon.createdAt.toISOString().slice(0, 10), status: salon.status }));
    }),
    decideSalon: adminProcedure.input(z.object({ id: z.number().int().positive(), status: z.enum(["approved", "rejected", "suspended"]) })).mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
      await db.update(salons).set({ status: input.status, updatedAt: new Date() }).where(eq(salons.id, input.id));
      return { success: true } as const;
    }),
  }),
});

export type AppRouter = typeof appRouter;
