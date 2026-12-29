import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { bookings, clients, pushSubscriptions, salonMembers, salons, services, users } from "../drizzle/schema";
import { getDb } from "./db";
import {
  createPublicBooking,
  getPublicBooking,
  getPublicSalon,
  getReservedIntervals,
  getReservedStarts,
  getUserSalonMemberships,
  hasSalonPermission,
  hashToken,
  timingSafeHashEquals,
} from "./booking";
import { getPushPublicKey, sendPushToBookingAudience } from "./_core/push";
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

function getClientIp(req: { headers?: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }) {
  const forwarded = req.headers?.["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (typeof raw === "string" && raw.trim()) return raw.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function toPublicBooking(value: Awaited<ReturnType<typeof getPublicBooking>>) {
  if (!value) return null;
  return {
    reference: value.booking.reference,
    salonCode: value.salon.publicCode,
    salonName: value.salon.name,
    salonAddress: value.salon.address ?? value.salon.city,
    salonPhone: value.salon.phone ?? "",
    serviceName: value.service.name,
    duration: value.service.durationMinutes,
    price: value.booking.priceXof,
    startsAt: value.booking.startsAt,
    endsAt: value.booking.endsAt,
    clientName: value.client.name,
    clientPhone: value.client.phone,
    status: value.booking.status,
  };
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  publicSalon: router({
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
    reservedStarts: publicProcedure
      .input(z.object({ code: publicCode, from: z.string().datetime(), to: z.string().datetime() }))
      .query(async ({ input }) => {
        const value = await getPublicSalon(input.code);
        if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
        return getReservedStarts(value.salon.id, new Date(input.from), new Date(input.to));
      }),
    reservedIntervals: publicProcedure
      .input(z.object({ code: publicCode, from: z.string().datetime(), to: z.string().datetime() }))
      .query(async ({ input }) => {
        const value = await getPublicSalon(input.code);
        if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
        return getReservedIntervals(value.salon.id, new Date(input.from), new Date(input.to));
      }),
  }),
  booking: router({
    create: publicProcedure
      .input(
        z.object({
          salonCode: publicCode,
          serviceId: z.number().int().positive(),
          date: bookingDate,
          time: bookingTime,
          clientName: z.string().trim().min(2).max(160),
          clientPhone: z.string().trim().min(8).max(32),
          clientEmail: z.string().email().max(320).optional().or(z.literal("")),
        }),
      )
      .mutation(async ({ input, ctx }) => {
        const ip = getClientIp(ctx.req);
        const limit = checkRateLimit(`booking:${ip}`, 10, 60_000);
        if (!limit.allowed) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: `Trop de tentatives. Réessayez dans ${limit.retryAfterSeconds} s.`,
          });
        }

        try {
          const result = await createPublicBooking({
            publicCode: input.salonCode,
            serviceId: input.serviceId,
            clientName: input.clientName,
            clientPhone: input.clientPhone,
            clientEmail: input.clientEmail,
            startsAt: parseStartsAt(input.date, input.time),
          });
          return { reference: result.reference, ticketToken: result.rawToken, salonCode: result.salon.publicCode };
        } catch (error) {
          const code = error instanceof Error ? error.message : "UNKNOWN";
          const messages: Record<string, string> = {
            SALON_NOT_FOUND: "Ce salon n’est plus disponible.",
            SERVICE_NOT_FOUND: "Cette prestation n’est plus disponible.",
            SLOT_UNAVAILABLE: "Ce créneau vient d’être réservé. Choisissez-en un autre.",
            PHONE_INVALID: "Vérifiez le numéro de téléphone.",
            NAME_INVALID: "Saisissez votre nom complet.",
            DATE_IN_PAST: "Choisissez une date à venir.",
          };
          if (messages[code]) throw new TRPCError({ code: "CONFLICT", message: messages[code] });
          throw error;
        }
      }),
    byTicket: publicProcedure
      .input(z.object({ reference: z.string().trim().min(4).max(24), token: z.string().min(20).max(128) }))
      .query(async ({ input }) => {
        const booking = toPublicBooking(await getPublicBooking(input.reference.toUpperCase(), input.token));
        if (!booking) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable ou lien expiré." });
        return booking;
      }),
  }),
  push: router({
    publicKey: publicProcedure.query(() => ({ publicKey: getPushPublicKey() })),
    subscribe: publicProcedure
      .input(
        z.object({
          endpoint: z.string().url().max(2048),
          keys: z.object({ p256dh: z.string().min(16).max(255), auth: z.string().min(8).max(255) }),
          salonCode: publicCode.optional(),
          bookingReference: z.string().trim().min(4).max(24).optional(),
          ticketToken: z.string().min(20).max(128).optional(),
        }),
      )
      .mutation(async ({ input, ctx }) => {
        const ip = getClientIp(ctx.req);
        const limit = checkRateLimit(`push:${ip}`, 15, 60_000);
        if (!limit.allowed) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: `Trop de tentatives. Réessayez dans ${limit.retryAfterSeconds} s.`,
          });
        }

        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });

        let salonId: number | null = null;
        let clientPhoneNormalized: string | null = null;

        if (input.salonCode) {
          if (!ctx.user) {
            throw new TRPCError({ code: "UNAUTHORIZED", message: "Connectez-vous pour activer les alertes de ce salon." });
          }
          const salonRows = await db
            .select({ id: salons.id })
            .from(salons)
            .where(and(eq(salons.publicCode, input.salonCode), eq(salons.status, "approved")))
            .limit(1);
          const targetSalon = salonRows[0];
          if (!targetSalon) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable." });
          }
          const memberships = await getUserSalonMemberships(Number(ctx.user.id));
          if (!memberships.some(m => m.salonId === targetSalon.id)) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Vous n’avez pas accès aux alertes de ce salon." });
          }
          salonId = targetSalon.id;
        }

        if (input.bookingReference && input.ticketToken) {
          const booking = await getPublicBooking(input.bookingReference.toUpperCase(), input.ticketToken);
          if (!booking) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable ou lien expiré." });
          }
          clientPhoneNormalized = booking.client.phoneNormalized;
        }

        if (!salonId && !clientPhoneNormalized) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Fournissez un salon autorisé ou un ticket valide pour activer les notifications.",
          });
        }

        await db
          .insert(pushSubscriptions)
          .values({
            endpoint: input.endpoint,
            p256dh: input.keys.p256dh,
            auth: input.keys.auth,
            salonId,
            clientPhoneNormalized,
            userId: ctx.user ? Number(ctx.user.id) : null,
          })
          .onDuplicateKeyUpdate({
            set: {
              p256dh: input.keys.p256dh,
              auth: input.keys.auth,
              salonId,
              clientPhoneNormalized,
              userId: ctx.user ? Number(ctx.user.id) : null,
            },
          });
        return { success: true } as const;
      }),
  }),
  salonDashboard: router({
    summary: protectedProcedure.query(async ({ ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });

      const memberships = await getUserSalonMemberships(Number(ctx.user.id));
      const primary = memberships[0];
      if (!primary) throw new TRPCError({ code: "NOT_FOUND", message: "Aucun salon associé à ce compte." });

      const salonRows = await db.select().from(salons).where(eq(salons.id, primary.salonId)).limit(1);
      const salon = salonRows[0];
      if (!salon) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable." });

      const canViewClientPhone = hasSalonPermission(primary.role, ["Planning", "Accueil", "Clientèle"]);
      const serviceRows = await db.select().from(services).where(eq(services.salonId, salon.id));
      const bookingRows = await db
        .select({ booking: bookings, client: clients, service: services })
        .from(bookings)
        .innerJoin(clients, eq(bookings.clientId, clients.id))
        .innerJoin(services, eq(bookings.serviceId, services.id))
        .where(eq(bookings.salonId, salon.id));
      const memberRows = await db
        .select({ member: salonMembers, user: users })
        .from(salonMembers)
        .innerJoin(users, eq(salonMembers.userId, users.id))
        .where(and(eq(salonMembers.salonId, salon.id), eq(salonMembers.active, 1)));

      return {
        role: primary.role,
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
          portfolioCategories: [],
          portfolioPhotos: [],
          services: serviceRows.map(service => ({
            id: String(service.id),
            name: service.name,
            description: service.description ?? "",
            duration: service.durationMinutes,
            price: service.priceXof,
            category: service.category,
          })),
        },
        services: serviceRows,
        bookings: bookingRows.map(({ booking, client, service }) => ({
          id: booking.reference,
          ticketToken: "",
          salonCode: salon.publicCode,
          salonName: salon.name,
          serviceId: String(service.id),
          serviceName: service.name,
          duration: service.durationMinutes,
          price: booking.priceXof,
          stylist: "Équipe du salon",
          date: booking.startsAt.toISOString().slice(0, 10),
          time: booking.startsAt.toISOString().slice(11, 16),
          clientName: client.name,
          clientPhone: canViewClientPhone ? client.phone : "Masqué",
          status: booking.status,
        })),
        managers: memberRows
          .filter(({ member }) => member.role !== "principal")
          .map(({ member, user }) => ({
            id: String(member.id),
            name: user.name ?? "Gestionnaire",
            email: user.email ?? "",
            role: member.role === "principal" ? "Planning" : member.role,
          })),
      };
    }),
    updateService: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          name: z.string().trim().min(2).max(160),
          description: z.string().max(2000),
          priceXof: z.number().int().nonnegative(),
          durationMinutes: z.number().int().min(5).max(720),
          active: z.boolean(),
        }),
      )
      .mutation(async ({ input, ctx }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });

        const memberships = await getUserSalonMemberships(Number(ctx.user.id));
        const serviceRows = await db
          .select({ salonId: services.salonId })
          .from(services)
          .where(eq(services.id, input.id))
          .limit(1);
        const serviceRow = serviceRows[0];
        const membership = serviceRow ? memberships.find(m => m.salonId === serviceRow.salonId) : undefined;
        if (!membership || !hasSalonPermission(membership.role, ["Catalogue"])) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Vous ne pouvez pas modifier cette prestation." });
        }

        await db
          .update(services)
          .set({
            name: input.name,
            description: input.description,
            priceXof: input.priceXof,
            durationMinutes: input.durationMinutes,
            active: input.active ? 1 : 0,
            updatedAt: new Date(),
          })
          .where(eq(services.id, input.id));
        return { success: true } as const;
      }),
    checkIn: protectedProcedure
      .input(
        z.object({
          reference: z.string().trim().min(4).max(24),
          token: z.string().min(20).max(128).optional(),
        }),
      )
      .mutation(async ({ input, ctx }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });

        const memberships = await getUserSalonMemberships(Number(ctx.user.id));
        const authorizedIds = memberships
          .filter(m => hasSalonPermission(m.role, ["Planning", "Accueil"]))
          .map(m => m.salonId);
        if (!authorizedIds.length) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Votre rôle ne permet pas le pointage des tickets." });
        }

        const rows = await db
          .select({ booking: bookings, client: clients, salon: salons })
          .from(bookings)
          .innerJoin(clients, eq(bookings.clientId, clients.id))
          .innerJoin(salons, eq(bookings.salonId, salons.id))
          .where(and(eq(bookings.reference, input.reference.toUpperCase()), inArray(bookings.salonId, authorizedIds)))
          .limit(1);
        const row = rows[0];
        if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket introuvable pour ce salon." });

        if (input.token && !timingSafeHashEquals(row.booking.ticketTokenHash, hashToken(input.token))) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Jeton QR invalide pour cette réservation." });
        }
        if (row.booking.status !== "confirmed") {
          throw new TRPCError({ code: "CONFLICT", message: "Ce ticket a déjà été pointé ou annulé." });
        }
        if (row.booking.startsAt.toISOString().slice(0, 10) !== new Date().toISOString().slice(0, 10)) {
          throw new TRPCError({ code: "CONFLICT", message: "Ce ticket ne peut être pointé qu’à la date du rendez-vous." });
        }

        await db
          .update(bookings)
          .set({ status: "checked_in", checkedInAt: new Date(), updatedAt: new Date() })
          .where(eq(bookings.id, row.booking.id));

        void sendPushToBookingAudience({
          salonId: row.salon.id,
          clientPhoneNormalized: row.client.phoneNormalized,
          bookingId: row.booking.id,
          kind: "booking_checked_in",
          message: {
            title: "Arrivée enregistrée",
            body: `${row.client.name} est arrivé·e (${row.booking.reference}).`,
            url: `/gestion`,
            tag: `checkin-${row.booking.reference}`,
          },
        }).catch(error => {
          console.warn("[CheckIn] push dispatch failed:", error instanceof Error ? error.message : "unknown");
        });

        return { success: true } as const;
      }),
    cancelBooking: protectedProcedure
      .input(z.object({ reference: z.string().trim().min(4).max(24) }))
      .mutation(async ({ input, ctx }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });

        const memberships = await getUserSalonMemberships(Number(ctx.user.id));
        const authorizedIds = memberships
          .filter(m => hasSalonPermission(m.role, ["Planning"]))
          .map(m => m.salonId);
        if (!authorizedIds.length) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Votre rôle ne permet pas d’annuler des rendez-vous." });
        }

        const rows = await db
          .select({ booking: bookings, client: clients, salon: salons })
          .from(bookings)
          .innerJoin(clients, eq(bookings.clientId, clients.id))
          .innerJoin(salons, eq(bookings.salonId, salons.id))
          .where(and(eq(bookings.reference, input.reference.toUpperCase()), inArray(bookings.salonId, authorizedIds)))
          .limit(1);
        const row = rows[0];
        if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Réservation introuvable pour ce salon." });
        if (row.booking.status !== "confirmed") {
          throw new TRPCError({ code: "CONFLICT", message: "Seule une réservation confirmée peut être annulée." });
        }

        await db
          .update(bookings)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(bookings.id, row.booking.id));

        void sendPushToBookingAudience({
          salonId: row.salon.id,
          clientPhoneNormalized: row.client.phoneNormalized,
          bookingId: row.booking.id,
          kind: "booking_cancelled",
          message: {
            title: "Rendez-vous annulé",
            body: `Le rendez-vous ${row.booking.reference} chez ${row.salon.name} a été annulé.`,
            url: `/salon/${row.salon.publicCode}`,
            tag: `cancel-${row.booking.reference}`,
          },
        }).catch(error => {
          console.warn("[Cancel] push dispatch failed:", error instanceof Error ? error.message : "unknown");
        });

        return { success: true } as const;
      }),
  }),
  admin: router({
    pendingSalons: adminProcedure.query(async () => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
      const rows = await db.select().from(salons).where(eq(salons.status, "pending"));
      return rows.map(salon => ({
        id: String(salon.id),
        dbId: salon.id,
        name: salon.name,
        code: salon.publicCode,
        city: salon.city,
        address: salon.address ?? "",
        phone: salon.phone ?? "",
        submittedAt: salon.createdAt.toISOString().slice(0, 10),
        status: salon.status,
      }));
    }),
    decideSalon: adminProcedure
      .input(z.object({ id: z.number().int().positive(), status: z.enum(["approved", "rejected", "suspended"]) }))
      .mutation(async ({ input }) => {
        const db = await getDb();
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
        await db.update(salons).set({ status: input.status, updatedAt: new Date() }).where(eq(salons.id, input.id));
        return { success: true } as const;
      }),
  }),
});

export type AppRouter = typeof appRouter;
