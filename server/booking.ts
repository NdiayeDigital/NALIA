import crypto from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { bookings, clients, salons, services } from "../drizzle/schema";
import { getDb } from "./db";
import {
  emitRealtimeNotification,
  registerNotificationBroadcaster,
  scheduleBookingReminder,
} from "./notificationsHub";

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

export function timingSafeHashEquals(a: string, b: string) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isSlotOverlapping(
  startA: Date,
  endA: Date,
  startB: Date,
  endB: Date,
) {
  return startA.getTime() < endB.getTime() && endA.getTime() > startB.getTime();
}

export function hasSalonPermission(role: string, allowedRoles: string[]) {
  if (role === "principal" || role === "Principale") return true;
  return allowedRoles.includes(role);
}

// ============================================================================
// In-memory store when DATABASE_URL is not configured (e.g., local/preview mode).
// When DATABASE_URL (Supabase/Postgres) is set, Drizzle queries run directly.
// ============================================================================
export type MockSalon = {
  id: number;
  name: string;
  publicCode: string;
  description: string | null;
  city: string;
  address: string | null;
  phone: string | null;
  status: "approved" | "pending" | "rejected" | "suspended";
  plan: "free" | "monthly" | "annual";
  stylists: string[];
};

type MockService = {
  id: number;
  salonId: number;
  name: string;
  description: string | null;
  category: "coiffure" | "maquillage";
  durationMinutes: number;
  priceXof: number;
  active: boolean;
};

type MockClient = {
  id: number;
  salonId: number;
  name: string;
  phone: string;
  email: string | null;
  phoneNormalized: string;
};

type MockBooking = {
  id: number;
  reference: string;
  ticketTokenHash: string;
  salonId: number;
  clientId: number;
  serviceId: number;
  stylist: string;
  startsAt: Date;
  endsAt: Date;
  priceXof: number;
  status: "confirmed" | "checked_in" | "cancelled";
};

export type InAppNotification = {
  id: string;
  title: string;
  body: string;
  audience: "all" | "salons" | "clients" | "salon";
  salonCode?: string;
  kind: "announcement" | "booking_reminder" | "system";
  targetUrl?: string;
  createdAt: string;
};

const mockSalons: MockSalon[] = [];
const mockServices: MockService[] = [];
const mockClients: MockClient[] = [];
const mockBookings: MockBooking[] = [];
const mockNotifications: InAppNotification[] = [];

let nextMockClientId = 1;
let nextMockBookingId = 1;

