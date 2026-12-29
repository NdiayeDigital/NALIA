import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { bookings, clients, pushSubscriptions, salonMembers, salons, services, users } from "../drizzle/schema";
import { getDb } from "./db";
import { createPublicBooking, getPublicBooking, getPublicSalon, getReservedStarts, normalizePhone } from "./booking";
import { getPushPublicKey } from "./_core/push";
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

function toPublicBooking(value: Awaited<ReturnType<typeof getPublicBooking>>) {
  if (!value) return null;
  return {
    reference: value.booking.reference,
    salonCode: value.salon.publicCode,
    salonName: value.salon.name,
    salonAddress: value.salon.address ?? value.salon.city,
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
        services: value.services.map(service => ({ id: service.id, name: service.name, description: service.description ?? "", category: service.category, duration: service.durationMinutes, price: service.priceXof })),
      };
    }),
    reservedStarts: publicProcedure.input(z.object({ code: publicCode, from: z.string().datetime(), to: z.string().datetime() })).query(({ input }) => getPublicSalon(input.code).then(async value => {
      if (!value) throw new TRPCError({ code: "NOT_FOUND", message: "Salon introuvable ou non validé." });
      return getReservedStarts(value.salon.id, new Date(input.from), new Date(input.to));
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
    })).mutation(async ({ input }) => {
      try {
        const result = await createPublicBooking({ publicCode: input.salonCode, serviceId: input.serviceId, clientName: input.clientName, clientPhone: input.clientPhone, clientEmail: input.clientEmail, startsAt: parseStartsAt(input.date, input.time) });
        return { reference: result.reference, ticketToken: result.rawToken, salonCode: result.salon.publicCode };
      } catch (error) {
        const code = error instanceof Error ? error.message : "UNKNOWN";
        const messages: Record<string, string> = { SALON_NOT_FOUND: "Ce salon n’est plus disponible.", SERVICE_NOT_FOUND: "Cette prestation n’est plus disponible.", SLOT_UNAVAILABLE: "Ce créneau vient d’être réservé. Choisissez-en un autre.", PHONE_INVALID: "Vérifiez le numéro de téléphone.", NAME_INVALID: "Saisissez votre nom complet.", DATE_IN_PAST: "Choisissez une date à venir." };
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
  push: router({
    publicKey: publicProcedure.query(() => ({ publicKey: getPushPublicKey() })),
    subscribe: publicProcedure.input(z.object({ endpoint: z.string().url().max(2048), keys: z.object({ p256dh: z.string().min(16).max(255), auth: z.string().min(8).max(255) }), salonCode: publicCode.optional(), clientPhone: z.string().max(32).optional() })).mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "La base de données n’est pas disponible." });
      let salonId: number | null = null;
      if (input.salonCode) {
        const rows = await db.select({ id: salons.id }).from(salons).where(and(eq(salons.publicCode, input.salonCode), eq(salons.status, "approved"))).limit(1);
        salonId = rows[0]?.id ?? null;
      }
      await db.insert(pushSubscriptions).values({ endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, salonId, clientPhoneNormalized: input.clientPhone ? normalizePhone(input.clientPhone) : null, userId: ctx.user ? Number(ctx.user.id) : null }).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { p256dh: input.keys.p256dh, auth: input.keys.auth, salonId, clientPhoneNormalized: input.clientPhone ? normalizePhone(input.clientPhone) : null, userId: ctx.user ? Number(ctx.user.id) : null, lastUsedAt: new Date() } });
      return { success: true } as const;
    }),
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
        managers: memberRows.filter(({ member }) => member.role !== "principal").map(({ member, user }) => ({ id: String(member.id), name: user.name ?? "Gestionnaire", email: user.email ?? "", role: member.role === "principal" ? "Planning" : member.role })),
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
    checkIn: protectedProcedure.input(z.object({ reference: z.string().trim().min(4).max(24) })).mutation(async ({ input, ctx }) => {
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
