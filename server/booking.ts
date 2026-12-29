import crypto from "node:crypto";
import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { bookings, clients, salonMembers, salons, services } from "../drizzle/schema";
import { getDb } from "./db";
import { sendPushToBookingAudience } from "./_core/push";

export type SalonRole = "principal" | "Planning" | "Accueil" | "Clientèle" | "Catalogue";

export function normalizePhone(value: string) {
  return value.replace(/[^\d+]/g, "").replace(/^00/, "+");
}

function makeReference() {
  return `NL-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
}

function makeToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashToken(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function timingSafeHashEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isSlotOverlapping(
  candidateStart: Date,
  candidateEnd: Date,
  existingStart: Date,
  existingEnd: Date,
): boolean {
  return existingStart.getTime() < candidateEnd.getTime() && existingEnd.getTime() > candidateStart.getTime();
}

export function hasSalonPermission(role: SalonRole, allowed: SalonRole[]): boolean {
  return role === "principal" || allowed.includes(role);
}

export async function getUserSalonMemberships(userId: number): Promise<Array<{ salonId: number; role: SalonRole }>> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");

  const owned = await db
    .select({ id: salons.id })
    .from(salons)
    .where(eq(salons.ownerUserId, userId));

  const memberRows = await db
    .select({ salonId: salonMembers.salonId, role: salonMembers.role })
    .from(salonMembers)
    .where(and(eq(salonMembers.userId, userId), eq(salonMembers.active, 1)));

  const bySalon = new Map<number, SalonRole>();
  for (const row of memberRows) {
    bySalon.set(row.salonId, row.role);
  }
  for (const row of owned) {
    bySalon.set(row.id, "principal");
  }

  return Array.from(bySalon.entries()).map(([salonId, role]) => ({ salonId, role }));
}

export async function getPublicSalon(publicCode: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const salonRows = await db
    .select()
    .from(salons)
    .where(and(eq(salons.publicCode, publicCode.trim().toUpperCase()), eq(salons.status, "approved")))
    .limit(1);
  const salon = salonRows[0];
  if (!salon) return null;
  const serviceRows = await db
    .select()
    .from(services)
    .where(and(eq(services.salonId, salon.id), eq(services.active, 1)));
  return { salon, services: serviceRows };
}

export async function getReservedIntervals(salonId: number, from: Date, to: Date) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db
    .select({ startsAt: bookings.startsAt, endsAt: bookings.endsAt })
    .from(bookings)
    .where(
      and(
        eq(bookings.salonId, salonId),
        inArray(bookings.status, ["confirmed", "checked_in"]),
        lt(bookings.startsAt, to),
        gt(bookings.endsAt, from),
      ),
    );
  return rows.map(row => ({
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
  }));
}

export async function getReservedStarts(salonId: number, from: Date, to: Date) {
  const intervals = await getReservedIntervals(salonId, from, to);
  return intervals.map(interval => interval.startsAt);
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
    const salonRows = await tx
      .select()
      .from(salons)
      .where(and(eq(salons.publicCode, input.publicCode.trim().toUpperCase()), eq(salons.status, "approved")))
      .limit(1);
    const salon = salonRows[0];
    if (!salon) throw new Error("SALON_NOT_FOUND");
    const serviceRows = await tx
      .select()
      .from(services)
      .where(and(eq(services.id, input.serviceId), eq(services.salonId, salon.id), eq(services.active, 1)))
      .limit(1);
    const service = serviceRows[0];
    if (!service) throw new Error("SERVICE_NOT_FOUND");

    const endsAt = new Date(input.startsAt.getTime() + service.durationMinutes * 60_000);
    const collisions = await tx
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.salonId, salon.id),
          inArray(bookings.status, ["confirmed", "checked_in"]),
          lt(bookings.startsAt, endsAt),
          gt(bookings.endsAt, input.startsAt),
        ),
      )
      .limit(1);
    if (collisions.length) throw new Error("SLOT_UNAVAILABLE");

    const existingClient = await tx
      .select()
      .from(clients)
      .where(and(eq(clients.salonId, salon.id), eq(clients.phoneNormalized, normalizedPhone)))
      .limit(1);
    let clientId = existingClient[0]?.id;
    if (clientId) {
      await tx
        .update(clients)
        .set({
          name: input.clientName.trim(),
          email: input.clientEmail?.trim() || null,
          phone: input.clientPhone.trim(),
          updatedAt: new Date(),
        })
        .where(eq(clients.id, clientId));
    } else {
      const inserted = await tx.insert(clients).values({
        salonId: salon.id,
        name: input.clientName.trim(),
        phone: input.clientPhone.trim(),
        email: input.clientEmail?.trim() || null,
        phoneNormalized: normalizedPhone,
      });
      clientId = Number(inserted[0].insertId);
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
    });
    const bookingId = Number(insertedBooking[0].insertId);
    return {
      bookingId,
      reference,
      rawToken,
      salon,
      service,
      clientName: input.clientName.trim(),
      clientPhone: input.clientPhone.trim(),
      startsAt: input.startsAt,
      priceXof: service.priceXof,
      normalizedPhone,
    };
  });

  void sendPushToBookingAudience({
    salonId: result.salon.id,
    clientPhoneNormalized: result.normalizedPhone,
    bookingId: result.bookingId,
    kind: "booking_created",
    message: {
      title: "Réservation confirmée",
      body: `${result.clientName} · ${result.service.name}`,
      url: `/ticket/${result.reference}?token=${encodeURIComponent(result.rawToken)}`,
      tag: `booking-${result.reference}`,
    },
  }).catch(error => {
    console.warn("[Booking] push dispatch failed:", error instanceof Error ? error.message : "unknown");
  });
  return result;
}

export async function getPublicBooking(reference: string, rawToken: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db
    .select({ booking: bookings, salon: salons, service: services, client: clients })
    .from(bookings)
    .innerJoin(salons, eq(bookings.salonId, salons.id))
    .innerJoin(services, eq(bookings.serviceId, services.id))
    .innerJoin(clients, eq(bookings.clientId, clients.id))
    .where(and(eq(bookings.reference, reference), eq(bookings.ticketTokenHash, hashToken(rawToken))))
    .limit(1);
  const row = rows[0];
  if (!row || !timingSafeHashEquals(row.booking.ticketTokenHash, hashToken(rawToken))) return null;
  return row;
}