export function listMockNotifications() {
  return [...mockNotifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function pushInAppNotification(input: Omit<InAppNotification, "id" | "createdAt">): InAppNotification {
  const item: InAppNotification = {
    ...input,
    id: `notif-${crypto.randomBytes(4).toString("hex")}`,
    createdAt: new Date().toISOString(),
  };
  mockNotifications.unshift(item);
  if (mockNotifications.length > 100) mockNotifications.length = 100;
  emitRealtimeNotification(item);
  return item;
}

registerNotificationBroadcaster(pushInAppNotification);

export async function listPublicSalons() {
  const db = await getDb();
  if (!db) {
    return mockSalons
      .filter(item => item.status === "approved")
      .map(salon => ({
        id: salon.id,
        name: salon.name,
        code: salon.publicCode,
        description: salon.description ?? "",
        city: salon.city,
        address: salon.address ?? "",
        phone: salon.phone ?? "",
        plan: salon.plan,
        stylists: salon.stylists,
        services: mockServices
          .filter(service => service.salonId === salon.id && service.active)
          .map(service => ({
            id: service.id,
            name: service.name,
            description: service.description ?? "",
            category: service.category,
            duration: service.durationMinutes,
            price: service.priceXof,
          })),
      }));
  }

  const approvedSalons = await db.select().from(salons).where(eq(salons.status, "approved"));
  const allServices = await db.select().from(services).where(eq(services.active, true));
  return approvedSalons.map(salon => ({
    id: salon.id,
    name: salon.name,
    code: salon.publicCode,
    description: salon.description ?? "",
    city: salon.city,
    address: salon.address ?? "",
    phone: salon.phone ?? "",
    plan: salon.plan,
    stylists: [] as string[],
    services: allServices
      .filter(service => service.salonId === salon.id)
      .map(service => ({
        id: service.id,
        name: service.name,
        description: service.description ?? "",
        category: service.category,
        duration: service.durationMinutes,
        price: service.priceXof,
      })),
  }));
}

export async function getPublicSalon(publicCode: string) {
  const normalizedCode = publicCode.trim().toUpperCase();
  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(item => item.publicCode === normalizedCode && item.status === "approved");
    if (!salon) return null;
    const salonServices = mockServices.filter(item => item.salonId === salon.id && item.active);
    return { salon, services: salonServices };
  }
  const salonRows = await db.select().from(salons).where(and(eq(salons.publicCode, normalizedCode), eq(salons.status, "approved"))).limit(1);
  const salon = salonRows[0];
  if (!salon) return null;
  const serviceRows = await db.select().from(services).where(and(eq(services.salonId, salon.id), eq(services.active, true)));
  return { salon, services: serviceRows };
}

export async function getReservedStarts(salonId: number, from: Date, to: Date) {
  const db = await getDb();
  if (!db) {
    return mockBookings
      .filter(
        item =>
          item.salonId === salonId &&
          item.status === "confirmed" &&
          item.startsAt.getTime() > from.getTime() &&
          item.startsAt.getTime() < to.getTime(),
      )
      .map(item => item.startsAt.toISOString());
  }
  const rows = await db.select({ startsAt: bookings.startsAt }).from(bookings).where(and(
    eq(bookings.salonId, salonId),
    eq(bookings.status, "confirmed"),
    gt(bookings.startsAt, from),
    lt(bookings.startsAt, to),
  ));
  return rows.map(row => row.startsAt.toISOString());
}

export async function getReservedIntervals(salonId: number, from: Date, to: Date, stylist?: string) {
  const db = await getDb();
  if (!db) {
    return mockBookings
      .filter(
        item =>
          item.salonId === salonId &&
          item.status === "confirmed" &&
          item.startsAt.getTime() < to.getTime() &&
          item.endsAt.getTime() > from.getTime() &&
          (!stylist || stylist === "any" || item.stylist === stylist),
      )
      .map(item => ({
        startsAt: item.startsAt.toISOString(),
        endsAt: item.endsAt.toISOString(),
        stylist: item.stylist,
      }));
  }
  const rows = await db
    .select({ startsAt: bookings.startsAt, endsAt: bookings.endsAt })
    .from(bookings)
    .where(and(
      eq(bookings.salonId, salonId),
      eq(bookings.status, "confirmed"),
      lt(bookings.startsAt, to),
      gt(bookings.endsAt, from),
    ));
  return rows.map(row => ({
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    stylist: undefined as string | undefined,
  }));
}

export async function createPublicBooking(input: {
  publicCode: string;
  serviceId: number;
  startsAt: Date;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
  stylist?: string;
  durationMinutes?: number;
  whatsappOptIn?: boolean;
  reminderMinutesBefore?: number;
}) {
  const normalizedPhone = normalizePhone(input.clientPhone);
  if (normalizedPhone.length < 8) throw new Error("PHONE_INVALID");
  if (input.clientName.trim().length < 2) throw new Error("NAME_INVALID");
  if (input.startsAt.getTime() < Date.now() - 60_000) throw new Error("DATE_IN_PAST");

  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(item => item.publicCode === input.publicCode.trim().toUpperCase() && item.status === "approved");
    if (!salon) throw new Error("SALON_NOT_FOUND");
    const service = mockServices.find(item => item.id === input.serviceId && item.salonId === salon.id && item.active);
    if (!service) throw new Error("SERVICE_NOT_FOUND");

    const effectiveDuration = input.durationMinutes && input.durationMinutes >= 15 && input.durationMinutes <= 600
      ? input.durationMinutes
      : service.durationMinutes;
    const assignedStylist = input.stylist && input.stylist !== "any" ? input.stylist : (salon.stylists[0] ?? "Équipe du salon");

    const endsAt = new Date(input.startsAt.getTime() + effectiveDuration * 60_000);
    const collision = mockBookings.some(
      item =>
        item.salonId === salon.id &&
        item.status === "confirmed" &&
        item.stylist === assignedStylist &&
        isSlotOverlapping(input.startsAt, endsAt, item.startsAt, item.endsAt),
    );
    if (collision) throw new Error("SLOT_UNAVAILABLE");

    let client = mockClients.find(item => item.salonId === salon.id && item.phoneNormalized === normalizedPhone);
    if (client) {
      client.name = input.clientName.trim();
      client.phone = input.clientPhone.trim();
      client.email = input.clientEmail?.trim() || null;
    } else {
      client = {
        id: nextMockClientId++,
        salonId: salon.id,
        name: input.clientName.trim(),
        phone: input.clientPhone.trim(),
        email: input.clientEmail?.trim() || null,
        phoneNormalized: normalizedPhone,
      };
      mockClients.push(client);
    }

    const rawToken = makeToken();
    const reference = makeReference();
    const bookingId = nextMockBookingId++;
    mockBookings.push({
      id: bookingId,
      reference,
      ticketTokenHash: hashToken(rawToken),
      salonId: salon.id,
      clientId: client.id,
      serviceId: service.id,
      stylist: assignedStylist,
      startsAt: input.startsAt,
      endsAt,
      priceXof: service.priceXof,
      status: "confirmed",
    });

    const date = input.startsAt.toISOString().slice(0, 10);
    const time = input.startsAt.toISOString().slice(11, 16);
    pushInAppNotification({
      title: "Nouvelle réservation",
      body: `${input.clientName.trim()} · ${service.name} (${assignedStylist}) le ${date} à ${time}`,
      audience: "salon",
      salonCode: salon.publicCode,
      kind: "booking_reminder",
      targetUrl: "/gestion",
    });

    scheduleBookingReminder({
      reference,
      salonCode: salon.publicCode,
      salonName: salon.name,
      serviceName: service.name,
      clientName: input.clientName.trim(),
      clientPhone: input.clientPhone.trim(),
      startsAt: input.startsAt,
      minutesBefore: input.reminderMinutesBefore,
      whatsappOptIn: input.whatsappOptIn,
    });

    return {
      bookingId,
      reference,
      rawToken,
      salon,
      service: { ...service, durationMinutes: effectiveDuration },
      stylist: assignedStylist,
      clientName: input.clientName.trim(),
      clientPhone: input.clientPhone.trim(),
      startsAt: input.startsAt,
      endsAt,
      priceXof: service.priceXof,
      normalizedPhone,
    };
  }

  const result = await db.transaction(async tx => {
    const salonRows = await tx.select().from(salons).where(and(eq(salons.publicCode, input.publicCode.trim().toUpperCase()), eq(salons.status, "approved"))).limit(1);
    const salon = salonRows[0];
    if (!salon) throw new Error("SALON_NOT_FOUND");
    const serviceRows = await tx.select().from(services).where(and(eq(services.id, input.serviceId), eq(services.salonId, salon.id), eq(services.active, true))).limit(1);
    const service = serviceRows[0];
    if (!service) throw new Error("SERVICE_NOT_FOUND");

    const effectiveDuration = input.durationMinutes && input.durationMinutes >= 15 && input.durationMinutes <= 600
      ? input.durationMinutes
      : service.durationMinutes;
    const endsAt = new Date(input.startsAt.getTime() + effectiveDuration * 60_000);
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
    return { bookingId, reference, rawToken, salon, service: { ...service, durationMinutes: effectiveDuration }, stylist: input.stylist || "Équipe du salon", clientName: input.clientName.trim(), clientPhone: input.clientPhone.trim(), startsAt: input.startsAt, endsAt, priceXof: service.priceXof, normalizedPhone };
  });

  scheduleBookingReminder({
    reference: result.reference,
    salonCode: result.salon.publicCode,
    salonName: result.salon.name,
    serviceName: result.service.name,
    clientName: result.clientName,
    clientPhone: result.clientPhone,
    startsAt: result.startsAt,
    minutesBefore: input.reminderMinutesBefore,
    whatsappOptIn: input.whatsappOptIn,
  });

  return result;
}

export async function getPublicBooking(reference: string, rawToken: string) {
  const tokenHash = hashToken(rawToken);
  const db = await getDb();
  if (!db) {
    const booking = mockBookings.find(item => item.reference === reference && timingSafeHashEquals(item.ticketTokenHash, tokenHash));
    if (!booking) return null;
    const salon = mockSalons.find(item => item.id === booking.salonId);
    const service = mockServices.find(item => item.id === booking.serviceId);
    const client = mockClients.find(item => item.id === booking.clientId);
    if (!salon || !service || !client) return null;
    return { booking, salon, service, client };
  }
  const rows = await db.select({ booking: bookings, salon: salons, service: services, client: clients }).from(bookings)
    .innerJoin(salons, eq(bookings.salonId, salons.id))
    .innerJoin(services, eq(bookings.serviceId, services.id))
    .innerJoin(clients, eq(bookings.clientId, clients.id))
    .where(and(eq(bookings.reference, reference), eq(bookings.ticketTokenHash, tokenHash))).limit(1);
  return rows[0] ?? null;
}
