import crypto from "node:crypto";
import { and, asc, desc, eq, gt, lt, ne } from "drizzle-orm";
import {
  bookings,
  clients,
  salonMembers,
  salonPortfolioPhotos,
  salons,
  salonStaff,
  services,
  users,
} from "../drizzle/schema";
import { getDb, safeDbErrorCode } from "./db";
import {
  createBroadcastNotification,
  listBroadcastNotifications,
  scheduleBookingReminder,
  type BroadcastNotification,
} from "./notificationsHub";
import {
  ensureInMemoryDefaultStaff,
  getInMemorySalonStaff,
  getSalonPortfolioPhotoForBooking,
  loadWorkspaceMapForSalons,
  parseJsonDays,
  toPublicStaff,
  loadServicePhotosMap,
} from "./salonWorkspace";
import {
  computePlanExpiresAt,
  computeSubscriptionState,
  TRIAL_DURATION_DAYS as SHARED_TRIAL_DURATION_DAYS,
} from "../shared/subscription";

export function isOverlapExclusionError(error: unknown): boolean {
  return safeDbErrorCode(error) === "23P01";
}

function getDakarWeekday(date: Date): number {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Dakar",
    weekday: "short",
  }).format(date);
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[formatted] ?? date.getUTCDay();
}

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
  ownerUserId?: number;
  name: string;
  publicCode: string;
  description: string | null;
  city: string;
  address: string | null;
  phone: string | null;
  status: "approved" | "pending" | "rejected" | "suspended";
  plan: "free" | "monthly" | "annual";
  requestedPlan?: "free" | "monthly" | "annual";
  subscriptionExpiresAt?: Date | null;
  stylists: string[];
  createdAt?: Date;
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
  staffId: string;
  clientId: number;
  serviceId: number;
  serviceLabel?: string;
  stylist: string;
  startsAt: Date;
  endsAt: Date;
  priceXof: number;
  status: "confirmed" | "checked_in" | "cancelled";
};

export type InAppNotification = BroadcastNotification;

const mockSalons: MockSalon[] = [];
const mockServices: MockService[] = [];
const mockClients: MockClient[] = [];
const mockBookings: MockBooking[] = [];

let nextMockSalonId = 1;
let nextMockServiceId = 1;
let nextMockClientId = 1;
let nextMockBookingId = 1;

