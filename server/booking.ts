import crypto from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { bookings, clients, salons, services } from "../drizzle/schema";
import { getDb } from "./db";
import { sendPushToBookingAudience } from "./_core/push";

export function normalizePhone(value: string) {
  return value.replace(/[^\d+]/g, "").replace(/^00/, "+");
}

function makeReference() {
  return `NL-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

function makeToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function hashToken(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export async function getPublicSalon(publicCode: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const salonRows = await db.select().from(salons).where(and(eq(salons.publicCode, publicCode.trim().toUpperCase()), eq(salons.status, "approved"))).limit(1);
  const salon = salonRows[0];
  if (!salon) return null;
  const serviceRows = await db.select().from(services).where(and(eq(services.salonId, salon.id), eq(services.active, true)));
  return { salon, services: serviceRows };
}

export async function getReservedStarts(salonId: number, from: Date, to: Date) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db.select({ startsAt: bookings.startsAt }).from(bookings).where(and(
    eq(bookings.salonId, salonId),
    eq(bookings.status, "confirmed"),
    gt(bookings.startsAt, from),
    lt(bookings.startsAt, to),
  ));
  return rows.map(row => row.startsAt.toISOString());
}

export async function createPublicBooking(input: {
  publicCode: string;
  serviceId: number;
  startsAt: Date;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const normalizedPhone = normalizePhone(input.clientPhone);
  if (normalizedPhone.length < 8) throw new Error("PHONE_INVALID");
  if (input.clientName.trim().length < 2) throw new Error("NAME_INVALID");
  if (input.startsAt.getTime() < Date.now() - 60_000) throw new Error("DATE_IN_PAST");

  const result = await db.transaction(async tx => {
    const salonRows = await tx.select().from(salons).where(and(eq(salons.publicCode, input.publicCode.trim().toUpperCase()), eq(salons.status, "approved"))).limit(1);
    const salon = salonRows[0];
    if (!salon) throw new Error("SALON_NOT_FOUND");
    const serviceRows = await tx.select().from(services).where(and(eq(services.id, input.serviceId), eq(services.salonId, salon.id), eq(services.active, true))).limit(1);
    const service = serviceRows[0];
    if (!service) throw new Error("SERVICE_NOT_FOUND");

    const endsAt = new Date(input.startsAt.getTime() + service.durationMinutes * 60_000);
    const collisions = await tx.select({ id: bookings.id }).from(bookings).where(and(
      eq(bookings.salonId, salon.id),
      eq(bookings.status, "confirmed"),
      lt(bookings.startsAt, endsAt),
      gt(bookings.endsAt, input.startsAt),
    )).limit(1);
    if (collisions.length) throw new Error("SLOT_UNAVAILABLE");

    const existingClient = await tx.select().from(clients).where(and(eq(clients.salonId, salon.id), eq(clients.phoneNormalized, normalizedPhone))).limit(1);
    let clientId = existingClient[0]?.id;
    if (clientId) {
      await tx.update(clients).set({ name: input.clientName.trim(), email: input.clientEmail?.trim() || null, phone: input.clientPhone.trim(), updatedAt: new Date() }).where(eq(clients.id, clientId));
    } else {
      const inserted = await tx.insert(clients).values({ salonId: salon.id, name: input.clientName.trim(), phone: input.clientPhone.trim(), email: input.clientEmail?.trim() || null, phoneNormalized: normalizedPhone }).returning({ id: clients.id });
      clientId = inserted[0]!.id;
    }
    const rawToken = makeToken();
    const reference = makeReference();
    const insertedBooking = await tx.insert(bookings).values({
      reference,
      ticketTokenHash: hashToken(rawToken),
      salonId: salon.id,
      clientId,
      serviceId: service.id,
      startsAt: input.startsAt,
      endsAt,
      priceXof: service.priceXof,
      status: "confirmed",
    }).returning({ id: bookings.id });
    const bookingId = insertedBooking[0]!.id;
    return { bookingId, reference, rawToken, salon, service, clientName: input.clientName.trim(), clientPhone: input.clientPhone.trim(), startsAt: input.startsAt, priceXof: service.priceXof, normalizedPhone };
  });

  const date = result.startsAt.toISOString().slice(0, 10);
  const time = result.startsAt.toISOString().slice(11, 16);

  // Client confirmation notification
  void sendPushToBookingAudience({
    salonId: result.salon.id,
    clientPhoneNormalized: result.normalizedPhone,
    message: {
      title: "Réservation confirmée",
      body: `${result.salon.name} · ${result.service.name} le ${date} à ${time}`,
      url: `/ticket/${result.reference}?token=${encodeURIComponent(result.rawToken)}`,
      tag: `booking-${result.reference}`,
    },
  });

  // Salon notification
  void sendPushToBookingAudience({
    salonId: result.salon.id,
    message: {
      title: "Nouvelle réservation",
      body: `${result.clientName} · ${result.service.name} le ${date} à ${time}`,
      url: `/gestion`,
      tag: `salon-booking-${result.reference}`,
    },
  });

  return result;
}

export async function getPublicBooking(reference: string, rawToken: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db.select({ booking: bookings, salon: salons, service: services, client: clients }).from(bookings)
    .innerJoin(salons, eq(bookings.salonId, salons.id))
    .innerJoin(services, eq(bookings.serviceId, services.id))
    .innerJoin(clients, eq(bookings.clientId, clients.id))
    .where(and(eq(bookings.reference, reference), eq(bookings.ticketTokenHash, hashToken(rawToken)))).limit(1);
  return rows[0] ?? null;
}