function makeSalonCode(): string {
  return `NL-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export function filterNotificationsForViewer(
  list: BroadcastNotification[],
  viewer: { role?: string; accountType?: string; ownedSalonCodes?: string[] } | null | undefined,
): BroadcastNotification[] {
  if (viewer?.role === "admin") return list;
  const isAdminUrl = (url?: string) => Boolean(url && url.startsWith("/#admin"));
  if (!viewer) {
    return list.filter(
      item =>
        item.kind === "announcement" &&
        (item.audience === "all" || item.audience === "clients") &&
        !isAdminUrl(item.targetUrl),
    );
  }
  const ownedSet = viewer.ownedSalonCodes
    ? new Set(viewer.ownedSalonCodes.map(c => c.toUpperCase()))
    : null;
  const matchesSalon = (salonCode?: string) => {
    if (!salonCode) return true;
    if (!ownedSet) return true;
    return ownedSet.has(salonCode.toUpperCase());
  };
  return list.filter(item => {
    if (isAdminUrl(item.targetUrl)) return false;
    if (item.kind === "announcement") {
      if (viewer.accountType === "salon") {
        return (
          item.audience === "all" ||
          item.audience === "salons" ||
          (item.audience === "salon" && matchesSalon(item.salonCode))
        );
      }
      return item.audience === "all" || item.audience === "clients";
    }
    if (item.kind === "booking_reminder" && viewer.accountType === "salon") {
      return item.audience === "salon" && matchesSalon(item.salonCode);
    }
    return false;
  });
}

export function listMockNotifications() {
  return listBroadcastNotifications();
}

export function pushInAppNotification(
  input: Omit<InAppNotification, "id" | "createdAt">,
  options?: { targetClientPhone?: string; awaitWebPush?: boolean },
) {
  return createBroadcastNotification(input, options);
}

export const TRIAL_DURATION_DAYS = SHARED_TRIAL_DURATION_DAYS;

export function computeTrialInfo(
  createdAt: Date | string,
  plan: "free" | "monthly" | "annual",
  subscriptionExpiresAt?: Date | string | null,
) {
  const state = computeSubscriptionState({
    plan,
    createdAt,
    subscriptionExpiresAt,
  });
  return {
    trialEndsAt: state.trialEndsAt,
    trialActive: state.trialActive,
    trialDaysRemaining: state.trialDaysRemaining,
    subscriptionExpiresAt: state.subscriptionExpiresAt,
    subscriptionActive: state.subscriptionActive,
    subscriptionExpired: state.subscriptionExpired,
    daysRemaining: state.daysRemaining,
    canAcceptBookings: state.canAcceptBookings,
    canAdminChangePlan: state.canAdminChangePlan,
  };
}

/**
 * Helper réservé aux tests unitaires en mode mémoire pour simuler l’expiration d’un pack.
 */
export function _setMockSalonSubscriptionForTest(
  id: number,
  patch: { createdAt?: Date; subscriptionExpiresAt?: Date | null },
) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("FORBIDDEN_IN_PRODUCTION");
  }
  const salon = mockSalons.find(item => item.id === id);
  if (!salon) throw new Error("SALON_NOT_FOUND");
  if (patch.createdAt !== undefined) salon.createdAt = patch.createdAt;
  if (patch.subscriptionExpiresAt !== undefined) {
    salon.subscriptionExpiresAt = patch.subscriptionExpiresAt;
  }
}

export async function listAllSalonsForAdmin() {
  const db = await getDb();
  if (!db) {
    return [...mockSalons].reverse().map(salon => {
      const createdAt = salon.createdAt ?? new Date();
      return {
        id: salon.id,
        ownerUserId: salon.ownerUserId ?? 0,
        name: salon.name,
        code: salon.publicCode,
        description: salon.description ?? "",
        city: salon.city,
        address: salon.address ?? "",
        phone: salon.phone ?? "",
        status: salon.status,
        plan: salon.plan,
        requestedPlan: salon.requestedPlan ?? salon.plan,
        submittedAt: createdAt.toISOString().slice(0, 10),
        ...computeTrialInfo(createdAt, salon.plan, salon.subscriptionExpiresAt),
        services: mockServices
          .filter(service => service.salonId === salon.id)
          .map(service => ({
            id: service.id,
            name: service.name,
            description: service.description ?? "",
            category: service.category,
            duration: service.durationMinutes,
            price: service.priceXof,
            active: service.active,
          })),
      };
    });
  }

  const allSalons = await db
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
    .orderBy(desc(salons.createdAt));
  const allServices = await db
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
    .from(services);
  return allSalons.map(salon => ({
    id: salon.id,
    ownerUserId: salon.ownerUserId,
    name: salon.name,
    code: salon.publicCode,
    description: salon.description ?? "",
    city: salon.city,
    address: salon.address ?? "",
    phone: salon.phone ?? "",
    status: salon.status,
    plan: salon.plan,
    requestedPlan: salon.requestedPlan,
    submittedAt: salon.createdAt.toISOString().slice(0, 10),
    ...computeTrialInfo(salon.createdAt, salon.plan, salon.subscriptionExpiresAt),
    services: allServices
      .filter(service => service.salonId === salon.id)
      .map(service => ({
        id: service.id,
        name: service.name,
        description: service.description ?? "",
        category: service.category,
        duration: service.durationMinutes,
        price: service.priceXof,
        active: service.active,
      })),
  }));
}

export const PLAN_PRICE_XOF: Record<"free" | "monthly" | "annual", number> = {
  free: 0,
  monthly: 4900,
  annual: 39900,
};

const PLAN_LABEL_FR: Record<"free" | "monthly" | "annual", string> = {
  free: "1 mois gratuit d’essai",
  monthly: "Mensuel (4 900 FCFA/mois)",
  annual: "Annuel (39 900 FCFA/an)",
};

export type AdminBookingRow = {
  id: number;
  reference: string;
  salonId: number;
  salonCode: string;
  salonName: string;
  serviceName: string;
  durationMinutes: number;
  priceXof: number;
  staffId: string;
  stylist: string;
  startsAt: string;
  endsAt: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  status: "confirmed" | "checked_in" | "cancelled";
  checkedInAt: string | null;
  createdAt: string;
};

export type AdminSubscriptionPaymentRow = {
  id: string;
  salonId: number;
  salonCode: string;
  salonName: string;
  salonCity: string;
  salonPhone: string;
  plan: "monthly" | "annual";
  amountXof: number;
  salonStatus: "pending" | "approved" | "rejected" | "suspended";
  status: "validated" | "pending" | "failed";
  paidAt: string;
  submittedAt: string;
};

export async function listAllBookingsForAdmin(): Promise<AdminBookingRow[]> {
  const db = await getDb();
  if (!db) {
    return [...mockBookings]
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
      .slice(0, 500)
      .map(booking => {
        const salon = mockSalons.find(item => item.id === booking.salonId);
        const service = mockServices.find(item => item.id === booking.serviceId);
        const client = mockClients.find(item => item.id === booking.clientId);
        const isoStart = booking.startsAt.toISOString();
        return {
          id: booking.id,
          reference: booking.reference,
          salonId: booking.salonId,
          salonCode: salon?.publicCode ?? "—",
          salonName: salon?.name ?? "Salon supprimé",
          serviceName: service?.name ?? "Prestation",
          durationMinutes: Math.max(
            15,
            Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000),
          ),
          priceXof: booking.priceXof,
          staffId: booking.staffId,
          stylist: booking.stylist || "Équipe principale",
          startsAt: isoStart,
          endsAt: booking.endsAt.toISOString(),
          date: isoStart.slice(0, 10),
          time: isoStart.slice(11, 16),
          clientName: client?.name ?? "Cliente",
          clientPhone: client?.phone ?? "",
          status: booking.status,
          checkedInAt: null,
          createdAt: isoStart,
        };
      });
  }

  const rows = await db
    .select({
      booking: bookings,
      salon: {
        id: salons.id,
        publicCode: salons.publicCode,
        name: salons.name,
      },
      service: {
        name: services.name,
      },
      staff: {
        id: salonStaff.id,
        name: salonStaff.name,
      },
      client: clients,
    })
    .from(bookings)
    .innerJoin(salons, eq(bookings.salonId, salons.id))
    .innerJoin(services, eq(bookings.serviceId, services.id))
    .innerJoin(clients, eq(bookings.clientId, clients.id))
    .leftJoin(salonStaff, eq(bookings.staffId, salonStaff.id))
    .orderBy(desc(bookings.startsAt))
    .limit(500);

  return rows.map(({ booking, salon, service, staff, client }) => {
    const isoStart = booking.startsAt.toISOString();
    return {
      id: booking.id,
      reference: booking.reference,
      salonId: salon.id,
      salonCode: salon.publicCode,
      salonName: salon.name,
      serviceName: service.name,
      durationMinutes: Math.max(
        15,
        Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000),
      ),
      priceXof: booking.priceXof,
      staffId: booking.staffId,
      stylist: staff?.name || "Équipe principale",
      startsAt: isoStart,
      endsAt: booking.endsAt.toISOString(),
      date: isoStart.slice(0, 10),
      time: isoStart.slice(11, 16),
      clientName: client.name,
      clientPhone: client.phone,
      status: booking.status,
      checkedInAt: booking.checkedInAt ? booking.checkedInAt.toISOString() : null,
      createdAt: booking.createdAt.toISOString(),
    };
  });
}

export async function listSubscriptionPaymentsForAdmin(): Promise<AdminSubscriptionPaymentRow[]> {
  const db = await getDb();
  if (!db) {
    return [...mockSalons]
      .filter((salon): salon is MockSalon & { plan: "monthly" | "annual" } => salon.plan !== "free")
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0))
      .map(salon => {
        const created = (salon.createdAt ?? new Date()).toISOString();
        return {
          id: `sub-${salon.id}`,
          salonId: salon.id,
          salonCode: salon.publicCode,
          salonName: salon.name,
          salonCity: salon.city,
          salonPhone: salon.phone ?? "",
          plan: salon.plan,
          amountXof: PLAN_PRICE_XOF[salon.plan],
          salonStatus: salon.status,
          status:
            salon.status === "approved"
              ? "validated"
              : salon.status === "pending"
                ? "pending"
                : "failed",
          paidAt: created,
          submittedAt: created,
        };
      });
  }

  const allSalons = await db
    .select({
      id: salons.id,
      publicCode: salons.publicCode,
      name: salons.name,
      city: salons.city,
      phone: salons.phone,
      plan: salons.plan,
      status: salons.status,
      createdAt: salons.createdAt,
      updatedAt: salons.updatedAt,
    })
    .from(salons)
    .orderBy(desc(salons.updatedAt));
  return allSalons
    .filter(salon => salon.plan === "monthly" || salon.plan === "annual")
    .map(salon => {
      const plan = salon.plan as "monthly" | "annual";
      return {
        id: `sub-${salon.id}`,
        salonId: salon.id,
        salonCode: salon.publicCode,
        salonName: salon.name,
        salonCity: salon.city,
        salonPhone: salon.phone ?? "",
        plan,
        amountXof: PLAN_PRICE_XOF[plan],
        salonStatus: salon.status,
        status:
          salon.status === "approved"
            ? "validated"
            : salon.status === "pending"
              ? "pending"
              : "failed",
        paidAt: (salon.status === "approved" ? salon.updatedAt : salon.createdAt).toISOString(),
        submittedAt: salon.createdAt.toISOString(),
      };
    });
}

export async function updateBookingStatusByAdmin(
  reference: string,
  status: "confirmed" | "checked_in" | "cancelled",
) {
  const cleanRef = reference.trim().toUpperCase();
  const db = await getDb();
  if (!db) {
    const booking = mockBookings.find(item => item.reference.toUpperCase() === cleanRef);
    if (!booking) throw new Error("BOOKING_NOT_FOUND");
    booking.status = status;
    return { success: true as const, reference: booking.reference, status };
  }

  const updated = await db
    .update(bookings)
    .set({
      status,
      checkedInAt: status === "checked_in" ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(bookings.reference, cleanRef))
    .returning({ reference: bookings.reference, status: bookings.status });

  if (!updated[0]) throw new Error("BOOKING_NOT_FOUND");
  return { success: true as const, reference: updated[0].reference, status: updated[0].status };
}


export async function registerSalonInDb(input: {
  ownerUserId: number;
  ownerOpenId?: string;
  ownerName?: string | null;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  ownerLoginMethod?: string | null;
  name: string;
  city: string;
  address: string;
  phone: string;
  plan: "free" | "monthly" | "annual";
  description?: string;
}) {
  const cleanName = input.name.trim().slice(0, 160);
  const cleanCity = input.city.trim().slice(0, 100);
  const cleanAddress = input.address.trim().slice(0, 255);
  const cleanPhone = input.phone.trim().slice(0, 32);
  const cleanDescription = (
    input.description?.trim() ||
    "Votre prochain rendez-vous, dans un espace pensé pour vous."
  ).slice(0, 1000);

  if (cleanName.length < 2) throw new Error("NAME_INVALID");
  if (cleanCity.length < 2) throw new Error("CITY_INVALID");

  const requestedPlan = input.plan;
  const db = await getDb();
  if (!db) {
    let publicCode = makeSalonCode();
    while (mockSalons.some(item => item.publicCode === publicCode)) {
      publicCode = makeSalonCode();
    }
    const createdAt = new Date();
    // Auto-approve membership so QR code works immediately on every phone.
    // Every new salon starts on the 1-month free trial ("free"); paid packs are activated by admin.
    const salon: MockSalon = {
      id: nextMockSalonId++,
      ownerUserId: input.ownerUserId,
      name: cleanName,
      publicCode,
      description: cleanDescription,
      city: cleanCity,
      address: cleanAddress,
      phone: cleanPhone,
      status: "approved",
      plan: "free",
      requestedPlan,
      subscriptionExpiresAt: null,
      stylists: [],
      createdAt,
    };
    mockSalons.push(salon);
    await ensureInMemoryDefaultStaff(salon.id, input.ownerName?.trim() || "Équipe principale");

    const defaultService: MockService = {
      id: nextMockServiceId++,
      salonId: salon.id,
      name: "Coupe & coiffage",
      description: "Prestation personnalisée.",
      category: "coiffure",
      durationMinutes: 45,
      priceXof: 10000,
      active: true,
    };
    mockServices.push(defaultService);

    await pushInAppNotification({
      title:
        requestedPlan !== "free"
          ? `Nouveau salon · Demande forfait ${requestedPlan === "annual" ? "Annuel" : "Mensuel"}`
          : "Nouveau salon inscrit (essai 1 mois gratuit)",
      body:
        requestedPlan !== "free"
          ? `${cleanName} (${cleanCity} · ${publicCode}) est actif en essai 1 mois gratuit et demande l’activation du pack ${PLAN_LABEL_FR[requestedPlan]}.`
          : `${cleanName} (${cleanCity} · ${publicCode}) est actif immédiatement avec 1 mois gratuit d’essai.`,
      audience: "salons",
      salonCode: publicCode,
      kind: "system",
      targetUrl: "/#admin",
    }).catch(() => undefined);

    return {
      id: salon.id,
      ownerUserId: input.ownerUserId,
      name: salon.name,
      code: salon.publicCode,
      city: salon.city,
      address: salon.address ?? "",
      phone: salon.phone ?? "",
      description: salon.description ?? "",
      status: salon.status,
      plan: salon.plan,
      requestedPlan,
      ...computeTrialInfo(createdAt, salon.plan),
      submittedAt: createdAt.toISOString().slice(0, 10),
      services: [
        {
          id: defaultService.id,
          name: defaultService.name,
          description: defaultService.description ?? "",
          category: defaultService.category,
          duration: defaultService.durationMinutes,
          price: defaultService.priceXof,
          active: defaultService.active,
        },
      ],
    };
  }

  // Ensure the owner user row really exists in PostgreSQL (prevents 23503 FK errors
  // for Supabase Auth sessions or accounts whose earlier DB sync had failed).
  let resolvedOwnerId: number | null = null;
  const cleanOpenId = input.ownerOpenId?.trim().slice(0, 64);
  if (cleanOpenId) {
    const existingByOpenId = await db
      .select({ id: users.id, accountType: users.accountType })
      .from(users)
      .where(eq(users.openId, cleanOpenId))
      .limit(1);
    if (existingByOpenId[0]) {
      resolvedOwnerId = existingByOpenId[0].id;
      if (existingByOpenId[0].accountType !== "salon") {
        await db
          .update(users)
          .set({ accountType: "salon", updatedAt: new Date() })
          .where(eq(users.id, resolvedOwnerId))
          .catch(() => undefined);
      }
    } else {
      const candidatePhone = (input.ownerPhone || cleanPhone || "").trim().slice(0, 32) || null;
      const baseValues = {
        openId: cleanOpenId,
        name: (input.ownerName?.trim() || cleanName).slice(0, 120),
        email: input.ownerEmail?.trim().slice(0, 320) || null,
        accountType: "salon" as const,
        accountStatus: "active" as const,
        loginMethod: (input.ownerLoginMethod?.trim() || "phone").slice(0, 64),
        role: "user" as const,
        lastSignedIn: new Date(),
      };
      try {
        await db
          .insert(users)
          .values({ ...baseValues, phone: candidatePhone })
          .onConflictDoNothing({ target: users.openId });
      } catch {
        // Retry without phone if another user already holds that unique phone index
        await db
          .insert(users)
          .values({ ...baseValues, phone: null })
          .onConflictDoNothing({ target: users.openId });
      }
      const createdByOpenId = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.openId, cleanOpenId))
        .limit(1);
      resolvedOwnerId = createdByOpenId[0]?.id ?? null;
    }
  } else if (Number.isInteger(input.ownerUserId) && input.ownerUserId > 0) {
    const existingById = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, input.ownerUserId))
      .limit(1);
    resolvedOwnerId = existingById[0]?.id ?? null;
  }

  if (!resolvedOwnerId) {
    throw new Error("OWNER_NOT_FOUND");
  }

  let publicCode = makeSalonCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await db
      .select({ id: salons.id })
      .from(salons)
      .where(eq(salons.publicCode, publicCode))
      .limit(1);
    if (!existing.length) break;
    publicCode = makeSalonCode();
  }

  const created = await db.transaction(async tx => {
    const insertedSalons = await tx
      .insert(salons)
      .values({
        ownerUserId: resolvedOwnerId,
        name: cleanName,
        publicCode,
        description: cleanDescription,
        city: cleanCity,
        address: cleanAddress || null,
        phone: cleanPhone || null,
        // Membership is auto-approved so QR code works immediately across all devices.
        // Only paid plan activation (monthly/annual) requires admin validation.
        status: "approved",
        plan: "free",
        requestedPlan,
        subscriptionExpiresAt: null,
      })
      .returning({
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
      });
    const salon = insertedSalons[0]!;

    await tx
      .insert(salonMembers)
      .values({
        salonId: salon.id,
        userId: resolvedOwnerId,
        role: "principal",
        active: true,
      })
      .onConflictDoNothing();

    await tx
      .insert(salonStaff)
      .values({
        id: `principal-${salon.id}`,
        salonId: salon.id,
        name: (input.ownerName?.trim() || "Équipe principale").slice(0, 120),
        role: "Planning",
      })
      .onConflictDoNothing();

    const insertedServices = await tx
      .insert(services)
      .values({
        salonId: salon.id,
        name: "Coupe & coiffage",
        description: "Prestation personnalisée.",
        category: "coiffure",
        durationMinutes: 45,
        priceXof: 10000,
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
    return { salon, service: insertedServices[0]! };
  });

  await pushInAppNotification({
    title:
      requestedPlan !== "free"
        ? `Nouveau salon · Demande forfait ${requestedPlan === "annual" ? "Annuel" : "Mensuel"}`
        : "Nouveau salon inscrit (essai 1 mois gratuit)",
    body:
      requestedPlan !== "free"
        ? `${cleanName} (${cleanCity} · ${publicCode}) est actif en essai 1 mois gratuit et demande l’activation du pack ${PLAN_LABEL_FR[requestedPlan]}.`
        : `${cleanName} (${cleanCity} · ${publicCode}) est actif immédiatement avec 1 mois gratuit d’essai.`,
    audience: "salons",
    salonCode: publicCode,
    kind: "system",
    targetUrl: "/#admin",
  }).catch(() => undefined);

  return {
    id: created.salon.id,
    ownerUserId: created.salon.ownerUserId,
    name: created.salon.name,
    code: created.salon.publicCode,
    city: created.salon.city,
    address: created.salon.address ?? "",
    phone: created.salon.phone ?? "",
    description: created.salon.description ?? "",
    status: created.salon.status,
    plan: created.salon.plan,
    requestedPlan: created.salon.requestedPlan,
    ...computeTrialInfo(created.salon.createdAt, created.salon.plan, created.salon.subscriptionExpiresAt),
    submittedAt: created.salon.createdAt.toISOString().slice(0, 10),
    services: [
      {
        id: created.service.id,
        name: created.service.name,
        description: created.service.description ?? "",
        category: created.service.category,
        duration: created.service.durationMinutes,
        price: created.service.priceXof,
        active: created.service.active,
      },
    ],
  };
}

export async function decideSalonInDb(
  id: number,
  status: "approved" | "rejected" | "suspended",
) {
  const mappedAccountStatus =
    status === "approved" ? "active" : "rejected";

  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(item => item.id === id);
    if (!salon) throw new Error("SALON_NOT_FOUND");
    salon.status = status;
    await pushInAppNotification({
      title:
        status === "approved"
          ? "Salon validé !"
          : status === "rejected"
            ? "Demande refusée"
            : "Salon suspendu",
      body:
        status === "approved"
          ? `${salon.name} (${salon.publicCode}) est maintenant visible et ouvert aux réservations.`
          : `Le statut de ${salon.name} (${salon.publicCode}) est passé à « ${status === "rejected" ? "refusé" : "suspendu"} ».`,
      audience: "salon",
      salonCode: salon.publicCode,
      kind: "system",
      targetUrl: "/gestion",
    });
    return { success: true as const, id: salon.id, code: salon.publicCode, status };
  }

  const updated = await db
    .update(salons)
    .set({ status, updatedAt: new Date() })
    .where(eq(salons.id, id))
    .returning({
      id: salons.id,
      name: salons.name,
      publicCode: salons.publicCode,
      ownerUserId: salons.ownerUserId,
      status: salons.status,
    });
  const salon = updated[0];
  if (!salon) throw new Error("SALON_NOT_FOUND");

  // Keep owner accountStatus coherent with manual payment validation
  await db
    .update(users)
    .set({ accountStatus: mappedAccountStatus, updatedAt: new Date() })
    .where(eq(users.id, salon.ownerUserId));

  await pushInAppNotification({
    title:
      status === "approved"
        ? "Salon validé !"
        : status === "rejected"
          ? "Demande refusée"
          : "Salon suspendu",
    body:
      status === "approved"
        ? `${salon.name} (${salon.publicCode}) est maintenant visible et ouvert aux réservations.`
        : `Le statut de ${salon.name} (${salon.publicCode}) est passé à « ${status === "rejected" ? "refusé" : "suspendu"} ».`,
    audience: "salon",
    salonCode: salon.publicCode,
    kind: "system",
    targetUrl: "/gestion",
  });

  return { success: true as const, id: salon.id, code: salon.publicCode, status };
}

export async function recordSalonRequestedPlan(
  id: number,
  plan: "monthly" | "annual",
) {
  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(item => item.id === id);
    if (!salon) throw new Error("SALON_NOT_FOUND");
    salon.requestedPlan = plan;
    return { ok: true as const, requestedPlan: plan };
  }
  await db
    .update(salons)
    .set({ requestedPlan: plan, updatedAt: new Date() })
    .where(eq(salons.id, id));
  return { ok: true as const, requestedPlan: plan };
}

export async function updateSalonPlanInDb(
  id: number,
  plan: "free" | "monthly" | "annual",
) {
  const now = new Date();
  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(item => item.id === id);
    if (!salon) throw new Error("SALON_NOT_FOUND");
    const currentState = computeSubscriptionState({
      plan: salon.plan,
      createdAt: salon.createdAt ?? now,
      subscriptionExpiresAt: salon.subscriptionExpiresAt,
      now,
    });
    if (!currentState.canAdminChangePlan) {
      throw new Error("PLAN_CHANGE_LOCKED");
    }
    salon.plan = plan;
    salon.requestedPlan = plan;
    salon.subscriptionExpiresAt = computePlanExpiresAt(plan, now);
    if (plan === "free") {
      // Si l’admin accorde un nouvel essai gratuit après expiration, on repart sur 30 jours.
      salon.createdAt = now;
    }
    if (salon.status === "pending") {
      salon.status = "approved";
    }
    const trial = computeTrialInfo(
      salon.createdAt ?? now,
      salon.plan,
      salon.subscriptionExpiresAt,
    );
    await pushInAppNotification({
      title:
        plan === "free"
          ? "Essai 1 mois gratuit activé"
          : `Forfait ${plan === "annual" ? "Annuel" : "Mensuel"} activé !`,
      body:
        plan === "free"
          ? `Le salon ${salon.name} (${salon.publicCode}) est repassé sur la formule 1 mois gratuit d’essai.`
          : `Votre paiement est validé : le forfait ${PLAN_LABEL_FR[plan]} est désormais actif pour ${salon.name} (${salon.publicCode}).`,
      audience: "salon",
      salonCode: salon.publicCode,
      kind: "system",
      targetUrl: "/gestion",
    });
    return {
      success: true as const,
      id: salon.id,
      code: salon.publicCode,
      plan: salon.plan,
      requestedPlan: salon.requestedPlan,
      status: salon.status,
      ...trial,
    };
  }

  const existing = await db
    .select({
      status: salons.status,
      plan: salons.plan,
      subscriptionExpiresAt: salons.subscriptionExpiresAt,
      createdAt: salons.createdAt,
    })
    .from(salons)
    .where(eq(salons.id, id))
    .limit(1);
  if (!existing[0]) throw new Error("SALON_NOT_FOUND");

  const currentState = computeSubscriptionState({
    plan: existing[0].plan,
    createdAt: existing[0].createdAt,
    subscriptionExpiresAt: existing[0].subscriptionExpiresAt,
    now,
  });
  if (!currentState.canAdminChangePlan) {
    throw new Error("PLAN_CHANGE_LOCKED");
  }

  const nextStatus = existing[0].status === "pending" ? "approved" : existing[0].status;
  const nextExpiresAt = computePlanExpiresAt(plan, now);
  const updated = await db
    .update(salons)
    .set({
      plan,
      requestedPlan: plan,
      subscriptionExpiresAt: nextExpiresAt,
      status: nextStatus,
      updatedAt: now,
    })
    .where(eq(salons.id, id))
    .returning({
      id: salons.id,
      name: salons.name,
      publicCode: salons.publicCode,
      plan: salons.plan,
      requestedPlan: salons.requestedPlan,
      subscriptionExpiresAt: salons.subscriptionExpiresAt,
      status: salons.status,
      createdAt: salons.createdAt,
    });
  const salon = updated[0];
  if (!salon) throw new Error("SALON_NOT_FOUND");

  await pushInAppNotification({
    title:
      plan === "free"
        ? "Essai 1 mois gratuit activé"
        : `Forfait ${plan === "annual" ? "Annuel" : "Mensuel"} activé !`,
    body:
      plan === "free"
        ? `Le salon ${salon.name} (${salon.publicCode}) est repassé sur la formule 1 mois gratuit d’essai.`
        : `Votre paiement est validé : le forfait ${PLAN_LABEL_FR[plan]} est désormais actif pour ${salon.name} (${salon.publicCode}).`,
    audience: "salon",
    salonCode: salon.publicCode,
    kind: "system",
    targetUrl: "/gestion",
  });

  return {
    success: true as const,
    id: salon.id,
    code: salon.publicCode,
    plan: salon.plan,
    requestedPlan: salon.requestedPlan,
    status: salon.status,
    ...computeTrialInfo(salon.createdAt, salon.plan, salon.subscriptionExpiresAt),
  };
}

export async function listPublicSalons() {
  const db = await getDb();
  if (!db) {
    const approved = mockSalons.filter(item => item.status === "approved");
    const ids = approved.map(s => s.id);
    const [workspaceMap, servicePhotoMap] = await Promise.all([
      loadWorkspaceMapForSalons(ids),
      loadServicePhotosMap(ids),
    ]);
    return approved.map(salon => {
      const ws = workspaceMap.get(salon.id);
      return {
        id: salon.id,
        name: salon.name,
        code: salon.publicCode,
        description: salon.description ?? "",
        city: salon.city,
        address: salon.address ?? "",
        phone: salon.phone ?? "",
        plan: salon.plan,
        ...computeTrialInfo(salon.createdAt ?? new Date(), salon.plan, salon.subscriptionExpiresAt),
        logoUrl: ws?.logoUrl,
        portfolioCategories: ws?.portfolioCategories ?? [],
        portfolioPhotos: ws?.portfolioPhotos ?? [],
        staff: ws ? toPublicStaff(ws.staff) : [],
        blockedRanges: ws?.blockedRanges ?? [],
        stylists: ws && ws.staff.length > 0 ? ws.staff.map(m => m.name) : salon.stylists,
        services: mockServices
          .filter(service => service.salonId === salon.id && service.active)
          .map(service => ({
            id: service.id,
            name: service.name,
            description: service.description ?? "",
            category: service.category,
            duration: service.durationMinutes,
            price: service.priceXof,
            photoUrl: servicePhotoMap.get(service.id),
          })),
      };
    });
  }

  const approvedSalons = await db
    .select({
      id: salons.id,
      name: salons.name,
      publicCode: salons.publicCode,
      description: salons.description,
      city: salons.city,
      address: salons.address,
      phone: salons.phone,
      plan: salons.plan,
      subscriptionExpiresAt: salons.subscriptionExpiresAt,
      createdAt: salons.createdAt,
    })
    .from(salons)
    .where(eq(salons.status, "approved"));
  const allServices = await db
    .select({
      id: services.id,
      salonId: services.salonId,
      name: services.name,
      description: services.description,
      category: services.category,
      durationMinutes: services.durationMinutes,
      priceXof: services.priceXof,
    })
    .from(services)
    .where(eq(services.active, true));

  const ids = approvedSalons.map(s => s.id);
  const [workspaceMap, servicePhotoMap] = await Promise.all([
    loadWorkspaceMapForSalons(ids),
    loadServicePhotosMap(ids),
  ]);

  return approvedSalons.map(salon => {
    const ws = workspaceMap.get(salon.id);
    return {
      id: salon.id,
      name: salon.name,
      code: salon.publicCode,
      description: salon.description ?? "",
      city: salon.city,
      address: salon.address ?? "",
      phone: salon.phone ?? "",
      plan: salon.plan,
      ...computeTrialInfo(salon.createdAt, salon.plan, salon.subscriptionExpiresAt),
      logoUrl: ws?.logoUrl,
      portfolioCategories: ws?.portfolioCategories ?? [],
      portfolioPhotos: ws?.portfolioPhotos ?? [],
      staff: ws ? toPublicStaff(ws.staff) : [],
      blockedRanges: ws?.blockedRanges ?? [],
      stylists: ws ? ws.staff.map(m => m.name) : ([] as string[]),
      services: allServices
        .filter(service => service.salonId === salon.id)
        .map(service => ({
          id: service.id,
          name: service.name,
          description: service.description ?? "",
          category: service.category,
          duration: service.durationMinutes,
          price: service.priceXof,
          photoUrl: servicePhotoMap.get(service.id),
        })),
    };
  });
}

export async function getPublicSalon(publicCode: string) {
  const normalizedCode = publicCode.trim().toUpperCase();
  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(item => item.publicCode === normalizedCode && item.status === "approved");
    if (!salon) return null;
    const salonServices = mockServices.filter(item => item.salonId === salon.id && item.active);
    const [workspaceMap, servicePhotoMap] = await Promise.all([
      loadWorkspaceMapForSalons([salon.id]),
      loadServicePhotosMap([salon.id]),
    ]);
    return {
      salon,
      services: salonServices,
      workspace: workspaceMap.get(salon.id),
      servicePhotoMap,
    };
  }
  const salonRows = await db
    .select({
      id: salons.id,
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
    .where(and(eq(salons.publicCode, normalizedCode), eq(salons.status, "approved")))
    .limit(1);
  const salon = salonRows[0];
  if (!salon) return null;
  const serviceRows = await db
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
    .where(and(eq(services.salonId, salon.id), eq(services.active, true)));
  const [workspaceMap, servicePhotoMap] = await Promise.all([
    loadWorkspaceMapForSalons([salon.id]),
    loadServicePhotosMap([salon.id]),
  ]);
  return {
    salon,
    services: serviceRows,
    workspace: workspaceMap.get(salon.id),
    servicePhotoMap,
  };
}

export async function getPublicSalonStatus(publicCode: string): Promise<{
  state: "approved" | "pending" | "unavailable" | "not_found";
  name?: string;
}> {
  const normalizedCode = publicCode.trim().toUpperCase();
  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(item => item.publicCode === normalizedCode);
    if (!salon) return { state: "not_found" };
    if (salon.status === "approved") return { state: "approved", name: salon.name };
    if (salon.status === "pending") return { state: "pending", name: salon.name };
    return { state: "unavailable" };
  }
  const rows = await db
    .select({ status: salons.status, name: salons.name })
    .from(salons)
    .where(eq(salons.publicCode, normalizedCode))
    .limit(1);
  const salon = rows[0];
  if (!salon) return { state: "not_found" };
  if (salon.status === "approved") return { state: "approved", name: salon.name };
  if (salon.status === "pending") return { state: "pending", name: salon.name };
  return { state: "unavailable" };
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

export async function getReservedIntervals(
  salonId: number,
  from: Date,
  to: Date,
  staffId?: string,
) {
  const cleanStaffId = staffId?.trim();
  const filterByStaff = Boolean(cleanStaffId && cleanStaffId !== "any");

  const db = await getDb();
  if (!db) {
    return mockBookings
      .filter(
        item =>
          item.salonId === salonId &&
          item.status !== "cancelled" &&
          item.startsAt.getTime() < to.getTime() &&
          item.endsAt.getTime() > from.getTime() &&
          (!filterByStaff || item.staffId === cleanStaffId),
      )
      .map(item => ({
        startsAt: item.startsAt.toISOString(),
        endsAt: item.endsAt.toISOString(),
        staffId: item.staffId,
        stylist: item.stylist,
      }));
  }

  const conditions = [
    eq(bookings.salonId, salonId),
    ne(bookings.status, "cancelled"),
    lt(bookings.startsAt, to),
    gt(bookings.endsAt, from),
  ];
  if (filterByStaff && cleanStaffId) {
    conditions.push(eq(bookings.staffId, cleanStaffId));
  }

  const rows = await db
    .select({
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      staffId: bookings.staffId,
      stylist: salonStaff.name,
    })
    .from(bookings)
    .leftJoin(salonStaff, eq(bookings.staffId, salonStaff.id))
    .where(and(...conditions));
  return rows.map(row => ({
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    staffId: row.staffId,
    stylist: row.stylist ?? undefined,
  }));
}

export async function createPublicBooking(input: {
  publicCode: string;
  serviceId: number;
  photoId?: string;
  startsAt: Date;
  clientName: string;
  clientPhone: string;
  clientEmail?: string;
  staffId?: string;
  whatsappOptIn?: boolean;
  reminderMinutesBefore?: number;
}) {
  const normalizedPhone = normalizePhone(input.clientPhone);
  if (normalizedPhone.length < 8) throw new Error("PHONE_INVALID");
  if (input.clientName.trim().length < 2) throw new Error("NAME_INVALID");
  if (input.startsAt.getTime() < Date.now() - 60_000) throw new Error("DATE_IN_PAST");

  const requestedStaffId = input.staffId?.trim();
  const wantsAnyStaff = !requestedStaffId || requestedStaffId === "any";
  const requestedPhotoId = input.photoId?.trim() || undefined;
  const bookingWeekday = getDakarWeekday(input.startsAt);

  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(
      item =>
        item.publicCode === input.publicCode.trim().toUpperCase() &&
        item.status === "approved",
    );
    if (!salon) throw new Error("SALON_NOT_FOUND");
    const subState = computeSubscriptionState({
      plan: salon.plan,
      createdAt: salon.createdAt ?? new Date(),
      subscriptionExpiresAt: salon.subscriptionExpiresAt,
    });
    if (subState.subscriptionExpired) {
      throw new Error("SUBSCRIPTION_EXPIRED");
    }
    const service = mockServices.find(
      item => item.id === input.serviceId && item.salonId === salon.id && item.active,
    );
    if (!service) throw new Error("SERVICE_NOT_FOUND");

    let effectiveDuration = service.durationMinutes;
    let displayServiceName = service.name;
    if (requestedPhotoId) {
      const photo = await getSalonPortfolioPhotoForBooking(salon.id, requestedPhotoId);
      if (!photo) throw new Error("PHOTO_NOT_FOUND");
      const linkedService = photo.linkedServiceId
        ? mockServices.find(
            item =>
              item.id === photo.linkedServiceId &&
              item.salonId === salon.id &&
              item.active,
          )
        : undefined;
      effectiveDuration = linkedService?.durationMinutes ?? photo.durationMinutes;
      displayServiceName = `${service.name} · ${photo.title}`;
    }

    const endsAt = new Date(input.startsAt.getTime() + effectiveDuration * 60_000);

    let staffList = getInMemorySalonStaff(salon.id);
    if (staffList.length === 0) {
      const defaultStaff = await ensureInMemoryDefaultStaff(
        salon.id,
        salon.stylists[0] || "Équipe principale",
      );
      staffList = [defaultStaff];
    }

    const hasConflictForStaff = (candidateId: string) =>
      mockBookings.some(
        item =>
          item.salonId === salon.id &&
          item.status !== "cancelled" &&
          item.staffId === candidateId &&
          isSlotOverlapping(input.startsAt, endsAt, item.startsAt, item.endsAt),
      );

    let assignedStaff;
    if (wantsAnyStaff) {
      const dayMatching = staffList.filter(member =>
        member.availableDays.includes(bookingWeekday),
      );
      const pool = dayMatching.length > 0 ? [...dayMatching, ...staffList.filter(m => !dayMatching.includes(m))] : staffList;
      assignedStaff = pool.find(member => !hasConflictForStaff(member.id));
      if (!assignedStaff) throw new Error("SLOT_UNAVAILABLE");
    } else {
      assignedStaff = staffList.find(member => member.id === requestedStaffId);
      if (!assignedStaff) throw new Error("STAFF_NOT_FOUND");
      if (hasConflictForStaff(assignedStaff.id)) throw new Error("SLOT_UNAVAILABLE");
    }

    let client = mockClients.find(
      item => item.salonId === salon.id && item.phoneNormalized === normalizedPhone,
    );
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
      staffId: assignedStaff.id,
      clientId: client.id,
      serviceId: service.id,
      serviceLabel: displayServiceName,
      stylist: assignedStaff.name,
      startsAt: input.startsAt,
      endsAt,
      priceXof: service.priceXof,
      status: "confirmed",
    });

    const date = input.startsAt.toISOString().slice(0, 10);
    const time = input.startsAt.toISOString().slice(11, 16);
    await pushInAppNotification({
      title: "Nouvelle réservation",
      body: `${input.clientName.trim()} · ${displayServiceName} (${assignedStaff.name}) le ${date} à ${time}`,
      audience: "salon",
      salonCode: salon.publicCode,
      kind: "booking_reminder",
      targetUrl: "/gestion",
    }).catch(() => undefined);

    await scheduleBookingReminder({
      reference,
      salonCode: salon.publicCode,
      salonName: salon.name,
      serviceName: displayServiceName,
      clientName: input.clientName.trim(),
      clientPhone: input.clientPhone.trim(),
      startsAt: input.startsAt,
      minutesBefore: input.reminderMinutesBefore,
      whatsappOptIn: input.whatsappOptIn,
    }).catch(() => undefined);

    return {
      bookingId,
      reference,
      rawToken,
      salon,
      service: { ...service, name: displayServiceName, durationMinutes: effectiveDuration },
      staffId: assignedStaff.id,
      stylist: assignedStaff.name,
      clientName: input.clientName.trim(),
      clientPhone: input.clientPhone.trim(),
      startsAt: input.startsAt,
      endsAt,
      priceXof: service.priceXof,
      normalizedPhone,
    };
  }

  let result;
  try {
    result = await db.transaction(async tx => {
      const salonRows = await tx
        .select({
          id: salons.id,
          name: salons.name,
          publicCode: salons.publicCode,
          city: salons.city,
          address: salons.address,
          phone: salons.phone,
          status: salons.status,
          plan: salons.plan,
          subscriptionExpiresAt: salons.subscriptionExpiresAt,
          createdAt: salons.createdAt,
        })
        .from(salons)
        .where(
          and(
            eq(salons.publicCode, input.publicCode.trim().toUpperCase()),
            eq(salons.status, "approved"),
          ),
        )
        .limit(1);
      const salon = salonRows[0];
      if (!salon) throw new Error("SALON_NOT_FOUND");
      const subState = computeSubscriptionState({
        plan: salon.plan,
        createdAt: salon.createdAt,
        subscriptionExpiresAt: salon.subscriptionExpiresAt,
      });
      if (subState.subscriptionExpired) {
        throw new Error("SUBSCRIPTION_EXPIRED");
      }

      const serviceRows = await tx
        .select({
          id: services.id,
          salonId: services.salonId,
          name: services.name,
          durationMinutes: services.durationMinutes,
          priceXof: services.priceXof,
          active: services.active,
        })
        .from(services)
        .where(
          and(
            eq(services.id, input.serviceId),
            eq(services.salonId, salon.id),
            eq(services.active, true),
          ),
        )
        .limit(1);
      const service = serviceRows[0];
      if (!service) throw new Error("SERVICE_NOT_FOUND");

      // Authoritative duration always comes from the database (service or verified salon photo).
      let effectiveDuration = service.durationMinutes;
      let displayServiceName = service.name;
      if (requestedPhotoId) {
        const photoRows = await tx
          .select({
            id: salonPortfolioPhotos.id,
            title: salonPortfolioPhotos.title,
            durationMinutes: salonPortfolioPhotos.durationMinutes,
            linkedServiceId: salonPortfolioPhotos.linkedServiceId,
          })
          .from(salonPortfolioPhotos)
          .where(
            and(
              eq(salonPortfolioPhotos.id, requestedPhotoId),
              eq(salonPortfolioPhotos.salonId, salon.id),
            ),
          )
          .limit(1);
        const photo = photoRows[0];
        if (!photo) throw new Error("PHOTO_NOT_FOUND");
        let linkedDuration: number | undefined;
        if (photo.linkedServiceId) {
          const linkedRows = await tx
            .select({ durationMinutes: services.durationMinutes })
            .from(services)
            .where(
              and(
                eq(services.id, photo.linkedServiceId),
                eq(services.salonId, salon.id),
                eq(services.active, true),
              ),
            )
            .limit(1);
          linkedDuration = linkedRows[0]?.durationMinutes;
        }
        effectiveDuration = Math.max(
          15,
          Math.min(720, Math.round(linkedDuration ?? photo.durationMinutes)),
        );
        displayServiceName = `${service.name} · ${photo.title}`;
      }

      const endsAt = new Date(input.startsAt.getTime() + effectiveDuration * 60_000);

      // Load staff members for this salon; ensure a default principal row exists for legacy salons.
      let staffRows = await tx
        .select({
          id: salonStaff.id,
          name: salonStaff.name,
          availableDays: salonStaff.availableDays,
        })
        .from(salonStaff)
        .where(eq(salonStaff.salonId, salon.id))
        .orderBy(asc(salonStaff.createdAt), asc(salonStaff.id));

      if (staffRows.length === 0) {
        const defaultId = `principal-${salon.id}`;
        await tx
          .insert(salonStaff)
          .values({
            id: defaultId,
            salonId: salon.id,
            name: "Équipe principale",
            role: "Planning",
          })
          .onConflictDoNothing();
        staffRows = await tx
          .select({
            id: salonStaff.id,
            name: salonStaff.name,
            availableDays: salonStaff.availableDays,
          })
          .from(salonStaff)
          .where(eq(salonStaff.salonId, salon.id))
          .orderBy(asc(salonStaff.createdAt), asc(salonStaff.id));
      }

      let assignedStaff: { id: string; name: string } | undefined;
      if (wantsAnyStaff) {
        const overlappingRows = await tx
          .select({ staffId: bookings.staffId })
          .from(bookings)
          .where(
            and(
              eq(bookings.salonId, salon.id),
              ne(bookings.status, "cancelled"),
              lt(bookings.startsAt, endsAt),
              gt(bookings.endsAt, input.startsAt),
            ),
          );
        const busyStaffIds = new Set(overlappingRows.map(r => r.staffId));
        const dayMatching = staffRows.filter(member =>
          parseJsonDays(member.availableDays).includes(bookingWeekday),
        );
        const pool =
          dayMatching.length > 0
            ? [...dayMatching, ...staffRows.filter(m => !dayMatching.includes(m))]
            : staffRows;
        const found = pool.find(member => !busyStaffIds.has(member.id));
        if (!found) throw new Error("SLOT_UNAVAILABLE");
        assignedStaff = { id: found.id, name: found.name };
      } else {
        const found = staffRows.find(member => member.id === requestedStaffId);
        if (!found) throw new Error("STAFF_NOT_FOUND");
        const collisions = await tx
          .select({ id: bookings.id })
          .from(bookings)
          .where(
            and(
              eq(bookings.salonId, salon.id),
              eq(bookings.staffId, found.id),
              ne(bookings.status, "cancelled"),
              lt(bookings.startsAt, endsAt),
              gt(bookings.endsAt, input.startsAt),
            ),
          )
          .limit(1);
        if (collisions.length) throw new Error("SLOT_UNAVAILABLE");
        assignedStaff = { id: found.id, name: found.name };
      }

      const existingClient = await tx
        .select()
        .from(clients)
        .where(
          and(
            eq(clients.salonId, salon.id),
            eq(clients.phoneNormalized, normalizedPhone),
          ),
        )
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
        const inserted = await tx
          .insert(clients)
          .values({
            salonId: salon.id,
            name: input.clientName.trim(),
            phone: input.clientPhone.trim(),
            email: input.clientEmail?.trim() || null,
            phoneNormalized: normalizedPhone,
          })
          .returning({ id: clients.id });
        clientId = inserted[0]!.id;
      }

      const rawToken = makeToken();
      const reference = makeReference();
      const insertedBooking = await tx
        .insert(bookings)
        .values({
          reference,
          ticketTokenHash: hashToken(rawToken),
          salonId: salon.id,
          staffId: assignedStaff.id,
          clientId,
          serviceId: service.id,
          startsAt: input.startsAt,
          endsAt,
          priceXof: service.priceXof,
          status: "confirmed",
        })
        .returning({ id: bookings.id });
      const bookingId = insertedBooking[0]!.id;

      return {
        bookingId,
        reference,
        rawToken,
        salon,
        service: { ...service, name: displayServiceName, durationMinutes: effectiveDuration },
        staffId: assignedStaff.id,
        stylist: assignedStaff.name,
        clientName: input.clientName.trim(),
        clientPhone: input.clientPhone.trim(),
        startsAt: input.startsAt,
        endsAt,
        priceXof: service.priceXof,
        normalizedPhone,
      };
    });
  } catch (error) {
    if (isOverlapExclusionError(error) || safeDbErrorCode(error) === "23505") {
      throw new Error("SLOT_UNAVAILABLE");
    }
    throw error;
  }

  const date = result.startsAt.toISOString().slice(0, 10);
  const time = result.startsAt.toISOString().slice(11, 16);
  await pushInAppNotification({
    title: "Nouvelle réservation",
    body: `${result.clientName} · ${result.service.name} (${result.stylist}) le ${date} à ${time}`,
    audience: "salon",
    salonCode: result.salon.publicCode,
    kind: "booking_reminder",
    targetUrl: "/gestion",
  }).catch(() => undefined);

  await scheduleBookingReminder({
    reference: result.reference,
    salonCode: result.salon.publicCode,
    salonName: result.salon.name,
    serviceName: result.service.name,
    clientName: result.clientName,
    clientPhone: result.clientPhone,
    startsAt: result.startsAt,
    minutesBefore: input.reminderMinutesBefore,
    whatsappOptIn: input.whatsappOptIn,
  }).catch(() => undefined);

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
    return {
      booking,
      salon,
      service: booking.serviceLabel ? { ...service, name: booking.serviceLabel } : service,
      staff: { id: booking.staffId, name: booking.stylist },
      client,
    };
  }
  const rows = await db
    .select({
      booking: bookings,
      salon: {
        id: salons.id,
        publicCode: salons.publicCode,
        name: salons.name,
        address: salons.address,
        city: salons.city,
        phone: salons.phone,
      },
      service: {
        id: services.id,
        name: services.name,
        durationMinutes: services.durationMinutes,
        priceXof: services.priceXof,
      },
      staff: {
        id: salonStaff.id,
        name: salonStaff.name,
      },
      client: clients,
    })
    .from(bookings)
    .innerJoin(salons, eq(bookings.salonId, salons.id))
    .innerJoin(services, eq(bookings.serviceId, services.id))
    .innerJoin(clients, eq(bookings.clientId, clients.id))
    .leftJoin(salonStaff, eq(bookings.staffId, salonStaff.id))
    .where(and(eq(bookings.reference, reference), eq(bookings.ticketTokenHash, tokenHash)))
    .limit(1);
  return rows[0] ?? null;
}

export type ClientBookingSummary = {
  reference: string;
  salonCode: string;
  salonName: string;
  salonAddress: string;
  serviceName: string;
  duration: number;
  price: number;
  staffId: string;
  stylist: string;
  startsAt: string;
  endsAt: string;
  clientName: string;
  status: "confirmed" | "checked_in" | "cancelled";
};

function phoneTailKey(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

export async function listBookingsForClientPhone(rawPhone: string): Promise<ClientBookingSummary[]> {
  const tail = phoneTailKey(rawPhone);
  if (tail.length < 8) return [];

  const db = await getDb();
  if (!db) {
    const matchedClientIds = new Set(
      mockClients
        .filter(c => phoneTailKey(c.phoneNormalized) === tail || phoneTailKey(c.phone) === tail)
        .map(c => c.id),
    );
    if (matchedClientIds.size === 0) return [];
    return mockBookings
      .filter(b => matchedClientIds.has(b.clientId))
      .sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime())
      .map(b => {
        const salon = mockSalons.find(s => s.id === b.salonId);
        const service = mockServices.find(s => s.id === b.serviceId);
        const client = mockClients.find(c => c.id === b.clientId);
        const duration = Math.max(15, Math.round((b.endsAt.getTime() - b.startsAt.getTime()) / 60_000));
        return {
          reference: b.reference,
          salonCode: salon?.publicCode ?? "",
          salonName: salon?.name ?? "Salon NALIA",
          salonAddress: salon?.address ?? salon?.city ?? "",
          serviceName: b.serviceLabel || service?.name || "Prestation",
          duration: duration || service?.durationMinutes || 45,
          price: b.priceXof,
          staffId: b.staffId,
          stylist: b.stylist || "Équipe principale",
          startsAt: b.startsAt.toISOString(),
          endsAt: b.endsAt.toISOString(),
          clientName: client?.name ?? "Cliente",
          status: b.status,
        };
      });
  }

  const rows = await db
    .select({
      booking: bookings,
      salon: {
        publicCode: salons.publicCode,
        name: salons.name,
        address: salons.address,
        city: salons.city,
      },
      service: {
        name: services.name,
        durationMinutes: services.durationMinutes,
      },
      staff: {
        id: salonStaff.id,
        name: salonStaff.name,
      },
      client: clients,
    })
    .from(bookings)
    .innerJoin(salons, eq(bookings.salonId, salons.id))
    .innerJoin(services, eq(bookings.serviceId, services.id))
    .innerJoin(clients, eq(bookings.clientId, clients.id))
    .leftJoin(salonStaff, eq(bookings.staffId, salonStaff.id))
    .orderBy(desc(bookings.startsAt))
    .limit(500);

  return rows
    .filter(row => phoneTailKey(row.client.phoneNormalized) === tail || phoneTailKey(row.client.phone) === tail)
    .map(row => {
      const duration = Math.max(
        15,
        Math.round((row.booking.endsAt.getTime() - row.booking.startsAt.getTime()) / 60_000),
      );
      return {
        reference: row.booking.reference,
        salonCode: row.salon.publicCode,
        salonName: row.salon.name,
        salonAddress: row.salon.address ?? row.salon.city,
        serviceName: row.service.name,
        duration: duration || row.service.durationMinutes,
        price: row.booking.priceXof,
        staffId: row.booking.staffId,
        stylist: row.staff?.name || "Équipe principale",
        startsAt: row.booking.startsAt.toISOString(),
        endsAt: row.booking.endsAt.toISOString(),
        clientName: row.client.name,
        status: row.booking.status,
      };
    });
}

