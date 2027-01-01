// server/_core/app.ts
import crypto7 from "node:crypto";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { eq as eq9 } from "drizzle-orm";

// drizzle/schema.ts
import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar
} from "drizzle-orm/pg-core";
var userRoleEnum = pgEnum("user_role", ["user", "admin"]);
var salonStatusEnum = pgEnum("salon_status", [
  "pending",
  "approved",
  "rejected",
  "suspended"
]);
var salonPlanEnum = pgEnum("salon_plan", [
  "free",
  "monthly",
  "annual"
]);
var salonMemberRoleEnum = pgEnum("salon_member_role", [
  "principal",
  "Planning",
  "Accueil",
  "Client\xE8le",
  "Catalogue"
]);
var serviceCategoryEnum = pgEnum("service_category", [
  "coiffure",
  "maquillage"
]);
var bookingStatusEnum = pgEnum("booking_status", [
  "confirmed",
  "checked_in",
  "cancelled"
]);
var notificationKindEnum = pgEnum("notification_kind", [
  "booking_created",
  "booking_cancelled",
  "booking_checked_in"
]);
var notificationStatusEnum = pgEnum("notification_status", [
  "pending",
  "sent",
  "failed"
]);
var users = pgTable("users", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 32 }),
  pinSalt: varchar("pinSalt", { length: 64 }),
  pinHash: varchar("pinHash", { length: 128 }),
  accountType: varchar("accountType", { length: 16 }).default("user").notNull(),
  accountStatus: varchar("accountStatus", { length: 24 }).default("active").notNull(),
  loginMethod: varchar("loginMethod", { length: 64 }),
  teamRole: varchar("teamRole", { length: 64 }),
  role: userRoleEnum("role").default("user").notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().$onUpdate(() => /* @__PURE__ */ new Date()).notNull(),
  lastSignedIn: timestamp("lastSignedIn", { withTimezone: true }).defaultNow().notNull()
});
var salons = pgTable(
  "salons",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    ownerUserId: integer("ownerUserId").notNull().references(() => users.id),
    name: varchar("name", { length: 160 }).notNull(),
    publicCode: varchar("publicCode", { length: 32 }).notNull().unique(),
    description: text("description"),
    city: varchar("city", { length: 100 }).notNull(),
    address: varchar("address", { length: 255 }),
    phone: varchar("phone", { length: 32 }),
    status: salonStatusEnum("status").default("pending").notNull(),
    plan: salonPlanEnum("plan").default("free").notNull(),
    logoUrl: text("logoUrl"),
    portfolioCategories: text("portfolioCategories").default("[]").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().$onUpdate(() => /* @__PURE__ */ new Date()).notNull()
  },
  (table) => ({
    publicCodeIdx: uniqueIndex("salons_publicCode_idx").on(table.publicCode)
  })
);
var salonMembers = pgTable(
  "salon_members",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    salonId: integer("salonId").notNull().references(() => salons.id),
    userId: integer("userId").notNull().references(() => users.id),
    role: salonMemberRoleEnum("role").default("principal").notNull(),
    active: boolean("active").default(true).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => ({
    membershipIdx: uniqueIndex("salon_members_salon_user_idx").on(
      table.salonId,
      table.userId
    )
  })
);
var services = pgTable("services", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  salonId: integer("salonId").notNull().references(() => salons.id),
  name: varchar("name", { length: 160 }).notNull(),
  description: text("description"),
  category: serviceCategoryEnum("category").notNull(),
  durationMinutes: integer("durationMinutes").notNull(),
  priceXof: integer("priceXof").notNull(),
  photoUrl: text("photoUrl"),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().$onUpdate(() => /* @__PURE__ */ new Date()).notNull()
});
var clients = pgTable(
  "clients",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    salonId: integer("salonId").notNull().references(() => salons.id),
    name: varchar("name", { length: 160 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    email: varchar("email", { length: 320 }),
    phoneNormalized: varchar("phoneNormalized", { length: 32 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().$onUpdate(() => /* @__PURE__ */ new Date()).notNull()
  },
  (table) => ({
    clientTenantPhoneIdx: uniqueIndex("clients_salon_phone_idx").on(
      table.salonId,
      table.phoneNormalized
    )
  })
);
var bookings = pgTable(
  "bookings",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    reference: varchar("reference", { length: 24 }).notNull().unique(),
    ticketTokenHash: varchar("ticketTokenHash", { length: 128 }).notNull().unique(),
    salonId: integer("salonId").notNull().references(() => salons.id),
    staffId: varchar("staffId", { length: 64 }).notNull().references(() => salonStaff.id),
    clientId: integer("clientId").notNull().references(() => clients.id),
    serviceId: integer("serviceId").notNull().references(() => services.id),
    startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
    endsAt: timestamp("endsAt", { withTimezone: true }).notNull(),
    priceXof: integer("priceXof").notNull(),
    status: bookingStatusEnum("status").default("confirmed").notNull(),
    checkedInAt: timestamp("checkedInAt", { withTimezone: true }),
    createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().$onUpdate(() => /* @__PURE__ */ new Date()).notNull()
  },
  (table) => ({
    // Overlap prevention across (salonId, staffId, tstzrange(startsAt, endsAt))
    // for status <> 'cancelled' is enforced by the PostgreSQL GiST exclusion constraint
    // `bookings_no_overlap` (see supabase/migrations/0008_booking_staff_and_no_overlap.sql).
    bookingSalonStaffStartIdx: index("bookings_salon_staff_start_idx").on(
      table.salonId,
      table.staffId,
      table.startsAt
    )
  })
);
var pushSubscriptions = pgTable("push_subscriptions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  endpoint: varchar("endpoint", { length: 2048 }).notNull().unique(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  auth: varchar("auth", { length: 255 }).notNull(),
  salonId: integer("salonId").references(() => salons.id),
  salonCode: varchar("salonCode", { length: 32 }),
  scopeRole: varchar("scopeRole", { length: 16 }).default("client").notNull(),
  clientPhoneNormalized: varchar("clientPhoneNormalized", { length: 32 }),
  userId: integer("userId").references(() => users.id),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  lastUsedAt: timestamp("lastUsedAt", { withTimezone: true })
});
var notificationEvents = pgTable("notification_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  bookingId: integer("bookingId").references(() => bookings.id),
  kind: notificationKindEnum("kind").notNull(),
  recipient: varchar("recipient", { length: 320 }).notNull(),
  status: notificationStatusEnum("status").default("pending").notNull(),
  errorCode: varchar("errorCode", { length: 64 }),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  sentAt: timestamp("sentAt", { withTimezone: true })
});
var appNotifications = pgTable("app_notifications", {
  id: varchar("id", { length: 64 }).primaryKey(),
  title: varchar("title", { length: 160 }).notNull(),
  body: text("body").notNull(),
  audience: varchar("audience", { length: 16 }).default("all").notNull(),
  salonCode: varchar("salonCode", { length: 32 }),
  kind: varchar("kind", { length: 32 }).default("announcement").notNull(),
  targetUrl: varchar("targetUrl", { length: 240 }),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull()
});
var bookingReminders = pgTable("booking_reminders", {
  reference: varchar("reference", { length: 32 }).primaryKey(),
  salonCode: varchar("salonCode", { length: 32 }).notNull(),
  salonName: varchar("salonName", { length: 160 }).notNull(),
  serviceName: varchar("serviceName", { length: 160 }).notNull(),
  clientName: varchar("clientName", { length: 160 }).notNull(),
  clientPhone: varchar("clientPhone", { length: 32 }).notNull(),
  startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
  minutesBefore: integer("minutesBefore").default(30).notNull(),
  channel: varchar("channel", { length: 16 }).default("both").notNull(),
  whatsappOptIn: boolean("whatsappOptIn").default(true).notNull(),
  status: varchar("status", { length: 24 }).default("scheduled").notNull(),
  pushSentAt: timestamp("pushSentAt", { withTimezone: true }),
  whatsappSentAt: timestamp("whatsappSentAt", { withTimezone: true }),
  whatsappError: varchar("whatsappError", { length: 120 }),
  scheduledFor: timestamp("scheduledFor", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().$onUpdate(() => /* @__PURE__ */ new Date()).notNull()
});
var notificationSettings = pgTable("notification_settings", {
  id: integer("id").primaryKey(),
  autoEnabled: boolean("autoEnabled").default(true).notNull(),
  minutesBefore: integer("minutesBefore").default(30).notNull(),
  channel: varchar("channel", { length: 16 }).default("both").notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().$onUpdate(() => /* @__PURE__ */ new Date()).notNull()
});
var adminAuthChallenges = pgTable("admin_auth_challenges", {
  challengeId: varchar("challengeId", { length: 96 }).primaryKey(),
  email: varchar("email", { length: 320 }).notNull(),
  otpSalt: varchar("otpSalt", { length: 64 }).notNull(),
  otpHash: varchar("otpHash", { length: 128 }).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull()
});
var salonPortfolioPhotos = pgTable("salon_portfolio_photos", {
  id: varchar("id", { length: 64 }).primaryKey(),
  salonId: integer("salonId").notNull().references(() => salons.id),
  title: varchar("title", { length: 160 }).notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  serviceType: varchar("serviceType", { length: 16 }).default("coiffure").notNull(),
  linkedServiceId: integer("linkedServiceId").references(() => services.id),
  imageUrl: text("imageUrl").notNull(),
  durationMinutes: integer("durationMinutes").default(60).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull()
});
var salonStaff = pgTable("salon_staff", {
  id: varchar("id", { length: 64 }).primaryKey(),
  salonId: integer("salonId").notNull().references(() => salons.id),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 32 }),
  role: varchar("role", { length: 32 }).default("Planning").notNull(),
  pinHash: varchar("pinHash", { length: 256 }),
  availableDays: text("availableDays").default("[1,2,3,4,5,6]").notNull(),
  availableSlots: text("availableSlots").default('["09:00","09:45","10:30","11:15","13:00","14:30"]').notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true }).defaultNow().$onUpdate(() => /* @__PURE__ */ new Date()).notNull()
});
var salonBlockedRanges = pgTable("salon_blocked_ranges", {
  id: varchar("id", { length: 64 }).primaryKey(),
  salonId: integer("salonId").notNull().references(() => salons.id),
  managerName: varchar("managerName", { length: 120 }).default("all").notNull(),
  date: varchar("date", { length: 10 }).notNull(),
  startTime: varchar("startTime", { length: 5 }).notNull(),
  endTime: varchar("endTime", { length: 5 }).notNull(),
  reason: varchar("reason", { length: 240 }),
  createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull()
});

// server/booking.ts
import crypto4 from "node:crypto";
import { and as and4, asc as asc3, desc as desc2, eq as eq5, gt, lt, ne } from "drizzle-orm";

// server/db.ts
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
function createDb(uri) {
  const isSupabaseHost = /(?:supabase\.co|pooler\.supabase\.com)/i.test(uri);
  const hasExplicitSsl = /[?&]sslmode=/i.test(uri);
  const client = postgres(uri, {
    prepare: false,
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
    ...isSupabaseHost && !hasExplicitSsl ? { ssl: "require" } : {}
  });
  return drizzle(client);
}
var _db = null;
async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = createDb(process.env.DATABASE_URL);
    } catch (error) {
      console.warn(`[Database] Failed to connect (${safeDbErrorCode(error)})`);
      _db = null;
    }
  }
  return _db;
}
function safeDbErrorCode(error) {
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const candidate = current;
    if (typeof candidate.code === "string" && /^[A-Z0-9_]{1,40}$/.test(candidate.code)) {
      return candidate.code;
    }
    if (typeof candidate.errno === "number" && Number.isInteger(candidate.errno)) {
      return `ERRNO_${candidate.errno}`;
    }
    current = candidate.cause;
  }
  return "UNKNOWN";
}
function describeDbQueryError(error, contextLabel) {
  const code = safeDbErrorCode(error);
  console.error(`[Database] Query error for ${contextLabel} (code=${code})`);
  return `Impossible de charger ${contextLabel} pour le moment. R\xE9essayez dans quelques instants.`;
}

// server/notificationsHub.ts
import crypto2 from "node:crypto";
import { EventEmitter } from "node:events";
import { and as and2, asc, desc, eq as eq3, lte } from "drizzle-orm";

// server/_core/env.ts
import crypto from "node:crypto";
var globalForSecret = globalThis;
if (!globalForSecret.__naliaEphemeralAuthSecret) {
  globalForSecret.__naliaEphemeralAuthSecret = crypto.randomBytes(32).toString("base64url");
}
var ephemeralAuthSecret = globalForSecret.__naliaEphemeralAuthSecret;
var ENV = {
  get databaseUrl() {
    return process.env.DATABASE_URL ?? "";
  },
  get authSecret() {
    return process.env.AUTH_SECRET?.trim() || process.env.JWT_SECRET?.trim() || ephemeralAuthSecret;
  },
  get hasConfiguredAuthSecret() {
    return Boolean(process.env.AUTH_SECRET?.trim() || process.env.JWT_SECRET?.trim());
  },
  get ownerEmail() {
    return (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  },
  get adminPassword() {
    return process.env.ADMIN_PASSWORD ?? "";
  },
  get appUrl() {
    return (process.env.APP_URL ?? "").trim();
  },
  get supabaseUrl() {
    return (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").trim();
  },
  get supabaseAnonKey() {
    return (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "").trim();
  },
  get isSupabaseConfigured() {
    return Boolean(this.supabaseUrl && this.supabaseAnonKey);
  },
  get whatsappAccessToken() {
    return (process.env.WHATSAPP_ACCESS_TOKEN ?? "").trim();
  },
  get whatsappPhoneNumberId() {
    return (process.env.WHATSAPP_PHONE_NUMBER_ID ?? "").trim();
  },
  get whatsappApiVersion() {
    return (process.env.WHATSAPP_API_VERSION ?? "v21.0").trim() || "v21.0";
  },
  get whatsappTemplateName() {
    return (process.env.WHATSAPP_TEMPLATE_NAME ?? "").trim();
  },
  get isWhatsappConfigured() {
    return Boolean(this.whatsappAccessToken && this.whatsappPhoneNumberId);
  },
  get resendApiKey() {
    return (process.env.RESEND_API_KEY ?? "").trim();
  },
  get emailFrom() {
    return (process.env.EMAIL_FROM ?? "NALIA <onboarding@resend.dev>").trim() || "NALIA <onboarding@resend.dev>";
  },
  get isEmailOtpConfigured() {
    return Boolean(this.resendApiKey);
  },
  get vapidPublicKey() {
    return (process.env.VAPID_PUBLIC_KEY ?? "").trim();
  },
  get vapidPrivateKey() {
    return (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  },
  get vapidSubject() {
    const raw = (process.env.VAPID_SUBJECT ?? "").trim();
    if (raw && (raw.startsWith("mailto:") || raw.startsWith("https://"))) return raw;
    if (this.ownerEmail) return `mailto:${this.ownerEmail}`;
    return "mailto:support@nalia.sn";
  },
  get isWebPushConfigured() {
    return Boolean(this.vapidPublicKey && this.vapidPrivateKey);
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  }
};

// server/webPush.ts
import { sendNotification, setVapidDetails } from "web-push";
import { eq as eq2 } from "drizzle-orm";
var memorySubscriptions = /* @__PURE__ */ new Map();
var configuredKeyFingerprint = "";
function normalizePhoneTail(raw) {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}
function normalizeScopeRole(raw) {
  if (raw === "admin" || raw === "salon") return raw;
  return "client";
}
function isMissingColumnError(error) {
  const code = safeDbErrorCode(error);
  return code === "42703" || code === "42P01";
}
function isPrivateOrLocalHostname(hostname) {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "::1" || host === "[::1]" || host === "0.0.0.0") {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}
function isValidPushEndpoint(endpoint) {
  if (typeof endpoint !== "string") return false;
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}
function isValidBase64UrlKey(value, minLen = 16, maxLen = 255) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) return false;
  return /^[A-Za-z0-9+/=_-]+$/.test(trimmed);
}
function isWebPushConfigured() {
  return ENV.isWebPushConfigured;
}
function getVapidPublicKey() {
  return ENV.vapidPublicKey || null;
}
function ensureVapidConfigured() {
  if (!ENV.isWebPushConfigured) return false;
  const fingerprint = `${ENV.vapidPublicKey}:${ENV.vapidSubject}`;
  if (configuredKeyFingerprint === fingerprint) return true;
  try {
    setVapidDetails(ENV.vapidSubject, ENV.vapidPublicKey, ENV.vapidPrivateKey);
    configuredKeyFingerprint = fingerprint;
    return true;
  } catch (error) {
    console.warn(`[NALIA WebPush] Configuration VAPID invalide (${safeDbErrorCode(error)}).`);
    return false;
  }
}
function sanitizeNotificationUrl(raw) {
  if (typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\")) {
    return raw.slice(0, 240);
  }
  return "/";
}
function selectPushTargetsForNotification(subscriptions, notification, options) {
  const isAdminAlert = notification.targetUrl === "/#admin";
  const targetSalonCode = notification.salonCode?.trim().toUpperCase() || null;
  const targetPhoneTail = normalizePhoneTail(options?.targetClientPhone);
  return subscriptions.filter((sub) => {
    if (!isValidPushEndpoint(sub.endpoint)) return false;
    const isAdmin = sub.scopeRole === "admin";
    const isSalon = sub.scopeRole === "salon" || sub.salonId !== null || Boolean(sub.salonCode);
    if (isAdminAlert) return isAdmin;
    if (notification.audience === "all") return true;
    if (notification.audience === "salons") {
      return isAdmin || isSalon;
    }
    if (notification.audience === "salon") {
      if (isAdmin) return true;
      if (!targetSalonCode) return isSalon;
      return Boolean(sub.salonCode && sub.salonCode.toUpperCase() === targetSalonCode);
    }
    if (notification.audience === "clients") {
      if (isAdmin) return true;
      if (targetPhoneTail.length >= 8) {
        return normalizePhoneTail(sub.clientPhoneNormalized) === targetPhoneTail;
      }
      return sub.scopeRole === "client" || Boolean(sub.clientPhoneNormalized);
    }
    return false;
  });
}
async function savePushSubscription(input) {
  const endpoint = input.endpoint.trim();
  const p256dh = input.p256dh.trim();
  const auth = input.auth.trim();
  if (!isValidPushEndpoint(endpoint)) throw new Error("INVALID_ENDPOINT");
  if (!isValidBase64UrlKey(p256dh, 20, 255) || !isValidBase64UrlKey(auth, 12, 255)) {
    throw new Error("INVALID_KEYS");
  }
  const now = /* @__PURE__ */ new Date();
  const scopeRole = normalizeScopeRole(input.scopeRole);
  const cleanSalonCode = input.salonCode?.trim() ? input.salonCode.trim().toUpperCase().slice(0, 32) : null;
  const cleanPhone = input.clientPhoneNormalized?.trim() ? input.clientPhoneNormalized.trim().replace(/[^\d+]/g, "").slice(0, 32) : null;
  const salonId = typeof input.salonId === "number" && Number.isInteger(input.salonId) && input.salonId > 0 ? input.salonId : null;
  const userId = typeof input.userId === "number" && Number.isInteger(input.userId) && input.userId > 0 ? input.userId : null;
  const record = {
    endpoint,
    p256dh,
    auth,
    salonId,
    salonCode: cleanSalonCode,
    scopeRole,
    clientPhoneNormalized: cleanPhone,
    userId,
    createdAt: now.toISOString(),
    lastUsedAt: now.toISOString()
  };
  const db = await getDb();
  if (db) {
    try {
      await db.insert(pushSubscriptions).values({
        endpoint,
        p256dh,
        auth,
        salonId,
        salonCode: cleanSalonCode,
        scopeRole,
        clientPhoneNormalized: cleanPhone,
        userId,
        createdAt: now,
        lastUsedAt: now
      }).onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          p256dh,
          auth,
          salonId,
          salonCode: cleanSalonCode,
          scopeRole,
          clientPhoneNormalized: cleanPhone,
          userId,
          lastUsedAt: now
        }
      });
      memorySubscriptions.set(endpoint, record);
      return { saved: true, endpoint };
    } catch (error) {
      if (isMissingColumnError(error)) {
        try {
          await db.insert(pushSubscriptions).values({
            endpoint,
            p256dh,
            auth,
            salonId,
            clientPhoneNormalized: cleanPhone,
            userId,
            createdAt: now,
            lastUsedAt: now
          }).onConflictDoUpdate({
            target: pushSubscriptions.endpoint,
            set: {
              p256dh,
              auth,
              salonId,
              clientPhoneNormalized: cleanPhone,
              userId,
              lastUsedAt: now
            }
          });
          memorySubscriptions.set(endpoint, record);
          return { saved: true, endpoint };
        } catch (fallbackErr) {
          console.warn(`[NALIA WebPush] Base save fallback failed (code=${safeDbErrorCode(fallbackErr)}).`);
        }
      } else {
        console.warn(`[NALIA WebPush] Save failed (code=${safeDbErrorCode(error)}).`);
      }
    }
  }
  memorySubscriptions.set(endpoint, record);
  return { saved: true, endpoint };
}
async function removePushSubscription(endpointRaw) {
  const endpoint = endpointRaw.trim();
  const existed = memorySubscriptions.delete(endpoint);
  const db = await getDb();
  if (db) {
    try {
      await db.delete(pushSubscriptions).where(eq2(pushSubscriptions.endpoint, endpoint));
      return { removed: true };
    } catch (error) {
      if (!isMissingColumnError(error)) {
        console.warn(`[NALIA WebPush] Delete failed (code=${safeDbErrorCode(error)}).`);
      }
    }
  }
  return { removed: existed };
}
async function listPushSubscriptionsForDelivery() {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select({
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
        salonId: pushSubscriptions.salonId,
        salonCode: pushSubscriptions.salonCode,
        scopeRole: pushSubscriptions.scopeRole,
        clientPhoneNormalized: pushSubscriptions.clientPhoneNormalized,
        userId: pushSubscriptions.userId,
        createdAt: pushSubscriptions.createdAt,
        lastUsedAt: pushSubscriptions.lastUsedAt
      }).from(pushSubscriptions);
      return rows.map((row) => ({
        endpoint: row.endpoint,
        p256dh: row.p256dh,
        auth: row.auth,
        salonId: row.salonId ?? null,
        salonCode: row.salonCode ?? null,
        scopeRole: normalizeScopeRole(row.scopeRole),
        clientPhoneNormalized: row.clientPhoneNormalized ?? null,
        userId: row.userId ?? null,
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null
      }));
    } catch (error) {
      if (isMissingColumnError(error)) {
        try {
          const rows = await db.select({
            endpoint: pushSubscriptions.endpoint,
            p256dh: pushSubscriptions.p256dh,
            auth: pushSubscriptions.auth,
            salonId: pushSubscriptions.salonId,
            clientPhoneNormalized: pushSubscriptions.clientPhoneNormalized,
            userId: pushSubscriptions.userId,
            createdAt: pushSubscriptions.createdAt,
            lastUsedAt: pushSubscriptions.lastUsedAt
          }).from(pushSubscriptions);
          return rows.map((row) => ({
            endpoint: row.endpoint,
            p256dh: row.p256dh,
            auth: row.auth,
            salonId: row.salonId ?? null,
            salonCode: null,
            scopeRole: row.salonId ? "salon" : "client",
            clientPhoneNormalized: row.clientPhoneNormalized ?? null,
            userId: row.userId ?? null,
            createdAt: row.createdAt.toISOString(),
            lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null
          }));
        } catch (fallbackErr) {
          console.warn(`[NALIA WebPush] Base list fallback failed (code=${safeDbErrorCode(fallbackErr)}).`);
        }
      } else {
        console.warn(`[NALIA WebPush] List failed (code=${safeDbErrorCode(error)}).`);
      }
    }
  }
  return Array.from(memorySubscriptions.values());
}
async function sendWebPushForNotification(notification, options) {
  if (!ensureVapidConfigured()) {
    return { sent: 0, failed: 0, pruned: 0, skipped: true };
  }
  const allSubs = await listPushSubscriptionsForDelivery();
  const targets = selectPushTargetsForNotification(allSubs, notification, options);
  if (targets.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }
  const payloadJson = JSON.stringify({
    title: notification.title,
    body: notification.body,
    url: sanitizeNotificationUrl(notification.targetUrl),
    tag: notification.id
  });
  let sent = 0;
  let failed = 0;
  let pruned = 0;
  const BATCH_SIZE = 20;
  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (sub) => {
        try {
          await sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth }
            },
            payloadJson,
            { TTL: 86400, urgency: "high" }
          );
          sent += 1;
        } catch (error) {
          const statusCode = error?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            await removePushSubscription(sub.endpoint);
            pruned += 1;
          } else {
            failed += 1;
          }
        }
      })
    );
  }
  return { sent, failed, pruned };
}

// server/notificationsHub.ts
var notificationEmitter = new EventEmitter();
notificationEmitter.setMaxListeners(500);
var allowedMinutes = /* @__PURE__ */ new Set([15, 30, 60, 120, 360, 1440]);
var VALID_AUDIENCES = /* @__PURE__ */ new Set(["all", "salons", "clients", "salon"]);
var VALID_KINDS = /* @__PURE__ */ new Set(["announcement", "booking_reminder", "system"]);
var VALID_CHANNELS = /* @__PURE__ */ new Set(["push", "whatsapp", "both"]);
var VALID_STATUSES = /* @__PURE__ */ new Set([
  "scheduled",
  "sent_push",
  "sent_whatsapp",
  "sent_both",
  "pending_manual",
  "failed",
  "cancelled"
]);
var policy = {
  autoEnabled: true,
  minutesBefore: 30,
  channel: "both"
};
var memoryNotifications = [];
var remindersByRef = /* @__PURE__ */ new Map();
var dbWarningLogged = false;
function warnDbFallback(context, error) {
  if (dbWarningLogged) return;
  dbWarningLogged = true;
  console.warn(
    `[NALIA Notifications] Bascule m\xE9moire temporaire (${context}, code=${safeDbErrorCode(error)}).`
  );
}
function rowToNotification(row) {
  const audience = VALID_AUDIENCES.has(row.audience) ? row.audience : "all";
  const kind = VALID_KINDS.has(row.kind) ? row.kind : "announcement";
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    audience,
    salonCode: row.salonCode ?? void 0,
    kind,
    targetUrl: row.targetUrl ?? void 0,
    createdAt: row.createdAt.toISOString()
  };
}
function rowToReminder(row) {
  const channel = VALID_CHANNELS.has(row.channel) ? row.channel : "both";
  const status = VALID_STATUSES.has(row.status) ? row.status : "scheduled";
  return {
    reference: row.reference,
    salonCode: row.salonCode,
    salonName: row.salonName,
    serviceName: row.serviceName,
    clientName: row.clientName,
    clientPhone: row.clientPhone,
    startsAt: row.startsAt.toISOString(),
    minutesBefore: row.minutesBefore,
    channel,
    whatsappOptIn: row.whatsappOptIn,
    status,
    pushSentAt: row.pushSentAt ? row.pushSentAt.toISOString() : void 0,
    whatsappSentAt: row.whatsappSentAt ? row.whatsappSentAt.toISOString() : void 0,
    whatsappError: row.whatsappError ?? void 0,
    scheduledFor: row.scheduledFor.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}
function safeTargetUrl(raw) {
  if (!raw) return void 0;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return void 0;
  }
  return trimmed.slice(0, 240);
}
function emitRealtimeNotification(item) {
  notificationEmitter.emit("notification", item);
}
async function listBroadcastNotifications(limit = 100) {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select().from(appNotifications).orderBy(desc(appNotifications.createdAt)).limit(safeLimit);
      return rows.map(rowToNotification);
    } catch (error) {
      warnDbFallback("listBroadcastNotifications", error);
    }
  }
  return [...memoryNotifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, safeLimit);
}
async function createBroadcastNotification(input, options) {
  const now = /* @__PURE__ */ new Date();
  const cleanSalonCode = input.salonCode?.trim() ? input.salonCode.trim().toUpperCase().slice(0, 32) : void 0;
  const cleanTargetUrl = safeTargetUrl(input.targetUrl);
  const item = {
    id: `notif-${crypto2.randomBytes(6).toString("hex")}`,
    title: input.title.trim().slice(0, 160),
    body: input.body.trim().slice(0, 2e3),
    audience: VALID_AUDIENCES.has(input.audience) ? input.audience : "all",
    salonCode: cleanSalonCode,
    kind: VALID_KINDS.has(input.kind) ? input.kind : "announcement",
    targetUrl: cleanTargetUrl,
    createdAt: now.toISOString()
  };
  let persisted = item;
  const db = await getDb();
  if (db) {
    try {
      const inserted = await db.insert(appNotifications).values({
        id: item.id,
        title: item.title,
        body: item.body,
        audience: item.audience,
        salonCode: item.salonCode ?? null,
        kind: item.kind,
        targetUrl: item.targetUrl ?? null,
        createdAt: now
      }).returning();
      persisted = inserted[0] ? rowToNotification(inserted[0]) : item;
      emitRealtimeNotification(persisted);
    } catch (error) {
      warnDbFallback("createBroadcastNotification", error);
      memoryNotifications.unshift(item);
      if (memoryNotifications.length > 100) memoryNotifications.length = 100;
      emitRealtimeNotification(item);
    }
  } else {
    memoryNotifications.unshift(item);
    if (memoryNotifications.length > 100) memoryNotifications.length = 100;
    emitRealtimeNotification(item);
  }
  const pushPromise = sendWebPushForNotification(persisted, {
    targetClientPhone: options?.targetClientPhone
  }).catch(() => void 0);
  if (options?.awaitWebPush) {
    await pushPromise;
  }
  return persisted;
}
async function loadReminderPolicy() {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select().from(notificationSettings).where(eq3(notificationSettings.id, 1)).limit(1);
      const row = rows[0];
      if (row) {
        policy = {
          autoEnabled: row.autoEnabled,
          minutesBefore: allowedMinutes.has(row.minutesBefore) ? row.minutesBefore : 30,
          channel: VALID_CHANNELS.has(row.channel) ? row.channel : "both"
        };
      }
      return { ...policy };
    } catch (error) {
      warnDbFallback("loadReminderPolicy", error);
    }
  }
  return { ...policy };
}
async function updateReminderPolicy(patch) {
  const current = await loadReminderPolicy();
  const nextMinutes = typeof patch.minutesBefore === "number" && allowedMinutes.has(patch.minutesBefore) ? patch.minutesBefore : current.minutesBefore;
  const nextChannel = patch.channel === "push" || patch.channel === "whatsapp" || patch.channel === "both" ? patch.channel : current.channel;
  const nextEnabled = typeof patch.autoEnabled === "boolean" ? patch.autoEnabled : current.autoEnabled;
  const nextPolicy = {
    autoEnabled: nextEnabled,
    minutesBefore: nextMinutes,
    channel: nextChannel
  };
  policy = nextPolicy;
  const db = await getDb();
  if (db) {
    try {
      const now = /* @__PURE__ */ new Date();
      await db.insert(notificationSettings).values({
        id: 1,
        autoEnabled: nextPolicy.autoEnabled,
        minutesBefore: nextPolicy.minutesBefore,
        channel: nextPolicy.channel,
        updatedAt: now
      }).onConflictDoUpdate({
        target: notificationSettings.id,
        set: {
          autoEnabled: nextPolicy.autoEnabled,
          minutesBefore: nextPolicy.minutesBefore,
          channel: nextPolicy.channel,
          updatedAt: now
        }
      });
    } catch (error) {
      warnDbFallback("updateReminderPolicy", error);
    }
  }
  return { ...nextPolicy };
}
function normalizeWhatsAppDigits(raw) {
  const cleaned = raw.trim().replace(/[^\d+]/g, "").replace(/^00/, "+");
  const digits = cleaned.replace(/\D/g, "");
  if (/^\d{9}$/.test(digits)) return `221${digits}`;
  return digits;
}
function isValidWhatsAppDigits(digits) {
  return /^\d{8,15}$/.test(digits);
}
function buildWhatsAppReminderText(input) {
  const dt = new Date(input.startsAtIso);
  const dateLabel = Number.isNaN(dt.getTime()) ? input.startsAtIso.slice(0, 10) : dt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Dakar" });
  const timeLabel = Number.isNaN(dt.getTime()) ? "" : dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
  const delayLabel = input.minutesBefore < 60 ? `dans ${input.minutesBefore} min` : input.minutesBefore === 60 ? "dans 1 heure" : `dans ${Math.round(input.minutesBefore / 60)} h`;
  return [
    `Bonjour ${input.clientName},`,
    `Petit rappel de ${input.salonName} : votre rendez-vous \xAB ${input.serviceName} \xBB est pr\xE9vu ${delayLabel} (${dateLabel}${timeLabel ? ` \xE0 ${timeLabel}` : ""}).`,
    `R\xE9f\xE9rence ticket : ${input.reference}.`,
    `\xC0 tr\xE8s bient\xF4t !`
  ].join("\n");
}
function buildWhatsAppDeepLink(input) {
  const digits = normalizeWhatsAppDigits(input.clientPhone);
  if (!isValidWhatsAppDigits(digits)) return null;
  const text2 = encodeURIComponent(buildWhatsAppReminderText(input));
  return `https://wa.me/${digits}?text=${text2}`;
}
async function sendWhatsAppCloudMessage(input) {
  if (!ENV.isWhatsappConfigured) {
    return { status: "pending_manual", configured: false };
  }
  const to = normalizeWhatsAppDigits(input.toPhone);
  if (!isValidWhatsAppDigits(to)) {
    return { status: "failed", configured: true, error: "INVALID_PHONE" };
  }
  const endpoint = `https://graph.facebook.com/${encodeURIComponent(ENV.whatsappApiVersion)}/${encodeURIComponent(ENV.whatsappPhoneNumberId)}/messages`;
  const payload = ENV.whatsappTemplateName ? {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: ENV.whatsappTemplateName,
      language: { code: "fr" },
      ...input.templateParams?.length ? {
        components: [
          {
            type: "body",
            parameters: input.templateParams.map((text2) => ({ type: "text", text: text2 }))
          }
        ]
      } : {}
    }
  } : {
    messaging_product: "whatsapp",
    to,
    type: "text",
    text: { preview_url: false, body: input.body.slice(0, 4096) }
  };
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ENV.whatsappAccessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8e3)
    });
    if (!response.ok) {
      console.warn(`[NALIA WhatsApp] Envoi \xE9chou\xE9 (HTTP ${response.status})`);
      return { status: "failed", configured: true, error: `HTTP_${response.status}` };
    }
    return { status: "sent_whatsapp", configured: true };
  } catch (error) {
    console.warn(`[NALIA WhatsApp] Erreur r\xE9seau (${safeDbErrorCode(error)})`);
    return { status: "failed", configured: true, error: "NETWORK_ERROR" };
  }
}
async function persistReminderState(record) {
  remindersByRef.set(record.reference, record);
  const db = await getDb();
  if (!db) return;
  try {
    await db.update(bookingReminders).set({
      status: record.status,
      pushSentAt: record.pushSentAt ? new Date(record.pushSentAt) : null,
      whatsappSentAt: record.whatsappSentAt ? new Date(record.whatsappSentAt) : null,
      whatsappError: record.whatsappError ? record.whatsappError.slice(0, 120) : null,
      updatedAt: new Date(record.updatedAt)
    }).where(eq3(bookingReminders.reference, record.reference));
  } catch (error) {
    warnDbFallback("persistReminderState", error);
  }
}
async function scheduleBookingReminder(input) {
  const currentPolicy = await loadReminderPolicy();
  const ref = input.reference.trim().toUpperCase().slice(0, 32);
  const startsDate = input.startsAt instanceof Date ? input.startsAt : new Date(input.startsAt);
  const startsMs = Number.isNaN(startsDate.getTime()) ? Date.now() : startsDate.getTime();
  const minutesBefore = typeof input.minutesBefore === "number" && allowedMinutes.has(input.minutesBefore) ? input.minutesBefore : currentPolicy.minutesBefore;
  const channel = input.channel === "push" || input.channel === "whatsapp" || input.channel === "both" ? input.channel : currentPolicy.channel;
  const whatsappOptIn = input.whatsappOptIn !== false;
  const scheduledForDate = new Date(startsMs - minutesBefore * 6e4);
  const now = /* @__PURE__ */ new Date();
  const record = {
    reference: ref,
    salonCode: input.salonCode.trim().toUpperCase().slice(0, 32),
    salonName: input.salonName.trim().slice(0, 160),
    serviceName: input.serviceName.trim().slice(0, 160),
    clientName: input.clientName.trim().slice(0, 160),
    clientPhone: input.clientPhone.trim().slice(0, 32),
    startsAt: new Date(startsMs).toISOString(),
    minutesBefore,
    channel,
    whatsappOptIn,
    status: "scheduled",
    scheduledFor: scheduledForDate.toISOString(),
    updatedAt: now.toISOString()
  };
  const db = await getDb();
  if (db) {
    try {
      const existingRows = await db.select().from(bookingReminders).where(eq3(bookingReminders.reference, ref)).limit(1);
      const existing2 = existingRows[0];
      if (existing2 && existing2.status !== "scheduled" && existing2.status !== "cancelled") {
        const mapped = rowToReminder(existing2);
        remindersByRef.set(ref, mapped);
        return mapped;
      }
      if (existing2) {
        const updatedRows = await db.update(bookingReminders).set({
          salonCode: record.salonCode,
          salonName: record.salonName,
          serviceName: record.serviceName,
          clientName: record.clientName,
          clientPhone: record.clientPhone,
          startsAt: new Date(startsMs),
          minutesBefore: record.minutesBefore,
          channel: record.channel,
          whatsappOptIn: record.whatsappOptIn,
          status: "scheduled",
          scheduledFor: scheduledForDate,
          updatedAt: now
        }).where(eq3(bookingReminders.reference, ref)).returning();
        const saved2 = updatedRows[0] ? rowToReminder(updatedRows[0]) : record;
        remindersByRef.set(ref, saved2);
        return saved2;
      }
      const insertedRows = await db.insert(bookingReminders).values({
        reference: record.reference,
        salonCode: record.salonCode,
        salonName: record.salonName,
        serviceName: record.serviceName,
        clientName: record.clientName,
        clientPhone: record.clientPhone,
        startsAt: new Date(startsMs),
        minutesBefore: record.minutesBefore,
        channel: record.channel,
        whatsappOptIn: record.whatsappOptIn,
        status: "scheduled",
        scheduledFor: scheduledForDate,
        updatedAt: now
      }).returning();
      const saved = insertedRows[0] ? rowToReminder(insertedRows[0]) : record;
      remindersByRef.set(ref, saved);
      return saved;
    } catch (error) {
      warnDbFallback("scheduleBookingReminder", error);
    }
  }
  const existing = remindersByRef.get(ref);
  if (existing && existing.status !== "scheduled" && existing.status !== "cancelled") {
    return existing;
  }
  remindersByRef.set(ref, record);
  return record;
}
async function cancelBookingReminder(reference) {
  const ref = reference.trim().toUpperCase().slice(0, 32);
  const now = /* @__PURE__ */ new Date();
  const db = await getDb();
  if (db) {
    try {
      await db.update(bookingReminders).set({ status: "cancelled", updatedAt: now }).where(eq3(bookingReminders.reference, ref));
    } catch (error) {
      warnDbFallback("cancelBookingReminder", error);
    }
  }
  const existing = remindersByRef.get(ref);
  if (existing) {
    existing.status = "cancelled";
    existing.updatedAt = now.toISOString();
  }
}
function attachWhatsAppUrl(item) {
  return {
    ...item,
    whatsappUrl: buildWhatsAppDeepLink({
      clientPhone: item.clientPhone,
      clientName: item.clientName,
      salonName: item.salonName,
      serviceName: item.serviceName,
      startsAtIso: item.startsAt,
      reference: item.reference,
      minutesBefore: item.minutesBefore
    })
  };
}
async function listScheduledReminders() {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select().from(bookingReminders).orderBy(asc(bookingReminders.startsAt)).limit(300);
      return rows.map(rowToReminder).map(attachWhatsAppUrl);
    } catch (error) {
      warnDbFallback("listScheduledReminders", error);
    }
  }
  return Array.from(remindersByRef.values()).sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(attachWhatsAppUrl);
}
async function dispatchReminder(record) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const textBody = buildWhatsAppReminderText({
    clientName: record.clientName,
    salonName: record.salonName,
    serviceName: record.serviceName,
    startsAtIso: record.startsAt,
    reference: record.reference,
    minutesBefore: record.minutesBefore
  });
  const shortDelay = record.minutesBefore < 60 ? `${record.minutesBefore} min` : `${Math.round(record.minutesBefore / 60)} h`;
  let pushOk = false;
  let waStatus = "skipped";
  if (record.channel === "push" || record.channel === "both") {
    await createBroadcastNotification(
      {
        title: `Rappel RDV (${shortDelay}) \xB7 ${record.salonName}`,
        body: `${record.clientName}, votre rendez-vous \xAB ${record.serviceName} \xBB commence dans ${shortDelay} (r\xE9f. ${record.reference}).`,
        audience: "clients",
        salonCode: record.salonCode,
        kind: "booking_reminder",
        targetUrl: `/ticket/${encodeURIComponent(record.reference)}`
      },
      { targetClientPhone: record.clientPhone, awaitWebPush: true }
    );
    record.pushSentAt = nowIso;
    pushOk = true;
  }
  if ((record.channel === "whatsapp" || record.channel === "both") && record.whatsappOptIn) {
    const dt = new Date(record.startsAt);
    const timeLabel = Number.isNaN(dt.getTime()) ? "" : dt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Dakar" });
    const res = await sendWhatsAppCloudMessage({
      toPhone: record.clientPhone,
      body: textBody,
      templateParams: [record.clientName, record.salonName, record.serviceName, timeLabel, record.reference]
    });
    waStatus = res.status;
    if (res.status === "sent_whatsapp") {
      record.whatsappSentAt = nowIso;
      record.whatsappError = void 0;
    } else if (res.status === "failed") {
      record.whatsappError = res.error;
    }
  }
  if (pushOk && waStatus === "sent_whatsapp") {
    record.status = "sent_both";
  } else if (waStatus === "sent_whatsapp") {
    record.status = "sent_whatsapp";
  } else if (waStatus === "pending_manual") {
    record.status = "pending_manual";
  } else if (waStatus === "failed") {
    record.status = pushOk ? "sent_push" : "failed";
  } else if (pushOk) {
    record.status = "sent_push";
  }
  record.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  await persistReminderState(record);
  return record;
}
async function dispatchReminderByReference(reference) {
  const ref = reference.trim().toUpperCase().slice(0, 32);
  let record;
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select().from(bookingReminders).where(eq3(bookingReminders.reference, ref)).limit(1);
      if (rows[0]) {
        record = rowToReminder(rows[0]);
      } else {
        return null;
      }
    } catch (error) {
      warnDbFallback("dispatchReminderByReference", error);
    }
  }
  if (!record) {
    record = remindersByRef.get(ref);
  }
  if (!record || record.status === "cancelled") return null;
  return dispatchReminder(record);
}
async function runDueRemindersTick() {
  const currentPolicy = await loadReminderPolicy();
  if (!currentPolicy.autoEnabled) return 0;
  const now = /* @__PURE__ */ new Date();
  const nowMs = now.getTime();
  let processed = 0;
  const db = await getDb();
  if (db) {
    try {
      const dueRows = await db.select().from(bookingReminders).where(and2(eq3(bookingReminders.status, "scheduled"), lte(bookingReminders.scheduledFor, now))).orderBy(asc(bookingReminders.scheduledFor)).limit(50);
      for (const row of dueRows) {
        const startsMs = row.startsAt.getTime();
        if (nowMs > startsMs + 30 * 6e4) {
          await db.update(bookingReminders).set({ status: "cancelled", updatedAt: now }).where(and2(eq3(bookingReminders.reference, row.reference), eq3(bookingReminders.status, "scheduled")));
          continue;
        }
        const claimed = await db.update(bookingReminders).set({ status: "sent_push", updatedAt: now }).where(and2(eq3(bookingReminders.reference, row.reference), eq3(bookingReminders.status, "scheduled"))).returning();
        if (!claimed[0]) continue;
        await dispatchReminder(rowToReminder(claimed[0]));
        processed += 1;
      }
      return processed;
    } catch (error) {
      warnDbFallback("runDueRemindersTick", error);
    }
  }
  for (const record of remindersByRef.values()) {
    if (record.status !== "scheduled") continue;
    const dueMs = new Date(record.scheduledFor).getTime();
    const startsMs = new Date(record.startsAt).getTime();
    if (Number.isNaN(dueMs) || Number.isNaN(startsMs)) continue;
    if (nowMs > startsMs + 30 * 6e4) {
      record.status = "cancelled";
      record.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      continue;
    }
    if (nowMs >= dueMs) {
      record.status = "sent_push";
      await dispatchReminder(record);
      processed += 1;
    }
  }
  return processed;
}
async function getNotificationCapabilities() {
  const currentPolicy = await loadReminderPolicy();
  const db = await getDb();
  return {
    realtimeStream: true,
    webPushConfigured: isWebPushConfigured(),
    vapidPublicKey: getVapidPublicKey(),
    whatsappAutoConfigured: ENV.isWhatsappConfigured,
    defaultMinutesBefore: currentPolicy.minutesBefore,
    policy: currentPolicy,
    persistentStorage: Boolean(db)
  };
}

// server/salonWorkspace.ts
import crypto3 from "node:crypto";
import { and as and3, asc as asc2, eq as eq4, inArray } from "drizzle-orm";
var MAX_IMAGE_URL_LENGTH = 7e5;
var DEFAULT_DAYS = [1, 2, 3, 4, 5, 6];
var DEFAULT_SLOTS = ["09:00", "09:45", "10:30", "11:15", "13:00", "14:30"];
var VALID_ROLES = /* @__PURE__ */ new Set(["Planning", "Accueil", "Client\xE8le", "Catalogue"]);
function sanitizeImageUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LENGTH) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) {
    return trimmed;
  }
  if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}
function parseJsonStringArray(raw, fallback = []) {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    return parsed.filter((item) => typeof item === "string").map((s) => s.trim()).filter(Boolean).slice(0, 60);
  } catch {
    return fallback;
  }
}
function parseJsonDays(raw) {
  if (!raw) return [...DEFAULT_DAYS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_DAYS];
    return [...new Set(parsed.filter((d) => typeof d === "number" && d >= 0 && d <= 6))].sort();
  } catch {
    return [...DEFAULT_DAYS];
  }
}
function normalizeRole(raw) {
  return VALID_ROLES.has(raw) ? raw : "Planning";
}
function makeShortId(prefix) {
  return `${prefix}-${crypto3.randomBytes(5).toString("hex")}`;
}
function isMissingSchemaError(error) {
  const code = safeDbErrorCode(error);
  return code === "42P01" || code === "42703";
}
var memLogoBySalon = /* @__PURE__ */ new Map();
var memCategoriesBySalon = /* @__PURE__ */ new Map();
var memPhotosBySalon = /* @__PURE__ */ new Map();
var memStaffBySalon = /* @__PURE__ */ new Map();
var memBlockedBySalon = /* @__PURE__ */ new Map();
function emptyBundle() {
  return {
    logoUrl: void 0,
    portfolioCategories: [],
    portfolioPhotos: [],
    staff: [],
    blockedRanges: []
  };
}
function toPublicStaff(list) {
  return list.map(({ id, name, role, availableDays, availableSlots }) => ({
    id,
    name,
    role,
    availableDays,
    availableSlots
  }));
}
async function loadWorkspaceMapForSalons(salonIds) {
  const result = /* @__PURE__ */ new Map();
  const uniqueIds = [...new Set(salonIds.filter((id) => Number.isFinite(id) && id > 0))];
  for (const id of uniqueIds) result.set(id, emptyBundle());
  if (uniqueIds.length === 0) return result;
  const db = await getDb();
  if (!db) {
    for (const id of uniqueIds) {
      result.set(id, {
        logoUrl: memLogoBySalon.get(id) ?? void 0,
        portfolioCategories: [...memCategoriesBySalon.get(id) ?? []],
        portfolioPhotos: [...memPhotosBySalon.get(id) ?? []],
        staff: [...memStaffBySalon.get(id) ?? []],
        blockedRanges: [...memBlockedBySalon.get(id) ?? []]
      });
    }
    return result;
  }
  try {
    const [metaRows, photoRows, staffRows, blockedRows] = await Promise.all([
      db.select({
        id: salons.id,
        logoUrl: salons.logoUrl,
        portfolioCategories: salons.portfolioCategories
      }).from(salons).where(inArray(salons.id, uniqueIds)),
      db.select().from(salonPortfolioPhotos).where(inArray(salonPortfolioPhotos.salonId, uniqueIds)).orderBy(asc2(salonPortfolioPhotos.createdAt)),
      db.select().from(salonStaff).where(inArray(salonStaff.salonId, uniqueIds)).orderBy(asc2(salonStaff.createdAt)),
      db.select().from(salonBlockedRanges).where(inArray(salonBlockedRanges.salonId, uniqueIds)).orderBy(asc2(salonBlockedRanges.date), asc2(salonBlockedRanges.startTime))
    ]);
    for (const meta of metaRows) {
      const bundle = result.get(meta.id);
      if (!bundle) continue;
      bundle.logoUrl = sanitizeImageUrl(meta.logoUrl) ?? void 0;
      bundle.portfolioCategories = parseJsonStringArray(meta.portfolioCategories, []);
    }
    for (const photo of photoRows) {
      const bundle = result.get(photo.salonId);
      const safeUrl = sanitizeImageUrl(photo.imageUrl);
      if (!bundle || !safeUrl) continue;
      bundle.portfolioPhotos.push({
        id: photo.id,
        title: photo.title,
        category: photo.category,
        serviceType: photo.serviceType === "maquillage" ? "maquillage" : "coiffure",
        linkedServiceId: photo.linkedServiceId ? String(photo.linkedServiceId) : void 0,
        imageUrl: safeUrl,
        durationMinutes: photo.durationMinutes
      });
    }
    for (const member of staffRows) {
      const bundle = result.get(member.salonId);
      if (!bundle) continue;
      bundle.staff.push({
        id: member.id,
        name: member.name,
        email: member.email ?? "",
        phone: member.phone ?? "",
        role: normalizeRole(member.role),
        pinHash: member.pinHash ?? void 0,
        availableDays: parseJsonDays(member.availableDays),
        availableSlots: parseJsonStringArray(member.availableSlots, [...DEFAULT_SLOTS])
      });
    }
    for (const range of blockedRows) {
      const bundle = result.get(range.salonId);
      if (!bundle) continue;
      bundle.blockedRanges.push({
        id: range.id,
        managerName: range.managerName,
        date: range.date,
        startTime: range.startTime,
        endTime: range.endTime,
        reason: range.reason ?? void 0
      });
    }
  } catch (error) {
    if (isMissingSchemaError(error)) {
      console.warn(
        "[NALIA Workspace] Migration 0006 non appliqu\xE9e : les champs logo/galerie/\xE9quipe/blocages restent temporairement vides."
      );
      return result;
    }
    throw error;
  }
  return result;
}
async function saveSalonLogo(salonId, rawLogoUrl) {
  const safeLogo = rawLogoUrl ? sanitizeImageUrl(rawLogoUrl) : null;
  if (rawLogoUrl && !safeLogo) throw new Error("INVALID_IMAGE");
  const db = await getDb();
  if (!db) {
    memLogoBySalon.set(salonId, safeLogo);
    return { logoUrl: safeLogo ?? void 0 };
  }
  await db.update(salons).set({ logoUrl: safeLogo, updatedAt: /* @__PURE__ */ new Date() }).where(eq4(salons.id, salonId));
  return { logoUrl: safeLogo ?? void 0 };
}
async function saveSalonPortfolioCategories(salonId, categories) {
  const cleaned = [...new Set(categories.map((c) => c.trim().replace(/\s+/g, " ")).filter(Boolean))].slice(0, 40);
  const db = await getDb();
  if (!db) {
    memCategoriesBySalon.set(salonId, cleaned);
    return { portfolioCategories: cleaned };
  }
  await db.update(salons).set({ portfolioCategories: JSON.stringify(cleaned), updatedAt: /* @__PURE__ */ new Date() }).where(eq4(salons.id, salonId));
  return { portfolioCategories: cleaned };
}
async function addSalonPortfolioPhoto(salonId, input) {
  const safeUrl = sanitizeImageUrl(input.imageUrl);
  if (!safeUrl) throw new Error("INVALID_IMAGE");
  const photo = {
    id: (input.id?.trim() || makeShortId("photo")).slice(0, 64),
    title: input.title.trim().slice(0, 160),
    category: input.category.trim().slice(0, 80) || "Coiffure",
    serviceType: input.serviceType === "maquillage" ? "maquillage" : "coiffure",
    linkedServiceId: input.linkedServiceId ? String(input.linkedServiceId) : void 0,
    imageUrl: safeUrl,
    durationMinutes: Math.max(15, Math.min(720, Math.round(input.durationMinutes)))
  };
  const db = await getDb();
  if (!db) {
    const existing = memPhotosBySalon.get(salonId) ?? [];
    memPhotosBySalon.set(salonId, [...existing, photo]);
    const cats = memCategoriesBySalon.get(salonId) ?? [];
    if (!cats.includes(photo.category)) {
      memCategoriesBySalon.set(salonId, [...cats, photo.category]);
    }
    return photo;
  }
  await db.insert(salonPortfolioPhotos).values({
    id: photo.id,
    salonId,
    title: photo.title,
    category: photo.category,
    serviceType: photo.serviceType,
    linkedServiceId: input.linkedServiceId ?? null,
    imageUrl: photo.imageUrl,
    durationMinutes: photo.durationMinutes
  });
  const row = await db.select({ portfolioCategories: salons.portfolioCategories }).from(salons).where(eq4(salons.id, salonId)).limit(1);
  const currentCats = parseJsonStringArray(row[0]?.portfolioCategories, []);
  if (!currentCats.includes(photo.category)) {
    await db.update(salons).set({ portfolioCategories: JSON.stringify([...currentCats, photo.category]), updatedAt: /* @__PURE__ */ new Date() }).where(eq4(salons.id, salonId));
  }
  return photo;
}
async function updateSalonPortfolioPhotoDuration(salonId, photoId, durationMinutes) {
  const safeDuration = Math.max(15, Math.min(720, Math.round(durationMinutes)));
  const db = await getDb();
  if (!db) {
    const list = memPhotosBySalon.get(salonId) ?? [];
    memPhotosBySalon.set(
      salonId,
      list.map((p) => p.id === photoId ? { ...p, durationMinutes: safeDuration } : p)
    );
    return { success: true };
  }
  await db.update(salonPortfolioPhotos).set({ durationMinutes: safeDuration }).where(and3(eq4(salonPortfolioPhotos.id, photoId), eq4(salonPortfolioPhotos.salonId, salonId)));
  return { success: true };
}
async function deleteSalonPortfolioPhoto(salonId, photoId) {
  const db = await getDb();
  if (!db) {
    const list = memPhotosBySalon.get(salonId) ?? [];
    memPhotosBySalon.set(salonId, list.filter((p) => p.id !== photoId));
    return { success: true };
  }
  await db.delete(salonPortfolioPhotos).where(and3(eq4(salonPortfolioPhotos.id, photoId), eq4(salonPortfolioPhotos.salonId, salonId)));
  return { success: true };
}
async function upsertSalonStaffMember(salonId, input) {
  const id = (input.id?.trim() || makeShortId("m")).slice(0, 64);
  const days = input.availableDays ? [...new Set(input.availableDays.filter((d) => d >= 0 && d <= 6))].sort() : [...DEFAULT_DAYS];
  const slots = input.availableSlots ? [...new Set(input.availableSlots.filter((s) => /^\d{2}:\d{2}$/.test(s)))].sort() : [...DEFAULT_SLOTS];
  const member = {
    id,
    name: input.name.trim().slice(0, 120),
    email: (input.email ?? "").trim().slice(0, 320),
    phone: (input.phone ?? "").trim().slice(0, 32),
    role: normalizeRole(input.role),
    pinHash: input.pinHash,
    availableDays: days,
    availableSlots: slots
  };
  const db = await getDb();
  if (!db) {
    const existing2 = memStaffBySalon.get(salonId) ?? [];
    const idx = existing2.findIndex((item) => item.id === member.id);
    if (idx >= 0) {
      const merged = {
        ...existing2[idx],
        ...member,
        pinHash: member.pinHash ?? existing2[idx].pinHash
      };
      const next = [...existing2];
      next[idx] = merged;
      memStaffBySalon.set(salonId, next);
      return merged;
    }
    memStaffBySalon.set(salonId, [...existing2, member]);
    return member;
  }
  const existing = await db.select().from(salonStaff).where(and3(eq4(salonStaff.id, member.id), eq4(salonStaff.salonId, salonId))).limit(1);
  if (existing[0]) {
    await db.update(salonStaff).set({
      name: member.name,
      email: member.email || null,
      phone: member.phone || null,
      role: member.role,
      pinHash: member.pinHash ?? existing[0].pinHash,
      availableDays: JSON.stringify(member.availableDays),
      availableSlots: JSON.stringify(member.availableSlots),
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and3(eq4(salonStaff.id, member.id), eq4(salonStaff.salonId, salonId)));
    return {
      ...member,
      pinHash: member.pinHash ?? existing[0].pinHash ?? void 0
    };
  }
  await db.insert(salonStaff).values({
    id: member.id,
    salonId,
    name: member.name,
    email: member.email || null,
    phone: member.phone || null,
    role: member.role,
    pinHash: member.pinHash ?? null,
    availableDays: JSON.stringify(member.availableDays),
    availableSlots: JSON.stringify(member.availableSlots)
  });
  return member;
}
async function updateSalonStaffPatch(salonId, staffId, patch) {
  const db = await getDb();
  if (!db) {
    const list = memStaffBySalon.get(salonId) ?? [];
    memStaffBySalon.set(
      salonId,
      list.map(
        (m) => m.id !== staffId ? m : {
          ...m,
          role: patch.role ? normalizeRole(patch.role) : m.role,
          pinHash: patch.pinHash ?? m.pinHash,
          availableDays: patch.availableDays ?? m.availableDays,
          availableSlots: patch.availableSlots ?? m.availableSlots
        }
      )
    );
    return { success: true };
  }
  const updateSet = { updatedAt: /* @__PURE__ */ new Date() };
  if (patch.role) updateSet.role = normalizeRole(patch.role);
  if (patch.pinHash) updateSet.pinHash = patch.pinHash;
  if (patch.availableDays) {
    updateSet.availableDays = JSON.stringify(
      [...new Set(patch.availableDays.filter((d) => d >= 0 && d <= 6))].sort()
    );
  }
  if (patch.availableSlots) {
    updateSet.availableSlots = JSON.stringify(
      [...new Set(patch.availableSlots.filter((s) => /^\d{2}:\d{2}$/.test(s)))].sort()
    );
  }
  await db.update(salonStaff).set(updateSet).where(and3(eq4(salonStaff.id, staffId), eq4(salonStaff.salonId, salonId)));
  return { success: true };
}
async function deleteSalonStaffMember(salonId, staffId) {
  const db = await getDb();
  if (!db) {
    const list = memStaffBySalon.get(salonId) ?? [];
    memStaffBySalon.set(salonId, list.filter((m) => m.id !== staffId));
    return { success: true };
  }
  await db.delete(salonStaff).where(and3(eq4(salonStaff.id, staffId), eq4(salonStaff.salonId, salonId)));
  return { success: true };
}
async function addSalonBlockedRange(salonId, input) {
  const range = {
    id: (input.id?.trim() || makeShortId("blk")).slice(0, 64),
    managerName: input.managerName.trim().slice(0, 120) || "all",
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    reason: input.reason?.trim().slice(0, 240) || void 0
  };
  const db = await getDb();
  if (!db) {
    const list = memBlockedBySalon.get(salonId) ?? [];
    memBlockedBySalon.set(salonId, [...list, range]);
    return range;
  }
  await db.insert(salonBlockedRanges).values({
    id: range.id,
    salonId,
    managerName: range.managerName,
    date: range.date,
    startTime: range.startTime,
    endTime: range.endTime,
    reason: range.reason ?? null
  });
  return range;
}
async function deleteSalonBlockedRange(salonId, rangeId) {
  const db = await getDb();
  if (!db) {
    const list = memBlockedBySalon.get(salonId) ?? [];
    memBlockedBySalon.set(salonId, list.filter((r) => r.id !== rangeId));
    return { success: true };
  }
  await db.delete(salonBlockedRanges).where(and3(eq4(salonBlockedRanges.id, rangeId), eq4(salonBlockedRanges.salonId, salonId)));
  return { success: true };
}
var memServicePhotoById = /* @__PURE__ */ new Map();
async function loadServicePhotosMap(salonIds) {
  const result = /* @__PURE__ */ new Map();
  const uniqueIds = [...new Set(salonIds.filter((id) => Number.isFinite(id) && id > 0))];
  if (uniqueIds.length === 0) return result;
  const db = await getDb();
  if (!db) {
    for (const [id, url] of memServicePhotoById.entries()) {
      if (url) result.set(id, url);
    }
    return result;
  }
  try {
    const rows = await db.select({ id: services.id, photoUrl: services.photoUrl }).from(services).where(inArray(services.salonId, uniqueIds));
    for (const row of rows) {
      const safeUrl = sanitizeImageUrl(row.photoUrl);
      if (safeUrl) result.set(row.id, safeUrl);
    }
  } catch (error) {
    if (isMissingSchemaError(error)) return result;
    throw error;
  }
  return result;
}
async function saveServicePhoto(salonId, serviceId, rawPhotoUrl) {
  const safeUrl = rawPhotoUrl ? sanitizeImageUrl(rawPhotoUrl) : null;
  if (rawPhotoUrl && !safeUrl) throw new Error("INVALID_IMAGE");
  const db = await getDb();
  if (!db) {
    memServicePhotoById.set(serviceId, safeUrl);
    return { photoUrl: safeUrl ?? void 0 };
  }
  await db.update(services).set({ photoUrl: safeUrl, updatedAt: /* @__PURE__ */ new Date() }).where(and3(eq4(services.id, serviceId), eq4(services.salonId, salonId)));
  return { photoUrl: safeUrl ?? void 0 };
}
async function getSalonPortfolioPhotoForBooking(salonId, photoId) {
  const cleanId = photoId.trim();
  if (!cleanId) return null;
  const db = await getDb();
  if (!db) {
    const photo2 = (memPhotosBySalon.get(salonId) ?? []).find((p) => p.id === cleanId);
    if (!photo2) return null;
    const parsedLinked = photo2.linkedServiceId && /^\d+$/.test(photo2.linkedServiceId) ? Number(photo2.linkedServiceId) : void 0;
    return {
      id: photo2.id,
      title: photo2.title,
      durationMinutes: Math.max(15, Math.min(720, Math.round(photo2.durationMinutes))),
      linkedServiceId: parsedLinked
    };
  }
  const rows = await db.select({
    id: salonPortfolioPhotos.id,
    title: salonPortfolioPhotos.title,
    durationMinutes: salonPortfolioPhotos.durationMinutes,
    linkedServiceId: salonPortfolioPhotos.linkedServiceId
  }).from(salonPortfolioPhotos).where(and3(eq4(salonPortfolioPhotos.id, cleanId), eq4(salonPortfolioPhotos.salonId, salonId))).limit(1);
  const photo = rows[0];
  if (!photo) return null;
  return {
    id: photo.id,
    title: photo.title,
    durationMinutes: Math.max(15, Math.min(720, Math.round(photo.durationMinutes))),
    linkedServiceId: photo.linkedServiceId ?? void 0
  };
}
function getInMemorySalonStaff(salonId) {
  return [...memStaffBySalon.get(salonId) ?? []];
}
async function ensureInMemoryDefaultStaff(salonId, fallbackName = "\xC9quipe principale") {
  const existing = memStaffBySalon.get(salonId) ?? [];
  if (existing[0]) return existing[0];
  const created = {
    id: `principal-${salonId}`,
    name: fallbackName.trim().slice(0, 120) || "\xC9quipe principale",
    email: "",
    phone: "",
    role: "Planning",
    availableDays: [...DEFAULT_DAYS],
    availableSlots: [...DEFAULT_SLOTS]
  };
  memStaffBySalon.set(salonId, [created]);
  return created;
}

// server/booking.ts
function isOverlapExclusionError(error) {
  return safeDbErrorCode(error) === "23P01";
}
function getDakarWeekday(date) {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Dakar",
    weekday: "short"
  }).format(date);
  const map = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6
  };
  return map[formatted] ?? date.getUTCDay();
}
function normalizePhone(value) {
  return value.replace(/[^\d+]/g, "").replace(/^00/, "+");
}
function makeReference() {
  return `NL-${crypto4.randomBytes(5).toString("hex").toUpperCase()}`;
}
function makeToken() {
  return crypto4.randomBytes(32).toString("base64url");
}
function hashToken(value) {
  return crypto4.createHash("sha256").update(value).digest("hex");
}
function timingSafeHashEquals(a, b) {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto4.timingSafeEqual(bufA, bufB);
}
function isSlotOverlapping(startA, endA, startB, endB) {
  return startA.getTime() < endB.getTime() && endA.getTime() > startB.getTime();
}
var mockSalons = [];
var mockServices = [];
var mockClients = [];
var mockBookings = [];
var nextMockSalonId = 1;
var nextMockServiceId = 1;
var nextMockClientId = 1;
var nextMockBookingId = 1;
function makeSalonCode() {
  return `NL-${crypto4.randomBytes(3).toString("hex").toUpperCase()}`;
}
function filterNotificationsForViewer(list, viewer) {
  if (viewer?.role === "admin") return list;
  const isAdminUrl = (url) => Boolean(url && url.startsWith("/#admin"));
  if (!viewer) {
    return list.filter(
      (item) => item.kind === "announcement" && (item.audience === "all" || item.audience === "clients") && !isAdminUrl(item.targetUrl)
    );
  }
  const ownedSet = viewer.ownedSalonCodes ? new Set(viewer.ownedSalonCodes.map((c) => c.toUpperCase())) : null;
  const matchesSalon = (salonCode) => {
    if (!salonCode) return true;
    if (!ownedSet) return true;
    return ownedSet.has(salonCode.toUpperCase());
  };
  return list.filter((item) => {
    if (isAdminUrl(item.targetUrl)) return false;
    if (item.kind === "announcement") {
      if (viewer.accountType === "salon") {
        return item.audience === "all" || item.audience === "salons" || item.audience === "salon" && matchesSalon(item.salonCode);
      }
      return item.audience === "all" || item.audience === "clients";
    }
    if (item.kind === "booking_reminder" && viewer.accountType === "salon") {
      return item.audience === "salon" && matchesSalon(item.salonCode);
    }
    return false;
  });
}
function listMockNotifications() {
  return listBroadcastNotifications();
}
function pushInAppNotification(input, options) {
  return createBroadcastNotification(input, options);
}
var TRIAL_DURATION_DAYS = 30;
function computeTrialInfo(createdAt, plan) {
  const start = createdAt instanceof Date ? createdAt : new Date(createdAt);
  const startMs = Number.isNaN(start.getTime()) ? Date.now() : start.getTime();
  const ends = new Date(startMs + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1e3);
  const remainingMs = ends.getTime() - Date.now();
  const trialDaysRemaining = Math.max(0, Math.ceil(remainingMs / (24 * 60 * 60 * 1e3)));
  return {
    trialEndsAt: ends.toISOString(),
    trialActive: plan === "free" && remainingMs > 0,
    trialDaysRemaining: plan === "free" ? trialDaysRemaining : 0
  };
}
async function listAllSalonsForAdmin() {
  const db = await getDb();
  if (!db) {
    return [...mockSalons].reverse().map((salon) => {
      const createdAt = salon.createdAt ?? /* @__PURE__ */ new Date();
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
        submittedAt: createdAt.toISOString().slice(0, 10),
        ...computeTrialInfo(createdAt, salon.plan),
        services: mockServices.filter((service) => service.salonId === salon.id).map((service) => ({
          id: service.id,
          name: service.name,
          description: service.description ?? "",
          category: service.category,
          duration: service.durationMinutes,
          price: service.priceXof,
          active: service.active
        }))
      };
    });
  }
  const allSalons = await db.select({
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
    createdAt: salons.createdAt
  }).from(salons).orderBy(desc2(salons.createdAt));
  const allServices = await db.select({
    id: services.id,
    salonId: services.salonId,
    name: services.name,
    description: services.description,
    category: services.category,
    durationMinutes: services.durationMinutes,
    priceXof: services.priceXof,
    active: services.active
  }).from(services);
  return allSalons.map((salon) => ({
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
    submittedAt: salon.createdAt.toISOString().slice(0, 10),
    ...computeTrialInfo(salon.createdAt, salon.plan),
    services: allServices.filter((service) => service.salonId === salon.id).map((service) => ({
      id: service.id,
      name: service.name,
      description: service.description ?? "",
      category: service.category,
      duration: service.durationMinutes,
      price: service.priceXof,
      active: service.active
    }))
  }));
}
var PLAN_PRICE_XOF = {
  free: 0,
  monthly: 4900,
  annual: 39900
};
var PLAN_LABEL_FR = {
  free: "1 mois gratuit d\u2019essai",
  monthly: "Mensuel (4 900 FCFA/mois)",
  annual: "Annuel (39 900 FCFA/an)"
};
async function listAllBookingsForAdmin() {
  const db = await getDb();
  if (!db) {
    return [...mockBookings].sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime()).slice(0, 500).map((booking) => {
      const salon = mockSalons.find((item) => item.id === booking.salonId);
      const service = mockServices.find((item) => item.id === booking.serviceId);
      const client = mockClients.find((item) => item.id === booking.clientId);
      const isoStart = booking.startsAt.toISOString();
      return {
        id: booking.id,
        reference: booking.reference,
        salonId: booking.salonId,
        salonCode: salon?.publicCode ?? "\u2014",
        salonName: salon?.name ?? "Salon supprim\xE9",
        serviceName: service?.name ?? "Prestation",
        durationMinutes: Math.max(
          15,
          Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 6e4)
        ),
        priceXof: booking.priceXof,
        staffId: booking.staffId,
        stylist: booking.stylist || "\xC9quipe principale",
        startsAt: isoStart,
        endsAt: booking.endsAt.toISOString(),
        date: isoStart.slice(0, 10),
        time: isoStart.slice(11, 16),
        clientName: client?.name ?? "Cliente",
        clientPhone: client?.phone ?? "",
        status: booking.status,
        checkedInAt: null,
        createdAt: isoStart
      };
    });
  }
  const rows = await db.select({
    booking: bookings,
    salon: {
      id: salons.id,
      publicCode: salons.publicCode,
      name: salons.name
    },
    service: {
      name: services.name
    },
    staff: {
      id: salonStaff.id,
      name: salonStaff.name
    },
    client: clients
  }).from(bookings).innerJoin(salons, eq5(bookings.salonId, salons.id)).innerJoin(services, eq5(bookings.serviceId, services.id)).innerJoin(clients, eq5(bookings.clientId, clients.id)).leftJoin(salonStaff, eq5(bookings.staffId, salonStaff.id)).orderBy(desc2(bookings.startsAt)).limit(500);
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
        Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 6e4)
      ),
      priceXof: booking.priceXof,
      staffId: booking.staffId,
      stylist: staff?.name || "\xC9quipe principale",
      startsAt: isoStart,
      endsAt: booking.endsAt.toISOString(),
      date: isoStart.slice(0, 10),
      time: isoStart.slice(11, 16),
      clientName: client.name,
      clientPhone: client.phone,
      status: booking.status,
      checkedInAt: booking.checkedInAt ? booking.checkedInAt.toISOString() : null,
      createdAt: booking.createdAt.toISOString()
    };
  });
}
async function listSubscriptionPaymentsForAdmin() {
  const db = await getDb();
  if (!db) {
    return [...mockSalons].filter((salon) => salon.plan !== "free").sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)).map((salon) => {
      const created = (salon.createdAt ?? /* @__PURE__ */ new Date()).toISOString();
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
        status: salon.status === "approved" ? "validated" : salon.status === "pending" ? "pending" : "failed",
        paidAt: created,
        submittedAt: created
      };
    });
  }
  const allSalons = await db.select({
    id: salons.id,
    publicCode: salons.publicCode,
    name: salons.name,
    city: salons.city,
    phone: salons.phone,
    plan: salons.plan,
    status: salons.status,
    createdAt: salons.createdAt,
    updatedAt: salons.updatedAt
  }).from(salons).orderBy(desc2(salons.updatedAt));
  return allSalons.filter((salon) => salon.plan === "monthly" || salon.plan === "annual").map((salon) => {
    const plan = salon.plan;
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
      status: salon.status === "approved" ? "validated" : salon.status === "pending" ? "pending" : "failed",
      paidAt: (salon.status === "approved" ? salon.updatedAt : salon.createdAt).toISOString(),
      submittedAt: salon.createdAt.toISOString()
    };
  });
}
async function updateBookingStatusByAdmin(reference, status) {
  const cleanRef = reference.trim().toUpperCase();
  const db = await getDb();
  if (!db) {
    const booking = mockBookings.find((item) => item.reference.toUpperCase() === cleanRef);
    if (!booking) throw new Error("BOOKING_NOT_FOUND");
    booking.status = status;
    return { success: true, reference: booking.reference, status };
  }
  const updated = await db.update(bookings).set({
    status,
    checkedInAt: status === "checked_in" ? /* @__PURE__ */ new Date() : null,
    updatedAt: /* @__PURE__ */ new Date()
  }).where(eq5(bookings.reference, cleanRef)).returning({ reference: bookings.reference, status: bookings.status });
  if (!updated[0]) throw new Error("BOOKING_NOT_FOUND");
  return { success: true, reference: updated[0].reference, status: updated[0].status };
}
async function registerSalonInDb(input) {
  const cleanName = input.name.trim().slice(0, 160);
  const cleanCity = input.city.trim().slice(0, 100);
  const cleanAddress = input.address.trim().slice(0, 255);
  const cleanPhone = input.phone.trim().slice(0, 32);
  const cleanDescription = (input.description?.trim() || "Votre prochain rendez-vous, dans un espace pens\xE9 pour vous.").slice(0, 1e3);
  if (cleanName.length < 2) throw new Error("NAME_INVALID");
  if (cleanCity.length < 2) throw new Error("CITY_INVALID");
  const requestedPlan = input.plan;
  const db = await getDb();
  if (!db) {
    let publicCode3 = makeSalonCode();
    while (mockSalons.some((item) => item.publicCode === publicCode3)) {
      publicCode3 = makeSalonCode();
    }
    const createdAt = /* @__PURE__ */ new Date();
    const salon = {
      id: nextMockSalonId++,
      ownerUserId: input.ownerUserId,
      name: cleanName,
      publicCode: publicCode3,
      description: cleanDescription,
      city: cleanCity,
      address: cleanAddress,
      phone: cleanPhone,
      status: "approved",
      plan: "free",
      stylists: [],
      createdAt
    };
    mockSalons.push(salon);
    await ensureInMemoryDefaultStaff(salon.id, input.ownerName?.trim() || "\xC9quipe principale");
    const defaultService = {
      id: nextMockServiceId++,
      salonId: salon.id,
      name: "Coupe & coiffage",
      description: "Prestation personnalis\xE9e.",
      category: "coiffure",
      durationMinutes: 45,
      priceXof: 1e4,
      active: true
    };
    mockServices.push(defaultService);
    await pushInAppNotification({
      title: requestedPlan !== "free" ? `Nouveau salon \xB7 Demande forfait ${requestedPlan === "annual" ? "Annuel" : "Mensuel"}` : "Nouveau salon inscrit (essai 1 mois gratuit)",
      body: requestedPlan !== "free" ? `${cleanName} (${cleanCity} \xB7 ${publicCode3}) est actif en essai 1 mois gratuit et demande l\u2019activation du pack ${PLAN_LABEL_FR[requestedPlan]}.` : `${cleanName} (${cleanCity} \xB7 ${publicCode3}) est actif imm\xE9diatement avec 1 mois gratuit d\u2019essai.`,
      audience: "salons",
      salonCode: publicCode3,
      kind: "system",
      targetUrl: "/#admin"
    }).catch(() => void 0);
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
          active: defaultService.active
        }
      ]
    };
  }
  let resolvedOwnerId = null;
  const cleanOpenId = input.ownerOpenId?.trim().slice(0, 64);
  if (cleanOpenId) {
    const existingByOpenId = await db.select({ id: users.id, accountType: users.accountType }).from(users).where(eq5(users.openId, cleanOpenId)).limit(1);
    if (existingByOpenId[0]) {
      resolvedOwnerId = existingByOpenId[0].id;
      if (existingByOpenId[0].accountType !== "salon") {
        await db.update(users).set({ accountType: "salon", updatedAt: /* @__PURE__ */ new Date() }).where(eq5(users.id, resolvedOwnerId)).catch(() => void 0);
      }
    } else {
      const candidatePhone = (input.ownerPhone || cleanPhone || "").trim().slice(0, 32) || null;
      const baseValues = {
        openId: cleanOpenId,
        name: (input.ownerName?.trim() || cleanName).slice(0, 120),
        email: input.ownerEmail?.trim().slice(0, 320) || null,
        accountType: "salon",
        accountStatus: "active",
        loginMethod: (input.ownerLoginMethod?.trim() || "phone").slice(0, 64),
        role: "user",
        lastSignedIn: /* @__PURE__ */ new Date()
      };
      try {
        await db.insert(users).values({ ...baseValues, phone: candidatePhone }).onConflictDoNothing({ target: users.openId });
      } catch {
        await db.insert(users).values({ ...baseValues, phone: null }).onConflictDoNothing({ target: users.openId });
      }
      const createdByOpenId = await db.select({ id: users.id }).from(users).where(eq5(users.openId, cleanOpenId)).limit(1);
      resolvedOwnerId = createdByOpenId[0]?.id ?? null;
    }
  } else if (Number.isInteger(input.ownerUserId) && input.ownerUserId > 0) {
    const existingById = await db.select({ id: users.id }).from(users).where(eq5(users.id, input.ownerUserId)).limit(1);
    resolvedOwnerId = existingById[0]?.id ?? null;
  }
  if (!resolvedOwnerId) {
    throw new Error("OWNER_NOT_FOUND");
  }
  let publicCode2 = makeSalonCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await db.select({ id: salons.id }).from(salons).where(eq5(salons.publicCode, publicCode2)).limit(1);
    if (!existing.length) break;
    publicCode2 = makeSalonCode();
  }
  const created = await db.transaction(async (tx) => {
    const insertedSalons = await tx.insert(salons).values({
      ownerUserId: resolvedOwnerId,
      name: cleanName,
      publicCode: publicCode2,
      description: cleanDescription,
      city: cleanCity,
      address: cleanAddress || null,
      phone: cleanPhone || null,
      // Membership is auto-approved so QR code works immediately across all devices.
      // Only paid plan activation (monthly/annual) requires admin validation.
      status: "approved",
      plan: "free"
    }).returning({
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
      createdAt: salons.createdAt
    });
    const salon = insertedSalons[0];
    await tx.insert(salonMembers).values({
      salonId: salon.id,
      userId: resolvedOwnerId,
      role: "principal",
      active: true
    }).onConflictDoNothing();
    await tx.insert(salonStaff).values({
      id: `principal-${salon.id}`,
      salonId: salon.id,
      name: (input.ownerName?.trim() || "\xC9quipe principale").slice(0, 120),
      role: "Planning"
    }).onConflictDoNothing();
    const insertedServices = await tx.insert(services).values({
      salonId: salon.id,
      name: "Coupe & coiffage",
      description: "Prestation personnalis\xE9e.",
      category: "coiffure",
      durationMinutes: 45,
      priceXof: 1e4,
      active: true
    }).returning({
      id: services.id,
      name: services.name,
      description: services.description,
      category: services.category,
      durationMinutes: services.durationMinutes,
      priceXof: services.priceXof,
      active: services.active
    });
    return { salon, service: insertedServices[0] };
  });
  await pushInAppNotification({
    title: requestedPlan !== "free" ? `Nouveau salon \xB7 Demande forfait ${requestedPlan === "annual" ? "Annuel" : "Mensuel"}` : "Nouveau salon inscrit (essai 1 mois gratuit)",
    body: requestedPlan !== "free" ? `${cleanName} (${cleanCity} \xB7 ${publicCode2}) est actif en essai 1 mois gratuit et demande l\u2019activation du pack ${PLAN_LABEL_FR[requestedPlan]}.` : `${cleanName} (${cleanCity} \xB7 ${publicCode2}) est actif imm\xE9diatement avec 1 mois gratuit d\u2019essai.`,
    audience: "salons",
    salonCode: publicCode2,
    kind: "system",
    targetUrl: "/#admin"
  }).catch(() => void 0);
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
    requestedPlan,
    ...computeTrialInfo(created.salon.createdAt, created.salon.plan),
    submittedAt: created.salon.createdAt.toISOString().slice(0, 10),
    services: [
      {
        id: created.service.id,
        name: created.service.name,
        description: created.service.description ?? "",
        category: created.service.category,
        duration: created.service.durationMinutes,
        price: created.service.priceXof,
        active: created.service.active
      }
    ]
  };
}
async function decideSalonInDb(id, status) {
  const mappedAccountStatus = status === "approved" ? "active" : "rejected";
  const db = await getDb();
  if (!db) {
    const salon2 = mockSalons.find((item) => item.id === id);
    if (!salon2) throw new Error("SALON_NOT_FOUND");
    salon2.status = status;
    await pushInAppNotification({
      title: status === "approved" ? "Salon valid\xE9 !" : status === "rejected" ? "Demande refus\xE9e" : "Salon suspendu",
      body: status === "approved" ? `${salon2.name} (${salon2.publicCode}) est maintenant visible et ouvert aux r\xE9servations.` : `Le statut de ${salon2.name} (${salon2.publicCode}) est pass\xE9 \xE0 \xAB ${status === "rejected" ? "refus\xE9" : "suspendu"} \xBB.`,
      audience: "salon",
      salonCode: salon2.publicCode,
      kind: "system",
      targetUrl: "/gestion"
    });
    return { success: true, id: salon2.id, code: salon2.publicCode, status };
  }
  const updated = await db.update(salons).set({ status, updatedAt: /* @__PURE__ */ new Date() }).where(eq5(salons.id, id)).returning({
    id: salons.id,
    name: salons.name,
    publicCode: salons.publicCode,
    ownerUserId: salons.ownerUserId,
    status: salons.status
  });
  const salon = updated[0];
  if (!salon) throw new Error("SALON_NOT_FOUND");
  await db.update(users).set({ accountStatus: mappedAccountStatus, updatedAt: /* @__PURE__ */ new Date() }).where(eq5(users.id, salon.ownerUserId));
  await pushInAppNotification({
    title: status === "approved" ? "Salon valid\xE9 !" : status === "rejected" ? "Demande refus\xE9e" : "Salon suspendu",
    body: status === "approved" ? `${salon.name} (${salon.publicCode}) est maintenant visible et ouvert aux r\xE9servations.` : `Le statut de ${salon.name} (${salon.publicCode}) est pass\xE9 \xE0 \xAB ${status === "rejected" ? "refus\xE9" : "suspendu"} \xBB.`,
    audience: "salon",
    salonCode: salon.publicCode,
    kind: "system",
    targetUrl: "/gestion"
  });
  return { success: true, id: salon.id, code: salon.publicCode, status };
}
async function updateSalonPlanInDb(id, plan) {
  const db = await getDb();
  if (!db) {
    const salon2 = mockSalons.find((item) => item.id === id);
    if (!salon2) throw new Error("SALON_NOT_FOUND");
    salon2.plan = plan;
    if (salon2.status === "pending") {
      salon2.status = "approved";
    }
    const trial = computeTrialInfo(salon2.createdAt ?? /* @__PURE__ */ new Date(), salon2.plan);
    await pushInAppNotification({
      title: plan === "free" ? "Essai 1 mois gratuit activ\xE9" : `Forfait ${plan === "annual" ? "Annuel" : "Mensuel"} activ\xE9 !`,
      body: plan === "free" ? `Le salon ${salon2.name} (${salon2.publicCode}) est repass\xE9 sur la formule 1 mois gratuit d\u2019essai.` : `Votre paiement est valid\xE9 : le forfait ${PLAN_LABEL_FR[plan]} est d\xE9sormais actif pour ${salon2.name} (${salon2.publicCode}).`,
      audience: "salon",
      salonCode: salon2.publicCode,
      kind: "system",
      targetUrl: "/gestion"
    });
    return {
      success: true,
      id: salon2.id,
      code: salon2.publicCode,
      plan: salon2.plan,
      status: salon2.status,
      ...trial
    };
  }
  const existing = await db.select({ status: salons.status, createdAt: salons.createdAt }).from(salons).where(eq5(salons.id, id)).limit(1);
  if (!existing[0]) throw new Error("SALON_NOT_FOUND");
  const nextStatus = existing[0].status === "pending" ? "approved" : existing[0].status;
  const updated = await db.update(salons).set({ plan, status: nextStatus, updatedAt: /* @__PURE__ */ new Date() }).where(eq5(salons.id, id)).returning({
    id: salons.id,
    name: salons.name,
    publicCode: salons.publicCode,
    plan: salons.plan,
    status: salons.status,
    createdAt: salons.createdAt
  });
  const salon = updated[0];
  if (!salon) throw new Error("SALON_NOT_FOUND");
  await pushInAppNotification({
    title: plan === "free" ? "Essai 1 mois gratuit activ\xE9" : `Forfait ${plan === "annual" ? "Annuel" : "Mensuel"} activ\xE9 !`,
    body: plan === "free" ? `Le salon ${salon.name} (${salon.publicCode}) est repass\xE9 sur la formule 1 mois gratuit d\u2019essai.` : `Votre paiement est valid\xE9 : le forfait ${PLAN_LABEL_FR[plan]} est d\xE9sormais actif pour ${salon.name} (${salon.publicCode}).`,
    audience: "salon",
    salonCode: salon.publicCode,
    kind: "system",
    targetUrl: "/gestion"
  });
  return {
    success: true,
    id: salon.id,
    code: salon.publicCode,
    plan: salon.plan,
    status: salon.status,
    ...computeTrialInfo(salon.createdAt, salon.plan)
  };
}
async function listPublicSalons() {
  const db = await getDb();
  if (!db) {
    const approved = mockSalons.filter((item) => item.status === "approved");
    const ids2 = approved.map((s) => s.id);
    const [workspaceMap2, servicePhotoMap2] = await Promise.all([
      loadWorkspaceMapForSalons(ids2),
      loadServicePhotosMap(ids2)
    ]);
    return approved.map((salon) => {
      const ws = workspaceMap2.get(salon.id);
      return {
        id: salon.id,
        name: salon.name,
        code: salon.publicCode,
        description: salon.description ?? "",
        city: salon.city,
        address: salon.address ?? "",
        phone: salon.phone ?? "",
        plan: salon.plan,
        logoUrl: ws?.logoUrl,
        portfolioCategories: ws?.portfolioCategories ?? [],
        portfolioPhotos: ws?.portfolioPhotos ?? [],
        staff: ws ? toPublicStaff(ws.staff) : [],
        blockedRanges: ws?.blockedRanges ?? [],
        stylists: ws && ws.staff.length > 0 ? ws.staff.map((m) => m.name) : salon.stylists,
        services: mockServices.filter((service) => service.salonId === salon.id && service.active).map((service) => ({
          id: service.id,
          name: service.name,
          description: service.description ?? "",
          category: service.category,
          duration: service.durationMinutes,
          price: service.priceXof,
          photoUrl: servicePhotoMap2.get(service.id)
        }))
      };
    });
  }
  const approvedSalons = await db.select({
    id: salons.id,
    name: salons.name,
    publicCode: salons.publicCode,
    description: salons.description,
    city: salons.city,
    address: salons.address,
    phone: salons.phone,
    plan: salons.plan
  }).from(salons).where(eq5(salons.status, "approved"));
  const allServices = await db.select({
    id: services.id,
    salonId: services.salonId,
    name: services.name,
    description: services.description,
    category: services.category,
    durationMinutes: services.durationMinutes,
    priceXof: services.priceXof
  }).from(services).where(eq5(services.active, true));
  const ids = approvedSalons.map((s) => s.id);
  const [workspaceMap, servicePhotoMap] = await Promise.all([
    loadWorkspaceMapForSalons(ids),
    loadServicePhotosMap(ids)
  ]);
  return approvedSalons.map((salon) => {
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
      logoUrl: ws?.logoUrl,
      portfolioCategories: ws?.portfolioCategories ?? [],
      portfolioPhotos: ws?.portfolioPhotos ?? [],
      staff: ws ? toPublicStaff(ws.staff) : [],
      blockedRanges: ws?.blockedRanges ?? [],
      stylists: ws ? ws.staff.map((m) => m.name) : [],
      services: allServices.filter((service) => service.salonId === salon.id).map((service) => ({
        id: service.id,
        name: service.name,
        description: service.description ?? "",
        category: service.category,
        duration: service.durationMinutes,
        price: service.priceXof,
        photoUrl: servicePhotoMap.get(service.id)
      }))
    };
  });
}
async function getPublicSalon(publicCode2) {
  const normalizedCode = publicCode2.trim().toUpperCase();
  const db = await getDb();
  if (!db) {
    const salon2 = mockSalons.find((item) => item.publicCode === normalizedCode && item.status === "approved");
    if (!salon2) return null;
    const salonServices = mockServices.filter((item) => item.salonId === salon2.id && item.active);
    const [workspaceMap2, servicePhotoMap2] = await Promise.all([
      loadWorkspaceMapForSalons([salon2.id]),
      loadServicePhotosMap([salon2.id])
    ]);
    return {
      salon: salon2,
      services: salonServices,
      workspace: workspaceMap2.get(salon2.id),
      servicePhotoMap: servicePhotoMap2
    };
  }
  const salonRows = await db.select({
    id: salons.id,
    name: salons.name,
    publicCode: salons.publicCode,
    description: salons.description,
    city: salons.city,
    address: salons.address,
    phone: salons.phone,
    status: salons.status,
    plan: salons.plan,
    createdAt: salons.createdAt
  }).from(salons).where(and4(eq5(salons.publicCode, normalizedCode), eq5(salons.status, "approved"))).limit(1);
  const salon = salonRows[0];
  if (!salon) return null;
  const serviceRows = await db.select({
    id: services.id,
    salonId: services.salonId,
    name: services.name,
    description: services.description,
    category: services.category,
    durationMinutes: services.durationMinutes,
    priceXof: services.priceXof,
    active: services.active
  }).from(services).where(and4(eq5(services.salonId, salon.id), eq5(services.active, true)));
  const [workspaceMap, servicePhotoMap] = await Promise.all([
    loadWorkspaceMapForSalons([salon.id]),
    loadServicePhotosMap([salon.id])
  ]);
  return {
    salon,
    services: serviceRows,
    workspace: workspaceMap.get(salon.id),
    servicePhotoMap
  };
}
async function getPublicSalonStatus(publicCode2) {
  const normalizedCode = publicCode2.trim().toUpperCase();
  const db = await getDb();
  if (!db) {
    const salon2 = mockSalons.find((item) => item.publicCode === normalizedCode);
    if (!salon2) return { state: "not_found" };
    if (salon2.status === "approved") return { state: "approved", name: salon2.name };
    if (salon2.status === "pending") return { state: "pending", name: salon2.name };
    return { state: "unavailable" };
  }
  const rows = await db.select({ status: salons.status, name: salons.name }).from(salons).where(eq5(salons.publicCode, normalizedCode)).limit(1);
  const salon = rows[0];
  if (!salon) return { state: "not_found" };
  if (salon.status === "approved") return { state: "approved", name: salon.name };
  if (salon.status === "pending") return { state: "pending", name: salon.name };
  return { state: "unavailable" };
}
async function getReservedStarts(salonId, from, to) {
  const db = await getDb();
  if (!db) {
    return mockBookings.filter(
      (item) => item.salonId === salonId && item.status === "confirmed" && item.startsAt.getTime() > from.getTime() && item.startsAt.getTime() < to.getTime()
    ).map((item) => item.startsAt.toISOString());
  }
  const rows = await db.select({ startsAt: bookings.startsAt }).from(bookings).where(and4(
    eq5(bookings.salonId, salonId),
    eq5(bookings.status, "confirmed"),
    gt(bookings.startsAt, from),
    lt(bookings.startsAt, to)
  ));
  return rows.map((row) => row.startsAt.toISOString());
}
async function getReservedIntervals(salonId, from, to, staffId) {
  const cleanStaffId = staffId?.trim();
  const filterByStaff = Boolean(cleanStaffId && cleanStaffId !== "any");
  const db = await getDb();
  if (!db) {
    return mockBookings.filter(
      (item) => item.salonId === salonId && item.status !== "cancelled" && item.startsAt.getTime() < to.getTime() && item.endsAt.getTime() > from.getTime() && (!filterByStaff || item.staffId === cleanStaffId)
    ).map((item) => ({
      startsAt: item.startsAt.toISOString(),
      endsAt: item.endsAt.toISOString(),
      staffId: item.staffId,
      stylist: item.stylist
    }));
  }
  const conditions = [
    eq5(bookings.salonId, salonId),
    ne(bookings.status, "cancelled"),
    lt(bookings.startsAt, to),
    gt(bookings.endsAt, from)
  ];
  if (filterByStaff && cleanStaffId) {
    conditions.push(eq5(bookings.staffId, cleanStaffId));
  }
  const rows = await db.select({
    startsAt: bookings.startsAt,
    endsAt: bookings.endsAt,
    staffId: bookings.staffId,
    stylist: salonStaff.name
  }).from(bookings).leftJoin(salonStaff, eq5(bookings.staffId, salonStaff.id)).where(and4(...conditions));
  return rows.map((row) => ({
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    staffId: row.staffId,
    stylist: row.stylist ?? void 0
  }));
}
async function createPublicBooking(input) {
  const normalizedPhone = normalizePhone(input.clientPhone);
  if (normalizedPhone.length < 8) throw new Error("PHONE_INVALID");
  if (input.clientName.trim().length < 2) throw new Error("NAME_INVALID");
  if (input.startsAt.getTime() < Date.now() - 6e4) throw new Error("DATE_IN_PAST");
  const requestedStaffId = input.staffId?.trim();
  const wantsAnyStaff = !requestedStaffId || requestedStaffId === "any";
  const requestedPhotoId = input.photoId?.trim() || void 0;
  const bookingWeekday = getDakarWeekday(input.startsAt);
  const db = await getDb();
  if (!db) {
    const salon = mockSalons.find(
      (item) => item.publicCode === input.publicCode.trim().toUpperCase() && item.status === "approved"
    );
    if (!salon) throw new Error("SALON_NOT_FOUND");
    const service = mockServices.find(
      (item) => item.id === input.serviceId && item.salonId === salon.id && item.active
    );
    if (!service) throw new Error("SERVICE_NOT_FOUND");
    let effectiveDuration = service.durationMinutes;
    let displayServiceName = service.name;
    if (requestedPhotoId) {
      const photo = await getSalonPortfolioPhotoForBooking(salon.id, requestedPhotoId);
      if (!photo) throw new Error("PHOTO_NOT_FOUND");
      const linkedService = photo.linkedServiceId ? mockServices.find(
        (item) => item.id === photo.linkedServiceId && item.salonId === salon.id && item.active
      ) : void 0;
      effectiveDuration = linkedService?.durationMinutes ?? photo.durationMinutes;
      displayServiceName = `${service.name} \xB7 ${photo.title}`;
    }
    const endsAt = new Date(input.startsAt.getTime() + effectiveDuration * 6e4);
    let staffList = getInMemorySalonStaff(salon.id);
    if (staffList.length === 0) {
      const defaultStaff = await ensureInMemoryDefaultStaff(
        salon.id,
        salon.stylists[0] || "\xC9quipe principale"
      );
      staffList = [defaultStaff];
    }
    const hasConflictForStaff = (candidateId) => mockBookings.some(
      (item) => item.salonId === salon.id && item.status !== "cancelled" && item.staffId === candidateId && isSlotOverlapping(input.startsAt, endsAt, item.startsAt, item.endsAt)
    );
    let assignedStaff;
    if (wantsAnyStaff) {
      const dayMatching = staffList.filter(
        (member) => member.availableDays.includes(bookingWeekday)
      );
      const pool = dayMatching.length > 0 ? [...dayMatching, ...staffList.filter((m) => !dayMatching.includes(m))] : staffList;
      assignedStaff = pool.find((member) => !hasConflictForStaff(member.id));
      if (!assignedStaff) throw new Error("SLOT_UNAVAILABLE");
    } else {
      assignedStaff = staffList.find((member) => member.id === requestedStaffId);
      if (!assignedStaff) throw new Error("STAFF_NOT_FOUND");
      if (hasConflictForStaff(assignedStaff.id)) throw new Error("SLOT_UNAVAILABLE");
    }
    let client = mockClients.find(
      (item) => item.salonId === salon.id && item.phoneNormalized === normalizedPhone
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
        phoneNormalized: normalizedPhone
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
      status: "confirmed"
    });
    const date2 = input.startsAt.toISOString().slice(0, 10);
    const time2 = input.startsAt.toISOString().slice(11, 16);
    await pushInAppNotification({
      title: "Nouvelle r\xE9servation",
      body: `${input.clientName.trim()} \xB7 ${displayServiceName} (${assignedStaff.name}) le ${date2} \xE0 ${time2}`,
      audience: "salon",
      salonCode: salon.publicCode,
      kind: "booking_reminder",
      targetUrl: "/gestion"
    }).catch(() => void 0);
    await scheduleBookingReminder({
      reference,
      salonCode: salon.publicCode,
      salonName: salon.name,
      serviceName: displayServiceName,
      clientName: input.clientName.trim(),
      clientPhone: input.clientPhone.trim(),
      startsAt: input.startsAt,
      minutesBefore: input.reminderMinutesBefore,
      whatsappOptIn: input.whatsappOptIn
    }).catch(() => void 0);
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
      normalizedPhone
    };
  }
  let result;
  try {
    result = await db.transaction(async (tx) => {
      const salonRows = await tx.select({
        id: salons.id,
        name: salons.name,
        publicCode: salons.publicCode,
        city: salons.city,
        address: salons.address,
        phone: salons.phone,
        status: salons.status
      }).from(salons).where(
        and4(
          eq5(salons.publicCode, input.publicCode.trim().toUpperCase()),
          eq5(salons.status, "approved")
        )
      ).limit(1);
      const salon = salonRows[0];
      if (!salon) throw new Error("SALON_NOT_FOUND");
      const serviceRows = await tx.select({
        id: services.id,
        salonId: services.salonId,
        name: services.name,
        durationMinutes: services.durationMinutes,
        priceXof: services.priceXof,
        active: services.active
      }).from(services).where(
        and4(
          eq5(services.id, input.serviceId),
          eq5(services.salonId, salon.id),
          eq5(services.active, true)
        )
      ).limit(1);
      const service = serviceRows[0];
      if (!service) throw new Error("SERVICE_NOT_FOUND");
      let effectiveDuration = service.durationMinutes;
      let displayServiceName = service.name;
      if (requestedPhotoId) {
        const photoRows = await tx.select({
          id: salonPortfolioPhotos.id,
          title: salonPortfolioPhotos.title,
          durationMinutes: salonPortfolioPhotos.durationMinutes,
          linkedServiceId: salonPortfolioPhotos.linkedServiceId
        }).from(salonPortfolioPhotos).where(
          and4(
            eq5(salonPortfolioPhotos.id, requestedPhotoId),
            eq5(salonPortfolioPhotos.salonId, salon.id)
          )
        ).limit(1);
        const photo = photoRows[0];
        if (!photo) throw new Error("PHOTO_NOT_FOUND");
        let linkedDuration;
        if (photo.linkedServiceId) {
          const linkedRows = await tx.select({ durationMinutes: services.durationMinutes }).from(services).where(
            and4(
              eq5(services.id, photo.linkedServiceId),
              eq5(services.salonId, salon.id),
              eq5(services.active, true)
            )
          ).limit(1);
          linkedDuration = linkedRows[0]?.durationMinutes;
        }
        effectiveDuration = Math.max(
          15,
          Math.min(720, Math.round(linkedDuration ?? photo.durationMinutes))
        );
        displayServiceName = `${service.name} \xB7 ${photo.title}`;
      }
      const endsAt = new Date(input.startsAt.getTime() + effectiveDuration * 6e4);
      let staffRows = await tx.select({
        id: salonStaff.id,
        name: salonStaff.name,
        availableDays: salonStaff.availableDays
      }).from(salonStaff).where(eq5(salonStaff.salonId, salon.id)).orderBy(asc3(salonStaff.createdAt), asc3(salonStaff.id));
      if (staffRows.length === 0) {
        const defaultId = `principal-${salon.id}`;
        await tx.insert(salonStaff).values({
          id: defaultId,
          salonId: salon.id,
          name: "\xC9quipe principale",
          role: "Planning"
        }).onConflictDoNothing();
        staffRows = await tx.select({
          id: salonStaff.id,
          name: salonStaff.name,
          availableDays: salonStaff.availableDays
        }).from(salonStaff).where(eq5(salonStaff.salonId, salon.id)).orderBy(asc3(salonStaff.createdAt), asc3(salonStaff.id));
      }
      let assignedStaff;
      if (wantsAnyStaff) {
        const overlappingRows = await tx.select({ staffId: bookings.staffId }).from(bookings).where(
          and4(
            eq5(bookings.salonId, salon.id),
            ne(bookings.status, "cancelled"),
            lt(bookings.startsAt, endsAt),
            gt(bookings.endsAt, input.startsAt)
          )
        );
        const busyStaffIds = new Set(overlappingRows.map((r) => r.staffId));
        const dayMatching = staffRows.filter(
          (member) => parseJsonDays(member.availableDays).includes(bookingWeekday)
        );
        const pool = dayMatching.length > 0 ? [...dayMatching, ...staffRows.filter((m) => !dayMatching.includes(m))] : staffRows;
        const found = pool.find((member) => !busyStaffIds.has(member.id));
        if (!found) throw new Error("SLOT_UNAVAILABLE");
        assignedStaff = { id: found.id, name: found.name };
      } else {
        const found = staffRows.find((member) => member.id === requestedStaffId);
        if (!found) throw new Error("STAFF_NOT_FOUND");
        const collisions = await tx.select({ id: bookings.id }).from(bookings).where(
          and4(
            eq5(bookings.salonId, salon.id),
            eq5(bookings.staffId, found.id),
            ne(bookings.status, "cancelled"),
            lt(bookings.startsAt, endsAt),
            gt(bookings.endsAt, input.startsAt)
          )
        ).limit(1);
        if (collisions.length) throw new Error("SLOT_UNAVAILABLE");
        assignedStaff = { id: found.id, name: found.name };
      }
      const existingClient = await tx.select().from(clients).where(
        and4(
          eq5(clients.salonId, salon.id),
          eq5(clients.phoneNormalized, normalizedPhone)
        )
      ).limit(1);
      let clientId = existingClient[0]?.id;
      if (clientId) {
        await tx.update(clients).set({
          name: input.clientName.trim(),
          email: input.clientEmail?.trim() || null,
          phone: input.clientPhone.trim(),
          updatedAt: /* @__PURE__ */ new Date()
        }).where(eq5(clients.id, clientId));
      } else {
        const inserted = await tx.insert(clients).values({
          salonId: salon.id,
          name: input.clientName.trim(),
          phone: input.clientPhone.trim(),
          email: input.clientEmail?.trim() || null,
          phoneNormalized: normalizedPhone
        }).returning({ id: clients.id });
        clientId = inserted[0].id;
      }
      const rawToken = makeToken();
      const reference = makeReference();
      const insertedBooking = await tx.insert(bookings).values({
        reference,
        ticketTokenHash: hashToken(rawToken),
        salonId: salon.id,
        staffId: assignedStaff.id,
        clientId,
        serviceId: service.id,
        startsAt: input.startsAt,
        endsAt,
        priceXof: service.priceXof,
        status: "confirmed"
      }).returning({ id: bookings.id });
      const bookingId = insertedBooking[0].id;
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
        normalizedPhone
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
    title: "Nouvelle r\xE9servation",
    body: `${result.clientName} \xB7 ${result.service.name} (${result.stylist}) le ${date} \xE0 ${time}`,
    audience: "salon",
    salonCode: result.salon.publicCode,
    kind: "booking_reminder",
    targetUrl: "/gestion"
  }).catch(() => void 0);
  await scheduleBookingReminder({
    reference: result.reference,
    salonCode: result.salon.publicCode,
    salonName: result.salon.name,
    serviceName: result.service.name,
    clientName: result.clientName,
    clientPhone: result.clientPhone,
    startsAt: result.startsAt,
    minutesBefore: input.reminderMinutesBefore,
    whatsappOptIn: input.whatsappOptIn
  }).catch(() => void 0);
  return result;
}
async function getPublicBooking(reference, rawToken) {
  const tokenHash = hashToken(rawToken);
  const db = await getDb();
  if (!db) {
    const booking = mockBookings.find((item) => item.reference === reference && timingSafeHashEquals(item.ticketTokenHash, tokenHash));
    if (!booking) return null;
    const salon = mockSalons.find((item) => item.id === booking.salonId);
    const service = mockServices.find((item) => item.id === booking.serviceId);
    const client = mockClients.find((item) => item.id === booking.clientId);
    if (!salon || !service || !client) return null;
    return {
      booking,
      salon,
      service: booking.serviceLabel ? { ...service, name: booking.serviceLabel } : service,
      staff: { id: booking.staffId, name: booking.stylist },
      client
    };
  }
  const rows = await db.select({
    booking: bookings,
    salon: {
      id: salons.id,
      publicCode: salons.publicCode,
      name: salons.name,
      address: salons.address,
      city: salons.city,
      phone: salons.phone
    },
    service: {
      id: services.id,
      name: services.name,
      durationMinutes: services.durationMinutes,
      priceXof: services.priceXof
    },
    staff: {
      id: salonStaff.id,
      name: salonStaff.name
    },
    client: clients
  }).from(bookings).innerJoin(salons, eq5(bookings.salonId, salons.id)).innerJoin(services, eq5(bookings.serviceId, services.id)).innerJoin(clients, eq5(bookings.clientId, clients.id)).leftJoin(salonStaff, eq5(bookings.staffId, salonStaff.id)).where(and4(eq5(bookings.reference, reference), eq5(bookings.ticketTokenHash, tokenHash))).limit(1);
  return rows[0] ?? null;
}
function phoneTailKey(value) {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}
async function listBookingsForClientPhone(rawPhone) {
  const tail = phoneTailKey(rawPhone);
  if (tail.length < 8) return [];
  const db = await getDb();
  if (!db) {
    const matchedClientIds = new Set(
      mockClients.filter((c) => phoneTailKey(c.phoneNormalized) === tail || phoneTailKey(c.phone) === tail).map((c) => c.id)
    );
    if (matchedClientIds.size === 0) return [];
    return mockBookings.filter((b) => matchedClientIds.has(b.clientId)).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime()).map((b) => {
      const salon = mockSalons.find((s) => s.id === b.salonId);
      const service = mockServices.find((s) => s.id === b.serviceId);
      const client = mockClients.find((c) => c.id === b.clientId);
      const duration = Math.max(15, Math.round((b.endsAt.getTime() - b.startsAt.getTime()) / 6e4));
      return {
        reference: b.reference,
        salonCode: salon?.publicCode ?? "",
        salonName: salon?.name ?? "Salon NALIA",
        salonAddress: salon?.address ?? salon?.city ?? "",
        serviceName: b.serviceLabel || service?.name || "Prestation",
        duration: duration || service?.durationMinutes || 45,
        price: b.priceXof,
        staffId: b.staffId,
        stylist: b.stylist || "\xC9quipe principale",
        startsAt: b.startsAt.toISOString(),
        endsAt: b.endsAt.toISOString(),
        clientName: client?.name ?? "Cliente",
        status: b.status
      };
    });
  }
  const rows = await db.select({
    booking: bookings,
    salon: {
      publicCode: salons.publicCode,
      name: salons.name,
      address: salons.address,
      city: salons.city
    },
    service: {
      name: services.name,
      durationMinutes: services.durationMinutes
    },
    staff: {
      id: salonStaff.id,
      name: salonStaff.name
    },
    client: clients
  }).from(bookings).innerJoin(salons, eq5(bookings.salonId, salons.id)).innerJoin(services, eq5(bookings.serviceId, services.id)).innerJoin(clients, eq5(bookings.clientId, clients.id)).leftJoin(salonStaff, eq5(bookings.staffId, salonStaff.id)).orderBy(desc2(bookings.startsAt)).limit(500);
  return rows.filter((row) => phoneTailKey(row.client.phoneNormalized) === tail || phoneTailKey(row.client.phone) === tail).map((row) => {
    const duration = Math.max(
      15,
      Math.round((row.booking.endsAt.getTime() - row.booking.startsAt.getTime()) / 6e4)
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
      stylist: row.staff?.name || "\xC9quipe principale",
      startsAt: row.booking.startsAt.toISOString(),
      endsAt: row.booking.endsAt.toISOString(),
      clientName: row.client.name,
      status: row.booking.status
    };
  });
}

// server/adminAuth.ts
import crypto6 from "node:crypto";
import { eq as eq7, lt as lt2 } from "drizzle-orm";
import { jwtVerify as jwtVerify2, SignJWT as SignJWT2 } from "jose";

// server/_core/rateLimit.ts
var buckets = /* @__PURE__ */ new Map();
function checkRateLimit(key, maxRequests, windowMs, now = Date.now()) {
  if (buckets.size > 5e3) {
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1e3)
      )
    };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

// server/otpAuth.ts
import crypto5 from "node:crypto";
import { eq as eq6, inArray as inArray2 } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";
var PIN_RESET_MARKER = "pin_reset_required";
var CLIENT_PIN4_MARKER = "client_pin4";
function computeTeamRoleMarker(account) {
  if (account.mustChangePin) return PIN_RESET_MARKER;
  if (account.pinKind === "pin4" && account.accountType === "user") return CLIENT_PIN4_MARKER;
  return null;
}
var OTP_TTL_MS = 10 * 60 * 1e3;
var MAX_OTP_ATTEMPTS = 5;
var PIN_LOCK_MAX_ATTEMPTS = 5;
var PIN_LOCK_MS = 15 * 60 * 1e3;
var SESSION_TTL = "7d";
var PIN_SETUP_TTL = "10m";
var otpStore = /* @__PURE__ */ new Map();
var accountsByOpenId = /* @__PURE__ */ new Map();
var pinFailures = /* @__PURE__ */ new Map();
var consumedSetupJtis = /* @__PURE__ */ new Map();
var nextAccountId = 1;
function getSecretKey() {
  return new TextEncoder().encode(ENV.authSecret);
}
function hashOtp(code, salt) {
  return crypto5.createHmac("sha256", salt).update(code).digest("hex");
}
function safeEqualHex(a, b) {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto5.timingSafeEqual(bufA, bufB);
}
function hashSecretPin(pin, existingSalt) {
  const salt = existingSalt ?? crypto5.randomBytes(16).toString("hex");
  const derived = crypto5.scryptSync(`nalia-secret-pin-v1:${pin}`, salt, 64);
  return { salt, hash: derived.toString("hex") };
}
function verifySecretPin(pin, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const { hash } = hashSecretPin(pin, salt);
  return safeEqualHex(hash, expectedHash);
}
function isValidSecretPin(pin) {
  return /^\d{6}$/.test(pin);
}
function isValidClientPin4(pin) {
  return /^\d{4}$/.test(pin);
}
function normalizeEmail(value) {
  return value.trim().toLowerCase();
}
function normalizePhoneE164(value) {
  const cleaned = value.trim().replace(/[^\d+]/g, "").replace(/^00/, "+");
  if (cleaned.startsWith("+")) return cleaned;
  if (/^\d{9}$/.test(cleaned)) return `+221${cleaned}`;
  return `+${cleaned}`;
}
function normalizeIdentifier(channel, raw) {
  return channel === "email" ? normalizeEmail(raw) : normalizePhoneE164(raw);
}
function isValidIdentifier(channel, normalized) {
  if (channel === "email") {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) && normalized.length <= 254;
  }
  return /^\+\d{8,15}$/.test(normalized);
}
function getSupabaseHttpsOrigin() {
  if (!ENV.isSupabaseConfigured) return null;
  try {
    const parsed = new URL(ENV.supabaseUrl);
    if (parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}
async function requestOtpCode(input) {
  const normalized = normalizeIdentifier(input.channel, input.identifier);
  if (!isValidIdentifier(input.channel, normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const ipLimit = checkRateLimit(`otp-req-ip:${input.ip}`, 20, 15 * 60 * 1e3);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);
  const idLimit = checkRateLimit(`otp-req-id:${normalized}`, 5, 15 * 60 * 1e3);
  if (!idLimit.allowed) throw new Error(`RATE_LIMITED:${idLimit.retryAfterSeconds}`);
  const maskedIdentifier = input.channel === "email" ? normalized.replace(/(^.).+(@.*$)/, "$1***$2") : normalized.replace(/^(\+\d{3})\d+(\d{2})$/, "$1 \u2022\u2022\u2022\u2022 $2");
  const supabaseOrigin = getSupabaseHttpsOrigin();
  if (supabaseOrigin) {
    const body = input.channel === "email" ? { email: normalized, create_user: true } : { phone: normalized, create_user: true };
    const response = await fetch(`${supabaseOrigin}/auth/v1/otp`, {
      method: "POST",
      headers: {
        apikey: ENV.supabaseAnonKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6e3)
    });
    if (!response.ok) {
      throw new Error(response.status === 429 ? "RATE_LIMITED:60" : "SUPABASE_OTP_FAILED");
    }
    return {
      ok: true,
      channel: input.channel,
      maskedIdentifier,
      expiresInSeconds: Math.round(OTP_TTL_MS / 1e3),
      supabaseMode: true
    };
  }
  const now = Date.now();
  for (const [k, v] of otpStore) {
    if (v.expiresAt <= now) otpStore.delete(k);
  }
  const salt = crypto5.randomBytes(16).toString("hex");
  const code = String(crypto5.randomInt(1e5, 1e6));
  const key = `${input.channel}:${normalized}`;
  otpStore.set(key, {
    channel: input.channel,
    identifier: normalized,
    salt,
    codeHash: hashOtp(code, salt),
    expiresAt: now + OTP_TTL_MS,
    attempts: 0
  });
  const canReturnPreviewCode = !ENV.isProduction && !ENV.isSupabaseConfigured;
  if (canReturnPreviewCode) {
    console.info(`[NALIA OTP dev] ${input.channel} ${maskedIdentifier} -> ${code}`);
  }
  return {
    ok: true,
    channel: input.channel,
    maskedIdentifier,
    expiresInSeconds: Math.round(OTP_TTL_MS / 1e3),
    supabaseMode: false,
    ...canReturnPreviewCode ? { previewCode: code } : {}
  };
}
function upsertAccount(params) {
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const existing = accountsByOpenId.get(params.openId);
  if (existing) {
    existing.lastSignedIn = nowIso;
    if (params.name?.trim()) existing.name = params.name.trim().slice(0, 120);
    if (params.email) existing.email = params.email;
    if (params.phone) existing.phone = params.phone;
    existing.role = "user";
    return existing;
  }
  const defaultName = params.name?.trim().slice(0, 120) || (params.email ? params.email.split("@")[0] : params.phone || "Utilisateur");
  const account = {
    id: nextAccountId++,
    openId: params.openId,
    name: defaultName,
    email: params.email,
    phone: params.phone,
    pinSalt: null,
    pinHash: null,
    accountType: "user",
    status: "active",
    salonCode: null,
    // Standard OTP accounts NEVER hold admin privileges; admin requires /#admin 2FA.
    role: "user",
    loginMethod: params.channel,
    createdAt: nowIso,
    lastSignedIn: nowIso
  };
  accountsByOpenId.set(params.openId, account);
  return account;
}
function toAdminAccountView(account) {
  return {
    id: account.id,
    openId: account.openId,
    name: account.name,
    phone: account.phone,
    email: account.email,
    accountType: account.accountType,
    status: account.status,
    mustChangePin: Boolean(account.mustChangePin),
    salonCode: account.salonCode,
    createdAt: account.createdAt,
    lastSignedIn: account.lastSignedIn,
    hasPin: Boolean(account.pinHash)
  };
}
function generateSalonPublicCode() {
  const digits = crypto5.randomInt(1e3, 1e4);
  return `NL-${digits}`;
}
var VALID_ACCOUNT_STATUSES = /* @__PURE__ */ new Set(["active", "pending_approval", "rejected"]);
function normalizeAccountStatus(raw) {
  return typeof raw === "string" && VALID_ACCOUNT_STATUSES.has(raw) ? raw : "active";
}
function accountStatusToSalonStatus(status) {
  if (status === "active") return "approved";
  if (status === "rejected") return "rejected";
  return "pending";
}
async function loadAccountFromDbByOpenId(openId) {
  const db = await getDb();
  if (!db) return null;
  try {
    const rows = await db.select().from(users).where(eq6(users.openId, openId)).limit(1);
    const row = rows[0];
    if (!row) return null;
    let salonCode = null;
    if (row.accountType === "salon") {
      const salonRows = await db.select({ publicCode: salons.publicCode }).from(salons).where(eq6(salons.ownerUserId, row.id)).limit(1);
      salonCode = salonRows[0]?.publicCode ?? null;
    }
    const record = {
      id: row.id,
      openId: row.openId,
      name: row.name || "Utilisateur",
      email: row.email ?? null,
      phone: row.phone ?? null,
      pinSalt: row.pinSalt ?? null,
      pinHash: row.pinHash ?? null,
      accountType: row.accountType === "salon" ? "salon" : "user",
      status: normalizeAccountStatus(row.accountStatus),
      mustChangePin: row.teamRole === PIN_RESET_MARKER,
      pinKind: row.teamRole === CLIENT_PIN4_MARKER && row.accountType !== "salon" ? "pin4" : "pin6",
      salonCode,
      role: row.role === "admin" ? "admin" : "user",
      loginMethod: row.loginMethod === "email" || row.loginMethod === "supabase" ? row.loginMethod : "phone",
      createdAt: row.createdAt.toISOString(),
      lastSignedIn: row.lastSignedIn.toISOString()
    };
    accountsByOpenId.set(record.openId, record);
    return record;
  } catch (error) {
    console.warn(`[Auth] Lecture compte DB ignor\xE9e (${safeDbErrorCode(error)})`);
    return null;
  }
}
async function syncAccountToDb(account, salonDetails) {
  const db = await getDb();
  if (!db) return;
  try {
    const existingRows = await db.select({ id: users.id }).from(users).where(eq6(users.openId, account.openId)).limit(1);
    let dbUserId = existingRows[0]?.id;
    if (dbUserId) {
      await db.update(users).set({
        name: account.name,
        phone: account.phone,
        pinSalt: account.pinSalt,
        pinHash: account.pinHash,
        accountType: account.accountType,
        accountStatus: account.status,
        teamRole: computeTeamRoleMarker(account),
        loginMethod: account.loginMethod,
        lastSignedIn: /* @__PURE__ */ new Date()
      }).where(eq6(users.id, dbUserId));
    } else {
      const inserted = await db.insert(users).values({
        openId: account.openId,
        name: account.name,
        email: account.email,
        phone: account.phone,
        pinSalt: account.pinSalt,
        pinHash: account.pinHash,
        accountType: account.accountType,
        accountStatus: account.status,
        teamRole: computeTeamRoleMarker(account),
        loginMethod: account.loginMethod,
        role: "user",
        lastSignedIn: /* @__PURE__ */ new Date()
      }).returning({ id: users.id });
      dbUserId = inserted[0]?.id;
    }
    if (dbUserId) {
      account.id = dbUserId;
    }
    if (account.accountType === "salon" && dbUserId) {
      const existingSalon = await db.select({ id: salons.id, publicCode: salons.publicCode }).from(salons).where(eq6(salons.ownerUserId, dbUserId)).limit(1);
      const targetSalonStatus = accountStatusToSalonStatus(account.status);
      if (existingSalon[0]) {
        account.salonCode = existingSalon[0].publicCode;
        await db.update(salons).set({ status: targetSalonStatus, updatedAt: /* @__PURE__ */ new Date() }).where(eq6(salons.id, existingSalon[0].id));
      } else if (salonDetails) {
        const publicCode2 = account.salonCode || generateSalonPublicCode();
        await db.insert(salons).values({
          ownerUserId: dbUserId,
          name: salonDetails.salonName,
          publicCode: publicCode2,
          city: salonDetails.city,
          phone: account.phone,
          // Auto-approve membership so QR code works immediately.
          // Self-service signup passes plan: "free" (1-month trial); admin creation passes chosen plan.
          status: targetSalonStatus,
          plan: salonDetails.plan
        });
        account.salonCode = publicCode2;
      }
    }
  } catch (error) {
    console.warn(`[Auth] Synchronisation compte DB ignor\xE9e (${safeDbErrorCode(error)})`);
  }
}
async function listAccountsForAdmin() {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select().from(users);
      const salonRows = await db.select({ ownerUserId: salons.ownerUserId, publicCode: salons.publicCode }).from(salons);
      const salonCodeByOwner = /* @__PURE__ */ new Map();
      for (const s of salonRows) {
        if (!salonCodeByOwner.has(s.ownerUserId)) {
          salonCodeByOwner.set(s.ownerUserId, s.publicCode);
        }
      }
      const views = rows.map((row) => {
        const salonCode = salonCodeByOwner.get(row.id) ?? null;
        const record = {
          id: row.id,
          openId: row.openId,
          name: row.name || "Utilisateur",
          email: row.email ?? null,
          phone: row.phone ?? null,
          pinSalt: row.pinSalt ?? null,
          pinHash: row.pinHash ?? null,
          accountType: row.accountType === "salon" ? "salon" : "user",
          status: normalizeAccountStatus(row.accountStatus),
          mustChangePin: row.teamRole === PIN_RESET_MARKER,
          pinKind: row.teamRole === CLIENT_PIN4_MARKER && row.accountType !== "salon" ? "pin4" : "pin6",
          salonCode,
          role: row.role === "admin" ? "admin" : "user",
          loginMethod: row.loginMethod === "email" || row.loginMethod === "supabase" ? row.loginMethod : "phone",
          createdAt: row.createdAt.toISOString(),
          lastSignedIn: row.lastSignedIn.toISOString()
        };
        accountsByOpenId.set(record.openId, record);
        return toAdminAccountView(record);
      });
      return views.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (error) {
      console.warn(`[Auth] Liste comptes DB ignor\xE9e (${safeDbErrorCode(error)})`);
    }
  }
  return Array.from(accountsByOpenId.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(toAdminAccountView);
}
async function createAccountByAdmin(input) {
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  const cleanName = input.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error("INVALID_NAME");
  }
  const openId = `phone:${normalized}`;
  const existingDb = await loadAccountFromDbByOpenId(openId);
  if (existingDb || accountsByOpenId.has(openId)) {
    throw new Error("ACCOUNT_EXISTS");
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const { salt, hash } = hashSecretPin(cleanPin);
  const salonCode = input.accountType === "salon" ? generateSalonPublicCode() : null;
  const account = {
    id: nextAccountId++,
    openId,
    name: cleanName,
    email: null,
    phone: normalized,
    pinSalt: salt,
    pinHash: hash,
    accountType: input.accountType,
    status: "active",
    salonCode,
    role: "user",
    loginMethod: "phone",
    createdAt: nowIso,
    lastSignedIn: nowIso
  };
  accountsByOpenId.set(openId, account);
  const salonDetails = input.accountType === "salon" ? {
    salonName: (input.salonName?.trim() || cleanName).slice(0, 160),
    city: (input.city?.trim() || "Dakar").slice(0, 100),
    plan: input.plan ?? "monthly"
  } : void 0;
  await syncAccountToDb(account, salonDetails);
  return toAdminAccountView(account);
}
async function registerPendingAccount(input) {
  const ipLimit = checkRateLimit(`signup-pending-ip:${input.ip}`, 10, 15 * 60 * 1e3);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  const cleanName = input.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error("INVALID_NAME");
  }
  const openId = `phone:${normalized}`;
  const existingDb = await loadAccountFromDbByOpenId(openId);
  if (existingDb || accountsByOpenId.has(openId)) {
    throw new Error("ACCOUNT_EXISTS");
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const { salt, hash } = hashSecretPin(cleanPin);
  const salonCode = input.accountType === "salon" ? generateSalonPublicCode() : null;
  const requestedPlan = input.plan ?? "free";
  const account = {
    id: nextAccountId++,
    openId,
    name: cleanName,
    email: null,
    phone: normalized,
    pinSalt: salt,
    pinHash: hash,
    accountType: input.accountType,
    status: "active",
    salonCode,
    role: "user",
    loginMethod: "phone",
    createdAt: nowIso,
    lastSignedIn: nowIso
  };
  accountsByOpenId.set(openId, account);
  const salonDetails = input.accountType === "salon" ? {
    salonName: (input.salonName?.trim() || cleanName).slice(0, 160),
    city: (input.city?.trim() || "Dakar").slice(0, 100),
    plan: "free"
  } : void 0;
  await syncAccountToDb(account, salonDetails);
  const maskedPhone = `${normalized.slice(0, 4)}****${normalized.slice(-2)}`;
  await createBroadcastNotification({
    title: input.accountType === "salon" ? requestedPlan !== "free" ? `Nouveau salon \xB7 Essai 1 mois (pack ${requestedPlan === "annual" ? "Annuel" : "Mensuel"} demand\xE9)` : "Nouveau salon inscrit (essai 1 mois gratuit)" : "Nouveau compte inscrit",
    body: `${cleanName} (${maskedPhone})${salonDetails ? ` \xB7 ${salonDetails.salonName} (${salonDetails.city})` : ""}${input.accountType === "salon" ? " est actif imm\xE9diatement en essai 1 mois gratuit." : " a cr\xE9\xE9 son compte."}`,
    audience: "salons",
    salonCode: account.salonCode ?? void 0,
    kind: "system",
    targetUrl: "/#admin"
  }).catch(() => void 0);
  return { ok: true, status: "active" };
}
async function setAccountStatusByAdmin(input) {
  const account = await loadAccountFromDbByOpenId(input.openId) ?? accountsByOpenId.get(input.openId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");
  account.status = input.status;
  if (input.status === "active") {
    pinFailures.delete(input.openId);
  }
  await syncAccountToDb(account);
  if (input.status === "active") {
    await createBroadcastNotification({
      title: "Acc\xE8s valid\xE9 par l\u2019administrateur",
      body: `Le compte ${account.name} est d\xE9sormais actif. Vous pouvez vous connecter avec votre num\xE9ro et code secret.`,
      audience: account.accountType === "salon" ? "salons" : "clients",
      salonCode: account.salonCode ?? void 0,
      kind: "system",
      targetUrl: "/connexion"
    }).catch(() => void 0);
  }
  return toAdminAccountView(account);
}
async function resetAccountPinByAdmin(input) {
  const account = await loadAccountFromDbByOpenId(input.openId) ?? accountsByOpenId.get(input.openId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  const { salt, hash } = hashSecretPin(cleanPin);
  account.pinSalt = salt;
  account.pinHash = hash;
  account.mustChangePin = true;
  pinFailures.delete(input.openId);
  await syncAccountToDb(account);
  return toAdminAccountView(account);
}
async function changeOwnPin(input) {
  const rate = checkRateLimit(`pin-change:${input.openId}:${input.ip}`, 10, 15 * 60 * 1e3);
  if (!rate.allowed) throw new Error(`RATE_LIMITED:${rate.retryAfterSeconds}`);
  const account = await loadAccountFromDbByOpenId(input.openId) ?? accountsByOpenId.get(input.openId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");
  if (account.status !== "active") throw new Error("ACCOUNT_PENDING");
  if (!account.mustChangePin) {
    const cleanCurrent = (input.currentPin ?? "").replace(/\D/g, "");
    const expectedLen = account.pinKind === "pin4" && account.accountType === "user" ? 4 : 6;
    if (cleanCurrent.length !== expectedLen || !verifySecretPin(cleanCurrent, account.pinSalt, account.pinHash)) {
      throw new Error("INVALID_CREDENTIALS");
    }
  }
  const cleanNew = input.newPin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanNew)) throw new Error("INVALID_PIN");
  const { salt, hash } = hashSecretPin(cleanNew);
  account.pinSalt = salt;
  account.pinHash = hash;
  account.pinKind = "pin6";
  account.mustChangePin = false;
  pinFailures.delete(input.openId);
  await syncAccountToDb(account);
  return { ok: true, mustChangePin: false };
}
async function deleteAccountByAdmin(input) {
  const account = await loadAccountFromDbByOpenId(input.openId) ?? accountsByOpenId.get(input.openId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");
  const db = await getDb();
  if (db) {
    try {
      const ownedSalons = await db.select({ id: salons.id }).from(salons).where(eq6(salons.ownerUserId, account.id));
      const salonIds = ownedSalons.map((s) => s.id);
      if (salonIds.length > 0) {
        const linkedBookings = await db.select({ id: bookings.id }).from(bookings).where(inArray2(bookings.salonId, salonIds)).limit(1);
        if (linkedBookings.length > 0) {
          throw new Error("HAS_LINKED_DATA");
        }
        await db.delete(salonMembers).where(inArray2(salonMembers.salonId, salonIds));
        await db.delete(salons).where(inArray2(salons.id, salonIds));
      }
      await db.delete(salonMembers).where(eq6(salonMembers.userId, account.id));
      await db.delete(users).where(eq6(users.id, account.id));
    } catch (error) {
      if (error instanceof Error && error.message === "HAS_LINKED_DATA") {
        throw error;
      }
      console.warn(`[Auth] Suppression compte DB ignor\xE9e (${safeDbErrorCode(error)})`);
    }
  }
  accountsByOpenId.delete(input.openId);
  pinFailures.delete(input.openId);
}
function seedDevTestAccounts() {
  if (ENV.isProduction || process.env.SEED_TEST_ACCOUNTS === "false") return;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const defaults = [
    {
      phone: "+221770000001",
      name: "Awa Diop (Test Cliente)",
      accountType: "user",
      salonCode: null,
      pin: process.env.TEST_USER_PIN?.trim() || "123456"
    },
    {
      phone: "+221770000002",
      name: "Maison NALIA (Test Salon)",
      accountType: "salon",
      salonCode: "NL-4821",
      pin: process.env.TEST_SALON_PIN?.trim() || "654321"
    }
  ];
  for (const item of defaults) {
    const openId = `phone:${item.phone}`;
    if (accountsByOpenId.has(openId)) continue;
    if (!isValidSecretPin(item.pin)) continue;
    const { salt, hash } = hashSecretPin(item.pin);
    accountsByOpenId.set(openId, {
      id: nextAccountId++,
      openId,
      name: item.name,
      email: null,
      phone: item.phone,
      pinSalt: salt,
      pinHash: hash,
      accountType: item.accountType,
      status: "active",
      salonCode: item.salonCode,
      role: "user",
      loginMethod: "phone",
      createdAt: nowIso,
      lastSignedIn: nowIso
    });
  }
}
seedDevTestAccounts();
async function signSessionToken(user) {
  return new SignJWT({
    sub: user.openId,
    uid: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    method: user.loginMethod,
    verifiedAt: user.verifiedAt
  }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(SESSION_TTL).sign(getSecretKey());
}
async function verifyOtpCode(input) {
  const normalized = normalizeIdentifier(input.channel, input.identifier);
  if (!isValidIdentifier(input.channel, normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanCode = input.code.replace(/\D/g, "");
  if (cleanCode.length !== 6) {
    throw new Error("INVALID_CODE");
  }
  const ipLimit = checkRateLimit(`otp-ver-ip:${input.ip}`, 30, 15 * 60 * 1e3);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);
  const supabaseOrigin = getSupabaseHttpsOrigin();
  if (supabaseOrigin) {
    const body = input.channel === "email" ? { type: "email", email: normalized, token: cleanCode } : { type: "sms", phone: normalized, token: cleanCode };
    const response = await fetch(`${supabaseOrigin}/auth/v1/verify`, {
      method: "POST",
      headers: {
        apikey: ENV.supabaseAnonKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6e3)
    });
    if (!response.ok) {
      throw new Error(response.status === 429 ? "RATE_LIMITED:60" : "OTP_MISMATCH");
    }
    const rawPayload = await response.text().catch(() => "");
    let payload = {};
    if (rawPayload.trim()) {
      try {
        payload = JSON.parse(rawPayload);
      } catch {
        throw new Error("OTP_MISMATCH");
      }
    }
    const supabaseUser = payload.user;
    if (!supabaseUser?.id) {
      throw new Error("OTP_MISMATCH");
    }
    const openId2 = `supabase:${supabaseUser.id}`;
    const account2 = upsertAccount({
      openId: openId2,
      channel: "supabase",
      email: supabaseUser.email ? normalizeEmail(supabaseUser.email) : input.channel === "email" ? normalized : null,
      phone: supabaseUser.phone ? normalizePhoneE164(supabaseUser.phone) : input.channel === "phone" ? normalized : null,
      name: input.name || supabaseUser.user_metadata?.full_name || supabaseUser.user_metadata?.name
    });
    const user2 = {
      id: account2.id,
      openId: account2.openId,
      name: account2.name,
      email: account2.email,
      phone: account2.phone,
      // Standard OTP accounts NEVER receive admin role without /#admin 2FA.
      role: "user",
      loginMethod: input.channel,
      verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    const token2 = await signSessionToken(user2);
    return { token: token2, user: user2 };
  }
  const key = `${input.channel}:${normalized}`;
  const entry = otpStore.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    otpStore.delete(key);
    throw new Error("OTP_EXPIRED");
  }
  if (entry.attempts >= MAX_OTP_ATTEMPTS) {
    otpStore.delete(key);
    throw new Error("OTP_LOCKED");
  }
  entry.attempts += 1;
  const candidateHash = hashOtp(cleanCode, entry.salt);
  if (!safeEqualHex(candidateHash, entry.codeHash)) {
    if (entry.attempts >= MAX_OTP_ATTEMPTS) otpStore.delete(key);
    throw new Error("OTP_MISMATCH");
  }
  otpStore.delete(key);
  const openId = `${input.channel}:${normalized}`;
  const account = upsertAccount({
    openId,
    channel: input.channel,
    email: input.channel === "email" ? normalized : null,
    phone: input.channel === "phone" ? normalized : null,
    name: input.name
  });
  const user = {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: account.email,
    phone: account.phone,
    // Standard OTP accounts NEVER hold admin privileges; admin requires /#admin auth.
    role: "user",
    loginMethod: account.loginMethod,
    verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const token = await signSessionToken(user);
  return { token, user };
}
async function requestPhonePinOtp(input) {
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const openId = `phone:${normalized}`;
  const existing = await loadAccountFromDbByOpenId(openId) ?? accountsByOpenId.get(openId);
  if (input.purpose === "signup" && existing?.pinHash) {
    throw new Error("ACCOUNT_EXISTS");
  }
  if (input.purpose === "reset" && !existing) {
    throw new Error("ACCOUNT_NOT_FOUND");
  }
  if (input.purpose === "reset" && existing && existing.status !== "active") {
    throw new Error("ACCOUNT_NOT_FOUND");
  }
  return requestOtpCode({
    channel: "phone",
    identifier: normalized,
    ip: input.ip
  });
}
async function verifyPhonePinOtp(input) {
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  await verifyOtpCode({
    channel: "phone",
    identifier: normalized,
    code: input.code,
    ip: input.ip
  });
  const jti = crypto5.randomBytes(16).toString("hex");
  const setupToken = await new SignJWT({
    sub: normalized,
    jti,
    purpose: input.purpose,
    kind: "nalia_pin_setup"
  }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(PIN_SETUP_TTL).sign(getSecretKey());
  return { setupToken, phone: normalized };
}
async function completePhonePinSetup(input) {
  const ipLimit = checkRateLimit(`pin-setup-ip:${input.ip}`, 20, 15 * 60 * 1e3);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  let phone = "";
  let purpose = "";
  let jti = "";
  let expMs = Date.now() + 10 * 60 * 1e3;
  try {
    const { payload } = await jwtVerify(input.setupToken, getSecretKey(), {
      algorithms: ["HS256"]
    });
    if (payload.kind !== "nalia_pin_setup") throw new Error("INVALID_SETUP_TOKEN");
    phone = typeof payload.sub === "string" ? payload.sub : "";
    purpose = typeof payload.purpose === "string" ? payload.purpose : "";
    jti = typeof payload.jti === "string" ? payload.jti : "";
    if (typeof payload.exp === "number") expMs = payload.exp * 1e3;
  } catch {
    throw new Error("INVALID_SETUP_TOKEN");
  }
  if (!isValidIdentifier("phone", phone) || purpose !== "signup" && purpose !== "reset" || !jti) {
    throw new Error("INVALID_SETUP_TOKEN");
  }
  const now = Date.now();
  for (const [k, expiry] of consumedSetupJtis) {
    if (expiry <= now) consumedSetupJtis.delete(k);
  }
  if (consumedSetupJtis.has(jti)) {
    throw new Error("INVALID_SETUP_TOKEN");
  }
  const openId = `phone:${phone}`;
  const existing = await loadAccountFromDbByOpenId(openId) ?? accountsByOpenId.get(openId);
  if (purpose === "signup" && existing?.pinHash) {
    throw new Error("ACCOUNT_EXISTS");
  }
  if (purpose === "reset" && (!existing || existing.status !== "active")) {
    throw new Error("INVALID_SETUP_TOKEN");
  }
  consumedSetupJtis.set(jti, expMs);
  const account = upsertAccount({
    openId,
    channel: "phone",
    email: null,
    phone,
    name: input.name
  });
  const { salt, hash } = hashSecretPin(cleanPin);
  account.pinSalt = salt;
  account.pinHash = hash;
  account.mustChangePin = false;
  pinFailures.delete(openId);
  await syncAccountToDb(account);
  const user = {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: account.email,
    phone: account.phone,
    role: "user",
    accountType: account.accountType,
    loginMethod: "phone",
    verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const token = await signSessionToken(user);
  return { token, user };
}
async function hasPhoneAccount(rawPhone) {
  const normalized = normalizePhoneE164(rawPhone);
  if (!isValidIdentifier("phone", normalized)) return false;
  const openId = `phone:${normalized}`;
  const dbAccount = await loadAccountFromDbByOpenId(openId);
  return Boolean(dbAccount || accountsByOpenId.has(openId));
}
async function createClientPinFromTicket(input) {
  const ipLimit = checkRateLimit(`client-pin-setup-ip:${input.ip}`, 15, 15 * 60 * 1e3);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidClientPin4(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  const openId = `phone:${normalized}`;
  const existing = await loadAccountFromDbByOpenId(openId) ?? accountsByOpenId.get(openId);
  if (existing) {
    throw new Error("ACCOUNT_EXISTS");
  }
  const cleanName = input.name.trim().slice(0, 120) || "Cliente NALIA";
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const { salt, hash } = hashSecretPin(cleanPin);
  const account = {
    id: nextAccountId++,
    openId,
    name: cleanName,
    email: null,
    phone: normalized,
    pinSalt: salt,
    pinHash: hash,
    accountType: "user",
    status: "active",
    pinKind: "pin4",
    salonCode: null,
    role: "user",
    loginMethod: "phone",
    createdAt: nowIso,
    lastSignedIn: nowIso
  };
  accountsByOpenId.set(openId, account);
  await syncAccountToDb(account);
  const user = {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: null,
    phone: account.phone,
    role: "user",
    accountType: "user",
    mustChangePin: false,
    loginMethod: "phone",
    verifiedAt: nowIso
  };
  const token = await signSessionToken(user);
  return { token, user };
}
async function loginWithPhonePin(input) {
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin) && !isValidClientPin4(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  const ipLimit = checkRateLimit(`pin-login-ip:${input.ip}`, 30, 15 * 60 * 1e3);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);
  const openId = `phone:${normalized}`;
  const failure = pinFailures.get(openId);
  if (failure && failure.lockedUntil > Date.now()) {
    const secs = Math.max(1, Math.ceil((failure.lockedUntil - Date.now()) / 1e3));
    throw new Error(`RATE_LIMITED:${secs}`);
  }
  const account = await loadAccountFromDbByOpenId(openId) ?? accountsByOpenId.get(openId);
  const expectedLength = account?.pinKind === "pin4" && account.accountType === "user" ? 4 : 6;
  const validFormatForAccount = Boolean(account && cleanPin.length === expectedLength);
  if (!account || !validFormatForAccount || !account.pinHash || !verifySecretPin(cleanPin, account.pinSalt, account.pinHash)) {
    const nextCount = (failure && failure.lockedUntil <= Date.now() ? 0 : failure?.count ?? 0) + 1;
    if (nextCount >= PIN_LOCK_MAX_ATTEMPTS) {
      pinFailures.set(openId, { count: 0, lockedUntil: Date.now() + PIN_LOCK_MS });
      throw new Error("PIN_LOCKED");
    }
    pinFailures.set(openId, { count: nextCount, lockedUntil: 0 });
    throw new Error("INVALID_CREDENTIALS");
  }
  if (account.status === "pending_approval") {
    throw new Error("ACCOUNT_PENDING");
  }
  if (account.status === "rejected") {
    throw new Error("INVALID_CREDENTIALS");
  }
  pinFailures.delete(openId);
  account.lastSignedIn = (/* @__PURE__ */ new Date()).toISOString();
  const user = {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: account.email,
    phone: account.phone,
    role: "user",
    accountType: account.accountType,
    mustChangePin: Boolean(account.mustChangePin),
    loginMethod: "phone",
    verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const token = await signSessionToken(user);
  return { token, user };
}
async function verifyBearerToken(rawHeader) {
  if (!rawHeader || !rawHeader.startsWith("Bearer ")) return null;
  const token = rawHeader.slice(7).trim();
  if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"]
    });
    const openId = typeof payload.sub === "string" ? payload.sub : "";
    if (!openId) return null;
    const email = typeof payload.email === "string" ? payload.email : null;
    const phone = typeof payload.phone === "string" ? payload.phone : null;
    const stored = await loadAccountFromDbByOpenId(openId) ?? accountsByOpenId.get(openId);
    if (stored && stored.status !== "active") {
      return null;
    }
    const role = "user";
    return {
      id: stored?.id ?? (typeof payload.uid === "number" ? payload.uid : 1),
      openId,
      name: typeof payload.name === "string" ? payload.name : stored?.name ?? "Utilisateur",
      email,
      phone,
      role,
      accountType: stored?.accountType ?? (payload.accountType === "salon" ? "salon" : "user"),
      mustChangePin: Boolean(stored?.mustChangePin),
      loginMethod: payload.method === "email" || payload.method === "phone" ? payload.method : "supabase",
      verifiedAt: typeof payload.verifiedAt === "string" ? payload.verifiedAt : (/* @__PURE__ */ new Date()).toISOString()
    };
  } catch {
    if (!ENV.isSupabaseConfigured) return null;
    try {
      const parsedSupabase = new URL(ENV.supabaseUrl);
      if (parsedSupabase.protocol !== "https:") return null;
      const response = await fetch(`${parsedSupabase.origin}/auth/v1/user`, {
        headers: {
          apikey: ENV.supabaseAnonKey,
          Authorization: `Bearer ${token}`
        },
        signal: AbortSignal.timeout(5e3)
      });
      if (!response.ok) return null;
      const rawUserText = await response.text().catch(() => "");
      if (!rawUserText.trim()) return null;
      let supabaseUser;
      try {
        supabaseUser = JSON.parse(rawUserText);
      } catch {
        return null;
      }
      if (!supabaseUser.id) return null;
      const openId = `supabase:${supabaseUser.id}`;
      const account = upsertAccount({
        openId,
        channel: "supabase",
        email: supabaseUser.email ? normalizeEmail(supabaseUser.email) : null,
        phone: supabaseUser.phone ? normalizePhoneE164(supabaseUser.phone) : null,
        name: supabaseUser.user_metadata?.full_name || supabaseUser.user_metadata?.name
      });
      return {
        id: account.id,
        openId: account.openId,
        name: account.name,
        email: account.email,
        phone: account.phone,
        // Never grant admin privileges from a non-MFA Supabase session token.
        role: "user",
        loginMethod: "supabase",
        verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    } catch {
      return null;
    }
  }
}

// server/adminAuth.ts
var CHALLENGE_TTL_MS = 5 * 60 * 1e3;
var ADMIN_SESSION_TTL = "2h";
var MAX_OTP_ATTEMPTS2 = 5;
var claimedPasswordHash = null;
var claimedOwnerEmail = null;
var adminChallenges = /* @__PURE__ */ new Map();
function getSecretKey2() {
  return new TextEncoder().encode(ENV.authSecret);
}
function hashPasswordScrypt(password, salt) {
  const actualSalt = salt || crypto6.randomBytes(16).toString("hex");
  const derived = crypto6.scryptSync(password, actualSalt, 64).toString("hex");
  return { salt: actualSalt, derived };
}
function verifyPasswordHash(candidate, stored) {
  const computed = crypto6.scryptSync(candidate, stored.salt, 64);
  const expected = Buffer.from(stored.derived, "hex");
  if (computed.length !== expected.length) return false;
  return crypto6.timingSafeEqual(computed, expected);
}
function verifyPlainPasswordTimingSafe(candidate, expected) {
  const hashA = crypto6.createHash("sha256").update(candidate).digest();
  const hashB = crypto6.createHash("sha256").update(expected).digest();
  return crypto6.timingSafeEqual(hashA, hashB);
}
function hashOtp2(code, salt) {
  return crypto6.createHmac("sha256", salt).update(code).digest("hex");
}
function safeEqualHex2(a, b) {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto6.timingSafeEqual(bufA, bufB);
}
async function signAdminSessionToken(email, mfaVerified) {
  const user = {
    id: 0,
    openId: `admin:${email}`,
    name: "Administrateur NALIA",
    email,
    phone: null,
    role: "admin",
    loginMethod: "email",
    verifiedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const token = await new SignJWT2({
    sub: user.openId,
    uid: 0,
    name: user.name,
    email: user.email,
    phone: null,
    role: "admin",
    mfa: mfaVerified,
    adminSession: true,
    method: "email",
    verifiedAt: user.verifiedAt
  }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(ADMIN_SESSION_TTL).sign(getSecretKey2());
  return { token, user };
}
async function sendAdminOtpEmail(toEmail, code) {
  if (!ENV.resendApiKey) return false;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ENV.resendApiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: ENV.emailFrom,
        to: [toEmail],
        subject: "Votre code de connexion administrateur NALIA",
        text: `Bonjour,

Votre code de v\xE9rification \xE0 usage unique pour la console administrateur NALIA est : ${code}

Ce code expire dans 5 minutes.
Si vous n'\xEAtes pas \xE0 l'origine de cette demande, ignorez cet e-mail.`
      }),
      signal: AbortSignal.timeout(8e3)
    });
    if (!response.ok) {
      console.warn(`[NALIA Admin OTP] Envoi Resend \xE9chou\xE9 (HTTP ${response.status})`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(`[NALIA Admin OTP] Erreur r\xE9seau Resend (${safeDbErrorCode(error)})`);
    return false;
  }
}
async function saveChallenge(entry) {
  adminChallenges.set(entry.challengeId, entry);
  const db = await getDb();
  if (!db) return;
  try {
    const now = /* @__PURE__ */ new Date();
    await db.delete(adminAuthChallenges).where(lt2(adminAuthChallenges.expiresAt, now));
    await db.insert(adminAuthChallenges).values({
      challengeId: entry.challengeId,
      email: entry.email,
      otpSalt: entry.otpSalt,
      otpHash: entry.otpHash,
      attempts: entry.attempts,
      expiresAt: new Date(entry.expiresAt),
      createdAt: now
    });
  } catch (error) {
    console.warn(`[NALIA Admin OTP] Persistance challenge ignor\xE9e (${safeDbErrorCode(error)})`);
  }
}
async function loadChallenge(challengeId) {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select().from(adminAuthChallenges).where(eq7(adminAuthChallenges.challengeId, challengeId)).limit(1);
      if (rows[0]) {
        return {
          challengeId: rows[0].challengeId,
          email: rows[0].email,
          otpSalt: rows[0].otpSalt,
          otpHash: rows[0].otpHash,
          attempts: rows[0].attempts,
          expiresAt: rows[0].expiresAt.getTime()
        };
      }
    } catch {
    }
  }
  return adminChallenges.get(challengeId) ?? null;
}
async function updateChallengeAttempts(challengeId, attempts) {
  const local = adminChallenges.get(challengeId);
  if (local) local.attempts = attempts;
  const db = await getDb();
  if (!db) return;
  try {
    await db.update(adminAuthChallenges).set({ attempts }).where(eq7(adminAuthChallenges.challengeId, challengeId));
  } catch {
  }
}
async function deleteChallenge(challengeId) {
  adminChallenges.delete(challengeId);
  const db = await getDb();
  if (!db) return;
  try {
    await db.delete(adminAuthChallenges).where(eq7(adminAuthChallenges.challengeId, challengeId));
  } catch {
  }
}
function getAdminAuthStatus() {
  const envPasswordConfigured = Boolean(ENV.adminPassword.trim());
  const setupRequired = !envPasswordConfigured && !claimedPasswordHash;
  return {
    envPasswordConfigured,
    ownerEmailConfigured: Boolean(ENV.ownerEmail),
    supabaseConfigured: ENV.isSupabaseConfigured,
    emailOtpConfigured: ENV.isEmailOtpConfigured,
    setupRequired
  };
}
function setupInitialAdminPassword(input) {
  const rate = checkRateLimit(`admin-setup:${input.ip}`, 5, 15 * 60 * 1e3);
  if (!rate.allowed) throw new Error(`RATE_LIMITED:${rate.retryAfterSeconds}`);
  if (ENV.adminPassword.trim()) {
    throw new Error("ADMIN_LOCKED_BY_ENV");
  }
  if (claimedPasswordHash) {
    throw new Error("ADMIN_ALREADY_CONFIGURED");
  }
  const cleanEmail = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error("INVALID_EMAIL");
  }
  if (ENV.ownerEmail && cleanEmail !== ENV.ownerEmail) {
    throw new Error("INVALID_CREDENTIALS");
  }
  if (input.password.length < 10) {
    throw new Error("PASSWORD_TOO_SHORT");
  }
  claimedPasswordHash = hashPasswordScrypt(input.password);
  claimedOwnerEmail = ENV.ownerEmail || cleanEmail;
  return { ok: true };
}
async function verifyAdminPasswordAndSendOtp(input) {
  const ipRate = checkRateLimit(`admin-pwd-ip:${input.ip}`, 8, 15 * 60 * 1e3);
  if (!ipRate.allowed) throw new Error(`RATE_LIMITED:${ipRate.retryAfterSeconds}`);
  const cleanEmail = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error("INVALID_CREDENTIALS");
  }
  const emailRate = checkRateLimit(`admin-pwd-email:${cleanEmail}`, 6, 15 * 60 * 1e3);
  if (!emailRate.allowed) throw new Error(`RATE_LIMITED:${emailRate.retryAfterSeconds}`);
  const envPassword = ENV.adminPassword.trim();
  const allowedEmail = ENV.ownerEmail || claimedOwnerEmail || "";
  if (!envPassword && !claimedPasswordHash) {
    throw new Error("SETUP_REQUIRED");
  }
  const emailValid = !allowedEmail || verifyPlainPasswordTimingSafe(cleanEmail, allowedEmail);
  const passwordValid = envPassword ? verifyPlainPasswordTimingSafe(input.password, envPassword) : claimedPasswordHash ? verifyPasswordHash(input.password, claimedPasswordHash) : false;
  if (!emailValid || !passwordValid) {
    throw new Error("INVALID_CREDENTIALS");
  }
  if (!ENV.isEmailOtpConfigured) {
    const { token, user } = await signAdminSessionToken(cleanEmail, false);
    return { otpRequired: false, token, user };
  }
  const now = Date.now();
  for (const [id, entry] of adminChallenges) {
    if (entry.expiresAt <= now) adminChallenges.delete(id);
  }
  const challengeId = crypto6.randomBytes(24).toString("base64url");
  const otpSalt = crypto6.randomBytes(16).toString("hex");
  const code = String(crypto6.randomInt(1e5, 1e6));
  await saveChallenge({
    challengeId,
    email: cleanEmail,
    otpSalt,
    otpHash: hashOtp2(code, otpSalt),
    expiresAt: now + CHALLENGE_TTL_MS,
    attempts: 0
  });
  const emailSent = await sendAdminOtpEmail(cleanEmail, code);
  if (!emailSent && ENV.isProduction) {
    await deleteChallenge(challengeId);
    throw new Error("EMAIL_DELIVERY_FAILED");
  }
  const maskedEmail = cleanEmail.replace(/(^.).+(@.*$)/, "$1***$2");
  const canReturnPreview = !ENV.isProduction && !emailSent;
  if (canReturnPreview) {
    console.info(`[NALIA ADMIN OTP dev] ${maskedEmail} -> ${code}`);
  }
  return {
    otpRequired: true,
    challengeId,
    maskedEmail,
    expiresInSeconds: Math.round(CHALLENGE_TTL_MS / 1e3),
    supabaseMode: ENV.isSupabaseConfigured,
    emailSent,
    ...canReturnPreview ? { previewCode: code } : {}
  };
}
async function verifyAdminMfaOtp(input) {
  const rate = checkRateLimit(`admin-otp-ip:${input.ip}`, 15, 15 * 60 * 1e3);
  if (!rate.allowed) throw new Error(`RATE_LIMITED:${rate.retryAfterSeconds}`);
  const challenge = await loadChallenge(input.challengeId);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    await deleteChallenge(input.challengeId);
    throw new Error("OTP_EXPIRED");
  }
  if (challenge.attempts >= MAX_OTP_ATTEMPTS2) {
    await deleteChallenge(input.challengeId);
    throw new Error("OTP_LOCKED");
  }
  const cleanCode = input.code.replace(/\D/g, "");
  if (cleanCode.length !== 6) throw new Error("INVALID_CODE");
  const nextAttempts = challenge.attempts + 1;
  await updateChallengeAttempts(input.challengeId, nextAttempts);
  const candidateHash = hashOtp2(cleanCode, challenge.otpSalt);
  if (!safeEqualHex2(candidateHash, challenge.otpHash)) {
    if (nextAttempts >= MAX_OTP_ATTEMPTS2) await deleteChallenge(input.challengeId);
    throw new Error("OTP_MISMATCH");
  }
  await deleteChallenge(input.challengeId);
  return signAdminSessionToken(challenge.email, true);
}
async function verifyAdminMfaToken(rawHeader) {
  if (!rawHeader || !rawHeader.startsWith("Bearer ")) return null;
  const token = rawHeader.slice(7).trim();
  if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify2(token, getSecretKey2(), {
      algorithms: ["HS256"]
    });
    const isAdminSession = payload.mfa === true || payload.adminSession === true;
    if (payload.role !== "admin" || !isAdminSession) return null;
    const openId = typeof payload.sub === "string" ? payload.sub : "";
    const email = typeof payload.email === "string" ? payload.email : null;
    if (!openId || !email) return null;
    return {
      id: 0,
      openId,
      name: "Administrateur NALIA",
      email,
      phone: null,
      role: "admin",
      loginMethod: "email",
      verifiedAt: typeof payload.verifiedAt === "string" ? payload.verifiedAt : (/* @__PURE__ */ new Date()).toISOString()
    };
  } catch {
    return null;
  }
}

// server/routers.ts
import { and as and5, eq as eq8 } from "drizzle-orm";
import { z as z2 } from "zod";

// shared/const.ts
var COOKIE_NAME = "nalia_session";
var ONE_YEAR_MS = 1e3 * 60 * 60 * 24 * 365;
var UNAUTHED_ERR_MSG = "Connexion requise";
var NOT_ADMIN_ERR_MSG = "Acc\xE8s r\xE9serv\xE9 \xE0 l\u2019administrateur";

// server/_core/cookies.ts
function getSessionCookieOptions(_req) {
  return { httpOnly: true, path: "/", sameSite: "none", secure: true };
}

// server/_core/systemRouter.ts
import { z } from "zod";

// server/_core/trpc.ts
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
var SENSITIVE_ERROR_PATTERN = /failed query:|select\s+"|insert\s+into|update\s+"|delete\s+from|database_url|resend_api_key|admin_password|auth_secret|jwt_secret|cron_secret|saspay_webhook_secret|email_from|supabase\/migrations|\b(28P01|28000|42P01|42703|42501|42883|42704)\b|stack trace|at\s+\S+\s+\(/i;
var GENERIC_SERVER_ERROR = "Une erreur interne est survenue. Veuillez r\xE9essayer dans quelques instants.";
var t = initTRPC.context().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    const rawMessage = shape.message || "";
    const shouldMask = SENSITIVE_ERROR_PATTERN.test(rawMessage) || error.code === "INTERNAL_SERVER_ERROR" && !(error instanceof TRPCError && rawMessage && !SENSITIVE_ERROR_PATTERN.test(rawMessage));
    return {
      ...shape,
      message: shouldMask ? GENERIC_SERVER_ERROR : rawMessage,
      data: {
        code: shape.data.code,
        httpStatus: shape.data.httpStatus,
        path: shape.data.path
      }
    };
  }
});
var router = t.router;
var publicProcedure = t.procedure;
var requireUser = t.middleware(async (opts) => {
  const { ctx, next } = opts;
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }
  return next({
    ctx: {
      ...ctx,
      user: ctx.user
    }
  });
});
var protectedProcedure = t.procedure.use(requireUser);
var adminProcedure = t.procedure.use(
  t.middleware(async (opts) => {
    const { ctx, next } = opts;
    if (!ctx.user || ctx.user.role !== "admin" || !ctx.isAdminMfa) {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }
    return next({
      ctx: {
        ...ctx,
        user: ctx.user
      }
    });
  })
);

// server/_core/systemRouter.ts
var systemRouter = router({
  health: publicProcedure.input(
    z.object({
      timestamp: z.number().min(0, "timestamp cannot be negative")
    }).optional()
  ).query(() => ({
    ok: true
  }))
});

// server/routers.ts
import { TRPCError as TRPCError2 } from "@trpc/server";
var publicCode = z2.string().trim().min(3).max(32).transform((value) => value.toUpperCase());
var bookingDate = z2.string().regex(/^\d{4}-\d{2}-\d{2}$/);
var bookingTime = z2.string().regex(/^\d{2}:\d{2}$/);
function parseStartsAt(date, time) {
  const parsed = /* @__PURE__ */ new Date(`${date}T${time}:00.000Z`);
  if (Number.isNaN(parsed.getTime())) throw new TRPCError2({ code: "BAD_REQUEST", message: "Date et heure invalides." });
  return parsed;
}
function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) return fwd.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}
function toSafeInternalError(scope, error, userMessage) {
  if (error instanceof TRPCError2) return error;
  console.error(`[API] ${scope} failed (code=${safeDbErrorCode(error)})`);
  return new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: userMessage });
}
async function getOwnedSalonCodesForUser(userId) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({ publicCode: salons.publicCode }).from(salons).where(eq8(salons.ownerUserId, userId));
  return rows.map((row) => row.publicCode.toUpperCase());
}
async function getOwnedSalonForUser(userId, requestedSalonId) {
  const db = await getDb();
  if (!db) {
    throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Service momentan\xE9ment indisponible." });
  }
  const whereClause = requestedSalonId ? and5(eq8(salons.id, requestedSalonId), eq8(salons.ownerUserId, userId)) : eq8(salons.ownerUserId, userId);
  const rows = await db.select({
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
    createdAt: salons.createdAt
  }).from(salons).where(whereClause).limit(1);
  const salon = rows[0];
  if (!salon) {
    throw new TRPCError2({
      code: requestedSalonId ? "FORBIDDEN" : "NOT_FOUND",
      message: requestedSalonId ? "Vous ne pouvez pas modifier ce salon." : "Aucun salon associ\xE9 \xE0 ce compte."
    });
  }
  return { db, salon };
}
function toPublicBooking(value) {
  if (!value) return null;
  const durationMinutes = Math.max(
    15,
    Math.round((value.booking.endsAt.getTime() - value.booking.startsAt.getTime()) / 6e4)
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
    stylist: value.staff?.name || ("stylist" in value.booking ? value.booking.stylist : "\xC9quipe principale"),
    status: value.booking.status
  };
}
var appRouter = router({
  system: systemRouter,
  auth: router({
    config: publicProcedure.query(() => ({
      supabaseConfigured: ENV.isSupabaseConfigured
    })),
    me: publicProcedure.query((opts) => opts.ctx.user),
    requestOtp: publicProcedure.input(z2.object({
      channel: z2.enum(["email", "phone"]),
      identifier: z2.string().trim().min(5).max(254)
    })).mutation(async ({ input, ctx }) => {
      try {
        return await requestOtpCode({
          channel: input.channel,
          identifier: input.identifier,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "INVALID_IDENTIFIER") {
          throw new TRPCError2({
            code: "BAD_REQUEST",
            message: input.channel === "email" ? "Adresse e-mail invalide." : "Num\xE9ro de t\xE9l\xE9phone invalide."
          });
        }
        if (msg.startsWith("RATE_LIMITED:")) {
          const secs = msg.split(":")[1] || "60";
          throw new TRPCError2({
            code: "TOO_MANY_REQUESTS",
            message: `Trop de demandes. R\xE9essayez dans ${secs} secondes.`
          });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d\u2019envoyer le code OTP." });
      }
    }),
    verifyOtp: publicProcedure.input(z2.object({
      channel: z2.enum(["email", "phone"]),
      identifier: z2.string().trim().min(5).max(254),
      code: z2.string().trim().min(6).max(8),
      name: z2.string().trim().min(2).max(120).optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        return await verifyOtpCode({
          channel: input.channel,
          identifier: input.identifier,
          code: input.code,
          name: input.name,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        const messages = {
          INVALID_IDENTIFIER: "Identifiant invalide.",
          INVALID_CODE: "Le code OTP doit contenir 6 chiffres.",
          OTP_EXPIRED: "Ce code a expir\xE9. Demandez un nouveau code.",
          OTP_LOCKED: "Trop de tentatives. Demandez un nouveau code.",
          OTP_MISMATCH: "Code OTP incorrect."
        };
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques instants." });
        }
        if (messages[msg]) throw new TRPCError2({ code: "UNAUTHORIZED", message: messages[msg] });
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "V\xE9rification impossible." });
      }
    }),
    requestSignupOtp: publicProcedure.input(z2.object({
      phone: z2.string().trim().min(8).max(24),
      purpose: z2.enum(["signup", "reset"]).default("signup")
    })).mutation(async ({ input, ctx }) => {
      try {
        return await requestPhonePinOtp({
          phone: input.phone,
          purpose: input.purpose,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "INVALID_IDENTIFIER") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Num\xE9ro de t\xE9l\xE9phone invalide." });
        }
        if (msg === "ACCOUNT_EXISTS") {
          throw new TRPCError2({
            code: "CONFLICT",
            message: "Impossible de cr\xE9er un compte avec ce num\xE9ro. Essayez de vous connecter."
          });
        }
        if (msg === "ACCOUNT_NOT_FOUND") {
          throw new TRPCError2({
            code: "BAD_REQUEST",
            message: "Impossible de traiter cette demande. V\xE9rifiez le num\xE9ro saisi."
          });
        }
        if (msg.startsWith("RATE_LIMITED:")) {
          const secs = msg.split(":")[1] || "60";
          throw new TRPCError2({
            code: "TOO_MANY_REQUESTS",
            message: `Trop de demandes. R\xE9essayez dans ${secs} secondes.`
          });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d\u2019envoyer le code OTP." });
      }
    }),
    verifyPhoneOtp: publicProcedure.input(z2.object({
      phone: z2.string().trim().min(8).max(24),
      code: z2.string().trim().min(6).max(8),
      purpose: z2.enum(["signup", "reset"]).default("signup")
    })).mutation(async ({ input, ctx }) => {
      try {
        return await verifyPhonePinOtp({
          phone: input.phone,
          code: input.code,
          purpose: input.purpose,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        const messages = {
          INVALID_IDENTIFIER: "Num\xE9ro de t\xE9l\xE9phone invalide.",
          INVALID_CODE: "Le code OTP doit contenir 6 chiffres.",
          OTP_EXPIRED: "Ce code a expir\xE9. Demandez un nouveau code.",
          OTP_LOCKED: "Trop de tentatives. Demandez un nouveau code.",
          OTP_MISMATCH: "Code OTP incorrect."
        };
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques instants." });
        }
        if (messages[msg]) throw new TRPCError2({ code: "UNAUTHORIZED", message: messages[msg] });
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "V\xE9rification impossible." });
      }
    }),
    setSecretPin: publicProcedure.input(z2.object({
      setupToken: z2.string().min(20).max(2048),
      pin: z2.string().regex(/^\d{6}$/, "Le code secret doit contenir exactement 6 chiffres."),
      name: z2.string().trim().min(2).max(120).optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        return await completePhonePinSetup({
          setupToken: input.setupToken,
          pin: input.pin,
          name: input.name,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "INVALID_PIN") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Le code secret doit contenir exactement 6 chiffres." });
        }
        if (msg === "INVALID_SETUP_TOKEN") {
          throw new TRPCError2({ code: "UNAUTHORIZED", message: "La v\xE9rification a expir\xE9. Recommencez avec un nouveau code OTP." });
        }
        if (msg === "ACCOUNT_EXISTS") {
          throw new TRPCError2({ code: "CONFLICT", message: "Impossible de cr\xE9er ce compte. Essayez de vous connecter." });
        }
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques instants." });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d\u2019enregistrer le code secret." });
      }
    }),
    ticketPinStatus: publicProcedure.input(z2.object({
      reference: z2.string().trim().min(4).max(24),
      token: z2.string().min(20).max(128)
    })).query(async ({ input }) => {
      const record = await getPublicBooking(input.reference.toUpperCase(), input.token);
      if (!record) throw new TRPCError2({ code: "NOT_FOUND", message: "Ticket introuvable ou expir\xE9." });
      const hasAccount = await hasPhoneAccount(record.client.phone);
      const rawPhone = record.client.phone.trim();
      const maskedPhone = rawPhone.replace(/^(\+?\d{2,3})[\d\s-]+(\d{2})$/, "$1 \u2022\u2022\u2022\u2022 $2");
      return { hasAccount, maskedPhone };
    }),
    setupClientPinFromTicket: publicProcedure.input(z2.object({
      reference: z2.string().trim().min(4).max(24),
      token: z2.string().min(20).max(128),
      pin: z2.string().regex(/^\d{4}$/, "Choisissez exactement 4 chiffres.")
    })).mutation(async ({ input, ctx }) => {
      const record = await getPublicBooking(input.reference.toUpperCase(), input.token);
      if (!record) {
        throw new TRPCError2({ code: "NOT_FOUND", message: "Ticket introuvable ou expir\xE9." });
      }
      try {
        return await createClientPinFromTicket({
          phone: record.client.phone,
          name: record.client.name,
          pin: input.pin,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "ACCOUNT_EXISTS") {
          throw new TRPCError2({
            code: "CONFLICT",
            message: "Ce num\xE9ro est d\xE9j\xE0 prot\xE9g\xE9 par un code. Connectez-vous depuis la page Connexion."
          });
        }
        if (msg === "INVALID_PIN") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Choisissez exactement 4 chiffres." });
        }
        if (msg === "INVALID_IDENTIFIER") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Le num\xE9ro associ\xE9 \xE0 ce ticket est invalide." });
        }
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques minutes." });
        }
        throw toSafeInternalError("auth.setupClientPinFromTicket", error, "Impossible d\u2019activer le code PIN pour le moment.");
      }
    }),
    loginWithPin: publicProcedure.input(z2.object({
      phone: z2.string().trim().min(8).max(24),
      pin: z2.string().regex(/^(?:\d{4}|\d{6})$/, "Saisissez votre code PIN \xE0 4 ou 6 chiffres.")
    })).mutation(async ({ input, ctx }) => {
      try {
        return await loginWithPhonePin({
          phone: input.phone,
          pin: input.pin,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "INVALID_IDENTIFIER") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Num\xE9ro de t\xE9l\xE9phone invalide." });
        }
        if (msg === "INVALID_PIN") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Saisissez votre code PIN \xE0 4 ou 6 chiffres." });
        }
        if (msg === "PIN_LOCKED" || msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({
            code: "TOO_MANY_REQUESTS",
            message: "Trop d\u2019essais erron\xE9s. Patientez 15 minutes ou utilisez \xAB Code secret oubli\xE9 \xBB."
          });
        }
        if (msg === "ACCOUNT_PENDING") {
          throw new TRPCError2({
            code: "FORBIDDEN",
            message: "Votre compte est en attente de validation du paiement par l\u2019administrateur."
          });
        }
        if (msg === "INVALID_CREDENTIALS") {
          throw new TRPCError2({
            code: "UNAUTHORIZED",
            message: "Num\xE9ro ou code PIN incorrect."
          });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Connexion impossible." });
      }
    }),
    registerPending: publicProcedure.input(z2.object({
      phone: z2.string().trim().min(8).max(24),
      pin: z2.string().regex(/^\d{6}$/, "Le code secret doit contenir exactement 6 chiffres."),
      name: z2.string().trim().min(2).max(120),
      accountType: z2.enum(["user", "salon"]).default("user"),
      salonName: z2.string().trim().max(160).optional(),
      city: z2.string().trim().max(100).optional(),
      plan: z2.enum(["free", "monthly", "annual"]).optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        return await registerPendingAccount({
          ...input,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "INVALID_IDENTIFIER") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Num\xE9ro de t\xE9l\xE9phone invalide." });
        }
        if (msg === "INVALID_PIN") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Le code secret doit contenir exactement 6 chiffres." });
        }
        if (msg === "INVALID_NAME") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Indiquez votre pr\xE9nom et nom." });
        }
        if (msg === "ACCOUNT_EXISTS") {
          throw new TRPCError2({ code: "CONFLICT", message: "Impossible de cr\xE9er un compte avec ce num\xE9ro. Essayez de vous connecter." });
        }
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de demandes. Patientez quelques minutes." });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Inscription impossible pour le moment." });
      }
    }),
    changeOwnPin: protectedProcedure.input(z2.object({
      newPin: z2.string().regex(/^\d{6}$/, "Le nouveau code PIN doit contenir exactement 6 chiffres."),
      currentPin: z2.string().regex(/^\d{6}$/).optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        return await changeOwnPin({
          openId: ctx.user.openId,
          newPin: input.newPin,
          currentPin: input.currentPin,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "INVALID_PIN") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Le nouveau code PIN doit contenir exactement 6 chiffres." });
        }
        if (msg === "INVALID_CREDENTIALS") {
          throw new TRPCError2({ code: "UNAUTHORIZED", message: "Le code PIN actuel est incorrect." });
        }
        if (msg === "ACCOUNT_NOT_FOUND") {
          throw new TRPCError2({ code: "NOT_FOUND", message: "Compte introuvable." });
        }
        if (msg === "ACCOUNT_PENDING") {
          throw new TRPCError2({ code: "FORBIDDEN", message: "Votre compte est en attente de validation." });
        }
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques minutes." });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de modifier votre code PIN." });
      }
    }),
    claimAdmin: protectedProcedure.mutation(() => {
      throw new TRPCError2({
        code: "FORBIDDEN",
        message: "L\u2019acc\xE8s administrateur exige la double authentification (mot de passe + OTP e-mail) via /#admin."
      });
    }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true };
    })
  }),
  publicSalon: router({
    list: publicProcedure.query(async () => {
      try {
        return await listPublicSalons();
      } catch (error) {
        throw toSafeInternalError("publicSalon.list", error, "Impossible de charger la liste des salons pour le moment.");
      }
    }),
    byCode: publicProcedure.input(z2.object({ code: publicCode })).query(async ({ input }) => {
      let value;
      try {
        value = await getPublicSalon(input.code);
      } catch (error) {
        throw toSafeInternalError("publicSalon.byCode", error, "Impossible de charger ce salon pour le moment.");
      }
      if (!value) throw new TRPCError2({ code: "NOT_FOUND", message: "Salon introuvable ou non valid\xE9." });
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
        logoUrl: ws?.logoUrl,
        portfolioCategories: ws?.portfolioCategories ?? [],
        portfolioPhotos: ws?.portfolioPhotos ?? [],
        staff: ws ? toPublicStaff(ws.staff) : [],
        blockedRanges: ws?.blockedRanges ?? [],
        stylists: ws && ws.staff.length > 0 ? ws.staff.map((m) => m.name) : "stylists" in value.salon ? value.salon.stylists : [],
        services: value.services.map((service) => ({
          id: service.id,
          name: service.name,
          description: service.description ?? "",
          category: service.category,
          duration: service.durationMinutes,
          price: service.priceXof,
          photoUrl: servicePhotoMap?.get(service.id)
        }))
      };
    }),
    checkStatus: publicProcedure.input(z2.object({ code: publicCode })).query(async ({ input }) => {
      try {
        return await getPublicSalonStatus(input.code);
      } catch (error) {
        throw toSafeInternalError("publicSalon.checkStatus", error, "Impossible de v\xE9rifier ce code salon pour le moment.");
      }
    }),
    reservedStarts: publicProcedure.input(z2.object({ code: publicCode, from: z2.string().datetime(), to: z2.string().datetime() })).query(async ({ input }) => {
      try {
        const value = await getPublicSalon(input.code);
        if (!value) throw new TRPCError2({ code: "NOT_FOUND", message: "Salon introuvable ou non valid\xE9." });
        return await getReservedStarts(value.salon.id, new Date(input.from), new Date(input.to));
      } catch (error) {
        throw toSafeInternalError("publicSalon.reservedStarts", error, "Impossible de v\xE9rifier les cr\xE9neaux disponibles.");
      }
    }),
    reservedIntervals: publicProcedure.input(z2.object({ code: publicCode, from: z2.string().datetime(), to: z2.string().datetime(), staffId: z2.string().trim().max(64).optional() })).query(async ({ input }) => {
      try {
        const value = await getPublicSalon(input.code);
        if (!value) throw new TRPCError2({ code: "NOT_FOUND", message: "Salon introuvable ou non valid\xE9." });
        return await getReservedIntervals(value.salon.id, new Date(input.from), new Date(input.to), input.staffId);
      } catch (error) {
        throw toSafeInternalError("publicSalon.reservedIntervals", error, "Impossible de v\xE9rifier les disponibilit\xE9s.");
      }
    }),
    register: protectedProcedure.input(z2.object({
      name: z2.string().trim().min(2).max(160),
      city: z2.string().trim().min(2).max(100),
      address: z2.string().trim().max(255).default(""),
      phone: z2.string().trim().min(8).max(32),
      plan: z2.enum(["free", "monthly", "annual"]),
      description: z2.string().trim().max(1e3).optional()
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`salon-reg:${ctx.user.id}`, 5, 60 * 60 * 1e3);
      if (!rate.allowed) {
        throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de demandes d\u2019inscription salon. Patientez avant de r\xE9essayer." });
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
          description: input.description
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "NAME_INVALID" || msg === "CITY_INVALID") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Renseignez le nom et la ville du salon." });
        }
        if (msg === "OWNER_NOT_FOUND") {
          throw new TRPCError2({
            code: "UNAUTHORIZED",
            message: "Votre session a expir\xE9. Reconnectez-vous puis r\xE9essayez."
          });
        }
        throw toSafeInternalError("publicSalon.register", error, "Impossible d\u2019enregistrer ce salon.");
      }
    })
  }),
  booking: router({
    create: publicProcedure.input(z2.object({
      salonCode: publicCode,
      serviceId: z2.number().int().positive(),
      photoId: z2.string().trim().min(1).max(64).optional(),
      date: bookingDate,
      time: bookingTime,
      clientName: z2.string().trim().min(2).max(160),
      clientPhone: z2.string().trim().min(8).max(32),
      clientEmail: z2.string().email().max(320).optional().or(z2.literal("")),
      staffId: z2.string().trim().min(1).max(64).optional(),
      whatsappOptIn: z2.boolean().optional(),
      reminderMinutesBefore: z2.number().int().min(15).max(1440).optional()
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`booking:${getClientIp(ctx.req)}`, 15, 10 * 60 * 1e3);
      if (!rate.allowed) {
        throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de r\xE9servations. Patientez quelques minutes." });
      }
      try {
        const result = await createPublicBooking({
          publicCode: input.salonCode,
          serviceId: input.serviceId,
          photoId: input.photoId,
          clientName: input.clientName,
          clientPhone: input.clientPhone,
          clientEmail: input.clientEmail || ctx.user?.email || void 0,
          staffId: input.staffId,
          whatsappOptIn: input.whatsappOptIn,
          reminderMinutesBefore: input.reminderMinutesBefore,
          startsAt: parseStartsAt(input.date, input.time)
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
          endsAt: result.endsAt.toISOString()
        };
      } catch (error) {
        const code = error instanceof Error ? error.message : "UNKNOWN";
        const messages = {
          SALON_NOT_FOUND: { httpCode: "NOT_FOUND", message: "Ce salon n\u2019est plus disponible. Choisissez-en un autre." },
          SERVICE_NOT_FOUND: { httpCode: "NOT_FOUND", message: "Cette prestation n\u2019est plus disponible. Choisissez-en une autre." },
          PHOTO_NOT_FOUND: { httpCode: "BAD_REQUEST", message: "Ce mod\xE8le n\u2019appartient pas \xE0 ce salon. Choisissez une autre coiffure." },
          STAFF_NOT_FOUND: { httpCode: "BAD_REQUEST", message: "Cette g\xE9rante n\u2019appartient pas \xE0 ce salon. Choisissez-en une autre." },
          SLOT_UNAVAILABLE: { httpCode: "CONFLICT", message: "Ce cr\xE9neau vient d\u2019\xEAtre pris. Choisissez-en un autre." },
          PHONE_INVALID: { httpCode: "BAD_REQUEST", message: "V\xE9rifiez votre t\xE9l\xE9phone (8 chiffres minimum)." },
          NAME_INVALID: { httpCode: "BAD_REQUEST", message: "Indiquez votre pr\xE9nom." },
          DATE_IN_PAST: { httpCode: "BAD_REQUEST", message: "Ce cr\xE9neau est pass\xE9. Choisissez une heure \xE0 venir." }
        };
        const mapped = messages[code];
        if (mapped) throw new TRPCError2({ code: mapped.httpCode, message: mapped.message });
        throw toSafeInternalError("booking.create", error, "R\xE9servation impossible. R\xE9essayez dans un instant.");
      }
    }),
    byTicket: publicProcedure.input(z2.object({ reference: z2.string().trim().min(4).max(24), token: z2.string().min(20).max(128) })).query(async ({ input }) => {
      let booking;
      try {
        booking = toPublicBooking(await getPublicBooking(input.reference.toUpperCase(), input.token));
      } catch (error) {
        throw toSafeInternalError("booking.byTicket", error, "Impossible de consulter ce ticket pour le moment.");
      }
      if (!booking) throw new TRPCError2({ code: "NOT_FOUND", message: "Ticket introuvable ou lien expir\xE9." });
      return booking;
    }),
    myBookings: protectedProcedure.query(async ({ ctx }) => {
      if (!ctx.user.phone) return [];
      try {
        return await listBookingsForClientPhone(ctx.user.phone);
      } catch (error) {
        throw toSafeInternalError("booking.myBookings", error, "Impossible de r\xE9cup\xE9rer vos rendez-vous pour le moment.");
      }
    })
  }),
  notifications: router({
    list: publicProcedure.query(async ({ ctx }) => {
      try {
        const all = await listMockNotifications();
        let ownedSalonCodes;
        if (ctx.user && ctx.user.role !== "admin" && ctx.user.accountType === "salon") {
          ownedSalonCodes = await getOwnedSalonCodesForUser(Number(ctx.user.id));
        }
        return filterNotificationsForViewer(
          all,
          ctx.user ? { ...ctx.user, ownedSalonCodes } : null
        );
      } catch (error) {
        throw toSafeInternalError("notifications.list", error, "Impossible de charger les notifications.");
      }
    }),
    capabilities: publicProcedure.query(async () => getNotificationCapabilities()),
    vapidPublicKey: publicProcedure.query(() => ({
      configured: isWebPushConfigured(),
      publicKey: getVapidPublicKey()
    })),
    subscribePush: publicProcedure.input(z2.object({
      endpoint: z2.string().trim().min(10).max(2048),
      keys: z2.object({
        p256dh: z2.string().trim().min(20).max(255),
        auth: z2.string().trim().min(12).max(255)
      }),
      salonCode: z2.string().trim().max(32).optional(),
      clientPhone: z2.string().trim().max(32).optional(),
      reference: z2.string().trim().max(32).optional(),
      ticketToken: z2.string().trim().max(128).optional()
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`push-sub:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1e3);
      if (!rate.allowed) {
        throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de requ\xEAtes. Patientez quelques minutes." });
      }
      if (!isValidPushEndpoint(input.endpoint)) {
        throw new TRPCError2({ code: "BAD_REQUEST", message: "Adresse d\u2019abonnement notification invalide." });
      }
      if (!isValidBase64UrlKey(input.keys.p256dh, 20, 255) || !isValidBase64UrlKey(input.keys.auth, 12, 255)) {
        throw new TRPCError2({ code: "BAD_REQUEST", message: "Cl\xE9s d\u2019abonnement notification invalides." });
      }
      let scopeRole = "client";
      let salonId = null;
      let salonCode = null;
      let clientPhoneNormalized = null;
      let userId = null;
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
          salonCode = requestedCode && ownedCodes.includes(requestedCode) ? requestedCode : ownedCodes[0];
          const db = await getDb();
          if (db && salonCode) {
            const rows = await db.select({ id: salons.id }).from(salons).where(and5(eq8(salons.publicCode, salonCode), eq8(salons.ownerUserId, userId))).limit(1);
            salonId = rows[0]?.id ?? null;
          }
        }
      }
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
          userId
        });
      } catch (error) {
        throw toSafeInternalError("notifications.subscribePush", error, "Impossible d\u2019activer les notifications en arri\xE8re-plan.");
      }
    }),
    unsubscribePush: publicProcedure.input(z2.object({
      endpoint: z2.string().trim().min(10).max(2048)
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`push-unsub:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1e3);
      if (!rate.allowed) {
        throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de requ\xEAtes." });
      }
      return removePushSubscription(input.endpoint);
    }),
    listReminders: protectedProcedure.input(z2.object({ salonCode: z2.string().trim().max(32).optional() }).optional()).query(async ({ input, ctx }) => {
      try {
        const all = await listScheduledReminders();
        const targetCode = input?.salonCode?.trim().toUpperCase();
        if (ctx.user.role === "admin" && ctx.isAdminMfa) {
          return targetCode ? all.filter((r) => r.salonCode.toUpperCase() === targetCode) : all;
        }
        if (ctx.user.accountType === "salon") {
          const ownedCodes = await getOwnedSalonCodesForUser(Number(ctx.user.id));
          if (ownedCodes.length === 0) return [];
          const ownedSet = new Set(ownedCodes);
          if (targetCode) {
            if (!ownedSet.has(targetCode)) {
              throw new TRPCError2({ code: "FORBIDDEN", message: "Acc\xE8s refus\xE9 \xE0 ces rappels." });
            }
            return all.filter((r) => r.salonCode.toUpperCase() === targetCode);
          }
          return all.filter((r) => ownedSet.has(r.salonCode.toUpperCase()));
        }
        return [];
      } catch (error) {
        throw toSafeInternalError("notifications.listReminders", error, "Impossible de charger les rappels.");
      }
    }),
    scheduleReminder: publicProcedure.input(z2.object({
      reference: z2.string().trim().min(4).max(32),
      ticketToken: z2.string().min(20).max(128).optional(),
      salonCode: z2.string().trim().min(2).max(32),
      salonName: z2.string().trim().min(2).max(160),
      serviceName: z2.string().trim().min(2).max(160),
      clientName: z2.string().trim().min(2).max(160),
      clientPhone: z2.string().trim().min(8).max(32),
      startsAt: z2.string().min(10).max(64),
      minutesBefore: z2.number().int().min(15).max(1440).optional(),
      channel: z2.enum(["push", "whatsapp", "both"]).optional(),
      whatsappOptIn: z2.boolean().optional()
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`reminder-sched:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1e3);
      if (!rate.allowed) {
        throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de requ\xEAtes de rappel. Patientez quelques minutes." });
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
          throw new TRPCError2({ code: "FORBIDDEN", message: "Autorisation requise pour programmer ce rappel." });
        }
        const { ticketToken: _unused, ...safeInput } = input;
        return await scheduleBookingReminder(safeInput);
      } catch (error) {
        throw toSafeInternalError("notifications.scheduleReminder", error, "Impossible de programmer le rappel pour le moment.");
      }
    }),
    cancelReminder: publicProcedure.input(z2.object({
      reference: z2.string().trim().min(4).max(32),
      ticketToken: z2.string().min(20).max(128).optional()
    })).mutation(async ({ input, ctx }) => {
      const rate = checkRateLimit(`reminder-cancel:${getClientIp(ctx.req)}`, 30, 10 * 60 * 1e3);
      if (!rate.allowed) {
        throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de requ\xEAtes. Patientez quelques minutes." });
      }
      try {
        const cleanRef = input.reference.trim().toUpperCase();
        const isAdmin = Boolean(ctx.user?.role === "admin" && ctx.isAdminMfa);
        let authorized = isAdmin;
        if (!authorized && ctx.user?.accountType === "salon") {
          const ownedCodes = await getOwnedSalonCodesForUser(Number(ctx.user.id));
          const allReminders = await listScheduledReminders();
          const target = allReminders.find((r) => r.reference.toUpperCase() === cleanRef);
          authorized = Boolean(target && ownedCodes.includes(target.salonCode.toUpperCase()));
        }
        if (!authorized && input.ticketToken) {
          const match = await getPublicBooking(cleanRef, input.ticketToken);
          authorized = Boolean(match);
        }
        if (!authorized) {
          throw new TRPCError2({ code: "FORBIDDEN", message: "Autorisation requise pour annuler ce rappel." });
        }
        await cancelBookingReminder(cleanRef);
        return { ok: true };
      } catch (error) {
        throw toSafeInternalError("notifications.cancelReminder", error, "Impossible d\u2019annuler le rappel pour le moment.");
      }
    }),
    updatePolicy: adminProcedure.input(z2.object({
      autoEnabled: z2.boolean().optional(),
      minutesBefore: z2.number().int().min(15).max(1440).optional(),
      channel: z2.enum(["push", "whatsapp", "both"]).optional()
    })).mutation(async ({ input }) => updateReminderPolicy(input)),
    sendReminderNow: adminProcedure.input(z2.object({
      reference: z2.string().trim().min(4).max(32)
    })).mutation(async ({ input }) => {
      const updated = await dispatchReminderByReference(input.reference);
      if (!updated) throw new TRPCError2({ code: "NOT_FOUND", message: "Rappel introuvable ou annul\xE9." });
      return updated;
    }),
    send: adminProcedure.input(z2.object({
      title: z2.string().trim().min(2).max(120),
      body: z2.string().trim().min(2).max(600),
      audience: z2.enum(["all", "salons", "clients", "salon"]),
      salonCode: z2.string().trim().max(32).optional(),
      kind: z2.enum(["announcement", "booking_reminder", "system"]).default("announcement"),
      targetUrl: z2.string().max(240).refine((val) => !val || val.startsWith("/") && !val.startsWith("//") && !val.includes("\\"), "URL interne requise").optional()
    })).mutation(async ({ input }) => pushInAppNotification(input, { awaitWebPush: true }))
  }),
  salonDashboard: router({
    summary: protectedProcedure.query(async ({ ctx }) => {
      try {
        const { db, salon } = await getOwnedSalonForUser(Number(ctx.user.id));
        const [serviceRows, bookingRows, memberRows, workspaceMap, servicePhotoMap] = await Promise.all([
          db.select({
            id: services.id,
            salonId: services.salonId,
            name: services.name,
            description: services.description,
            category: services.category,
            durationMinutes: services.durationMinutes,
            priceXof: services.priceXof,
            active: services.active
          }).from(services).where(eq8(services.salonId, salon.id)),
          db.select({
            booking: bookings,
            client: clients,
            service: {
              id: services.id,
              name: services.name,
              durationMinutes: services.durationMinutes
            }
          }).from(bookings).innerJoin(clients, eq8(bookings.clientId, clients.id)).innerJoin(services, eq8(bookings.serviceId, services.id)).where(eq8(bookings.salonId, salon.id)),
          db.select({ member: salonMembers, user: users }).from(salonMembers).innerJoin(users, eq8(salonMembers.userId, users.id)).where(and5(eq8(salonMembers.salonId, salon.id), eq8(salonMembers.active, true))),
          loadWorkspaceMapForSalons([salon.id]),
          loadServicePhotosMap([salon.id])
        ]);
        const ws = workspaceMap.get(salon.id);
        const persistedStaff = (ws?.staff ?? []).map((member) => ({
          id: member.id,
          salonCode: salon.publicCode,
          name: member.name,
          email: member.email,
          phone: member.phone,
          role: member.role,
          pinHash: member.pinHash,
          availableDays: member.availableDays,
          availableSlots: member.availableSlots
        }));
        const memberStaff = memberRows.filter(({ member }) => member.role !== "principal").map(({ member, user }) => ({
          id: `member-${member.id}`,
          salonCode: salon.publicCode,
          name: user.name ?? "Gestionnaire",
          email: user.email ?? "",
          phone: user.phone ?? "",
          role: member.role === "principal" ? "Planning" : member.role,
          pinHash: void 0,
          availableDays: [1, 2, 3, 4, 5, 6],
          availableSlots: ["09:00", "10:30", "13:00", "14:30", "16:00"]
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
            requestedPlan: salon.plan,
            logoUrl: ws?.logoUrl,
            ...computeTrialInfo(salon.createdAt, salon.plan),
            portfolioCategories: ws?.portfolioCategories ?? [],
            portfolioPhotos: ws?.portfolioPhotos ?? [],
            services: serviceRows.map((service) => ({
              id: String(service.id),
              name: service.name,
              description: service.description ?? "",
              duration: service.durationMinutes,
              price: service.priceXof,
              category: service.category,
              photoUrl: servicePhotoMap.get(service.id),
              active: service.active
            }))
          },
          services: serviceRows.map((s) => ({ ...s, photoUrl: servicePhotoMap.get(s.id) })),
          bookings: bookingRows.map(({ booking, client, service }) => {
            const matchedStaff = ws?.staff.find((m) => m.id === booking.staffId);
            const actualDuration = Math.max(
              15,
              Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 6e4)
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
              stylist: matchedStaff?.name || "\xC9quipe principale",
              date: booking.startsAt.toISOString().slice(0, 10),
              time: booking.startsAt.toISOString().slice(11, 16),
              clientName: client.name,
              clientPhone: client.phone,
              status: booking.status
            };
          }),
          managers: [...persistedStaff, ...memberStaff],
          blockedRanges: (ws?.blockedRanges ?? []).map((r) => ({
            ...r,
            salonCode: salon.publicCode
          }))
        };
      } catch (error) {
        throw toSafeInternalError("salonDashboard.summary", error, "Impossible de charger votre tableau de bord pour le moment.");
      }
    }),
    requestPlanActivation: protectedProcedure.input(z2.object({
      plan: z2.enum(["monthly", "annual"])
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id));
        const label = input.plan === "annual" ? "Annuel (39 900 FCFA/an)" : "Mensuel (4 900 FCFA/mois)";
        await pushInAppNotification({
          title: `Paiement signal\xE9 \xB7 Pack ${input.plan === "annual" ? "Annuel" : "Mensuel"}`,
          body: `${salon.name} (${salon.city} \xB7 ${salon.publicCode}) signale avoir r\xE9gl\xE9 le forfait ${label}. Activez son pack dans l\u2019admin.`,
          audience: "salons",
          salonCode: salon.publicCode,
          kind: "system",
          targetUrl: "/#admin"
        });
        return { ok: true };
      } catch (error) {
        throw toSafeInternalError("salonDashboard.requestPlanActivation", error, "Impossible d\u2019envoyer votre demande pour le moment.");
      }
    }),
    updateLogo: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      logoUrl: z2.string().max(MAX_IMAGE_URL_LENGTH).nullable()
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await saveSalonLogo(salon.id, input.logoUrl);
      } catch (error) {
        if (error instanceof Error && error.message === "INVALID_IMAGE") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Format ou taille de logo invalide." });
        }
        throw toSafeInternalError("salonDashboard.updateLogo", error, "Impossible d\u2019enregistrer le logo pour le moment.");
      }
    }),
    setPortfolioCategories: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      categories: z2.array(z2.string().trim().min(1).max(80)).max(40)
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await saveSalonPortfolioCategories(salon.id, input.categories);
      } catch (error) {
        throw toSafeInternalError("salonDashboard.setPortfolioCategories", error, "Impossible d\u2019enregistrer les cat\xE9gories.");
      }
    }),
    addPortfolioPhoto: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      id: z2.string().trim().min(2).max(64).optional(),
      title: z2.string().trim().min(1).max(160),
      category: z2.string().trim().min(1).max(80),
      serviceType: z2.enum(["coiffure", "maquillage"]),
      linkedServiceId: z2.number().int().positive().nullable().optional(),
      imageUrl: z2.string().min(10).max(MAX_IMAGE_URL_LENGTH),
      durationMinutes: z2.number().int().min(15).max(720)
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await addSalonPortfolioPhoto(salon.id, input);
      } catch (error) {
        if (error instanceof Error && error.message === "INVALID_IMAGE") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Image invalide ou trop lourde." });
        }
        throw toSafeInternalError("salonDashboard.addPortfolioPhoto", error, "Impossible d\u2019enregistrer cette photo.");
      }
    }),
    updatePortfolioPhotoDuration: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      photoId: z2.string().trim().min(2).max(64),
      durationMinutes: z2.number().int().min(15).max(720)
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await updateSalonPortfolioPhotoDuration(salon.id, input.photoId, input.durationMinutes);
      } catch (error) {
        throw toSafeInternalError("salonDashboard.updatePortfolioPhotoDuration", error, "Impossible de modifier la dur\xE9e.");
      }
    }),
    deletePortfolioPhoto: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      photoId: z2.string().trim().min(2).max(64)
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await deleteSalonPortfolioPhoto(salon.id, input.photoId);
      } catch (error) {
        throw toSafeInternalError("salonDashboard.deletePortfolioPhoto", error, "Impossible de supprimer cette photo.");
      }
    }),
    upsertStaff: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      id: z2.string().trim().min(2).max(64).optional(),
      name: z2.string().trim().min(2).max(120),
      email: z2.string().trim().max(320).optional(),
      phone: z2.string().trim().max(32).optional(),
      role: z2.enum(["Planning", "Accueil", "Client\xE8le", "Catalogue"]),
      pinHash: z2.string().max(256).optional(),
      availableDays: z2.array(z2.number().int().min(0).max(6)).max(7).optional(),
      availableSlots: z2.array(z2.string().regex(/^\d{2}:\d{2}$/)).max(32).optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await upsertSalonStaffMember(salon.id, input);
      } catch (error) {
        throw toSafeInternalError("salonDashboard.upsertStaff", error, "Impossible d\u2019enregistrer cette g\xE9rante.");
      }
    }),
    updateStaff: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      id: z2.string().trim().min(2).max(64),
      role: z2.enum(["Planning", "Accueil", "Client\xE8le", "Catalogue"]).optional(),
      pinHash: z2.string().max(256).optional(),
      availableDays: z2.array(z2.number().int().min(0).max(6)).max(7).optional(),
      availableSlots: z2.array(z2.string().regex(/^\d{2}:\d{2}$/)).max(32).optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await updateSalonStaffPatch(salon.id, input.id, input);
      } catch (error) {
        throw toSafeInternalError("salonDashboard.updateStaff", error, "Impossible de mettre \xE0 jour cette g\xE9rante.");
      }
    }),
    deleteStaff: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      id: z2.string().trim().min(2).max(64)
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await deleteSalonStaffMember(salon.id, input.id);
      } catch (error) {
        throw toSafeInternalError("salonDashboard.deleteStaff", error, "Impossible de retirer cette g\xE9rante.");
      }
    }),
    addBlockedRange: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      id: z2.string().trim().min(2).max(64).optional(),
      managerName: z2.string().trim().min(1).max(120),
      date: bookingDate,
      startTime: bookingTime,
      endTime: bookingTime,
      reason: z2.string().trim().max(240).optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await addSalonBlockedRange(salon.id, input);
      } catch (error) {
        throw toSafeInternalError("salonDashboard.addBlockedRange", error, "Impossible de bloquer cette plage horaire.");
      }
    }),
    deleteBlockedRange: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      id: z2.string().trim().min(2).max(64)
    })).mutation(async ({ input, ctx }) => {
      try {
        const { salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        return await deleteSalonBlockedRange(salon.id, input.id);
      } catch (error) {
        throw toSafeInternalError("salonDashboard.deleteBlockedRange", error, "Impossible de d\xE9bloquer cette plage.");
      }
    }),
    createService: protectedProcedure.input(z2.object({
      salonId: z2.number().int().positive(),
      name: z2.string().trim().min(2).max(160),
      description: z2.string().max(2e3).default(""),
      category: z2.enum(["coiffure", "maquillage"]),
      priceXof: z2.number().int().nonnegative(),
      durationMinutes: z2.number().int().min(5).max(720),
      photoUrl: z2.string().max(MAX_IMAGE_URL_LENGTH).nullable().optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        const { db, salon } = await getOwnedSalonForUser(Number(ctx.user.id), input.salonId);
        const inserted = await db.insert(services).values({
          salonId: salon.id,
          name: input.name,
          description: input.description || "Prestation r\xE9alis\xE9e sur rendez-vous.",
          category: input.category,
          durationMinutes: input.durationMinutes,
          priceXof: input.priceXof,
          active: true
        }).returning({
          id: services.id,
          name: services.name,
          description: services.description,
          category: services.category,
          durationMinutes: services.durationMinutes,
          priceXof: services.priceXof,
          active: services.active
        });
        const created = inserted[0];
        let savedPhotoUrl;
        if (input.photoUrl) {
          const res = await saveServicePhoto(salon.id, created.id, input.photoUrl).catch(() => ({ photoUrl: void 0 }));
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
          active: created.active
        };
      } catch (error) {
        throw toSafeInternalError("salonDashboard.createService", error, "Impossible d\u2019ajouter cette prestation pour le moment.");
      }
    }),
    updateService: protectedProcedure.input(z2.object({
      id: z2.number().int().positive(),
      name: z2.string().trim().min(2).max(160),
      description: z2.string().max(2e3),
      category: z2.enum(["coiffure", "maquillage"]).optional(),
      priceXof: z2.number().int().nonnegative(),
      durationMinutes: z2.number().int().min(5).max(720),
      active: z2.boolean(),
      photoUrl: z2.string().max(MAX_IMAGE_URL_LENGTH).nullable().optional()
    })).mutation(async ({ input, ctx }) => {
      try {
        const db = await getDb();
        if (!db) throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Service momentan\xE9ment indisponible." });
        const salonsOwned = await db.select({ id: salons.id }).from(salons).where(eq8(salons.ownerUserId, Number(ctx.user.id))).limit(10);
        const serviceRows = await db.select({ salonId: services.salonId }).from(services).where(eq8(services.id, input.id)).limit(1);
        const targetSalonId = serviceRows[0]?.salonId;
        if (!targetSalonId || !salonsOwned.some((item) => item.id === targetSalonId)) {
          throw new TRPCError2({ code: "FORBIDDEN", message: "Vous ne pouvez pas modifier cette prestation." });
        }
        await db.update(services).set({
          name: input.name,
          description: input.description,
          ...input.category ? { category: input.category } : {},
          priceXof: input.priceXof,
          durationMinutes: input.durationMinutes,
          active: input.active,
          updatedAt: /* @__PURE__ */ new Date()
        }).where(eq8(services.id, input.id));
        if (input.photoUrl !== void 0) {
          await saveServicePhoto(targetSalonId, input.id, input.photoUrl).catch(() => void 0);
        }
        return { success: true };
      } catch (error) {
        throw toSafeInternalError("salonDashboard.updateService", error, "Impossible de modifier cette prestation pour le moment.");
      }
    }),
    deleteService: protectedProcedure.input(z2.object({ id: z2.number().int().positive() })).mutation(async ({ input, ctx }) => {
      try {
        const db = await getDb();
        if (!db) throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Service momentan\xE9ment indisponible." });
        const salonsOwned = await db.select({ id: salons.id }).from(salons).where(eq8(salons.ownerUserId, Number(ctx.user.id))).limit(10);
        const serviceRows = await db.select({ salonId: services.salonId }).from(services).where(eq8(services.id, input.id)).limit(1);
        if (!serviceRows[0] || !salonsOwned.some((item) => item.id === serviceRows[0].salonId)) {
          throw new TRPCError2({ code: "FORBIDDEN", message: "Vous ne pouvez pas supprimer cette prestation." });
        }
        const linkedBookings = await db.select({ id: bookings.id }).from(bookings).where(eq8(bookings.serviceId, input.id)).limit(1);
        if (linkedBookings[0]) {
          await db.update(services).set({ active: false, updatedAt: /* @__PURE__ */ new Date() }).where(eq8(services.id, input.id));
          return { success: true, archived: true };
        }
        await db.delete(services).where(eq8(services.id, input.id));
        return { success: true, archived: false };
      } catch (error) {
        throw toSafeInternalError("salonDashboard.deleteService", error, "Impossible de supprimer cette prestation pour le moment.");
      }
    }),
    updateBookingStatus: protectedProcedure.input(z2.object({
      reference: z2.string().trim().min(4).max(24),
      status: z2.enum(["confirmed", "checked_in", "cancelled"])
    })).mutation(async ({ input, ctx }) => {
      try {
        const db = await getDb();
        if (!db) throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Service momentan\xE9ment indisponible." });
        const ownedSalons = await db.select({ id: salons.id }).from(salons).where(eq8(salons.ownerUserId, Number(ctx.user.id)));
        const ownedIds = new Set(ownedSalons.map((item) => item.id));
        const rows = await db.select({ id: bookings.id, salonId: bookings.salonId }).from(bookings).where(eq8(bookings.reference, input.reference.toUpperCase())).limit(1);
        const row = rows[0];
        if (!row || !ownedIds.has(row.salonId)) {
          throw new TRPCError2({ code: "NOT_FOUND", message: "Ticket introuvable pour ce salon." });
        }
        await db.update(bookings).set({
          status: input.status,
          checkedInAt: input.status === "checked_in" ? /* @__PURE__ */ new Date() : null,
          updatedAt: /* @__PURE__ */ new Date()
        }).where(eq8(bookings.id, row.id));
        return { success: true, status: input.status };
      } catch (error) {
        throw toSafeInternalError("salonDashboard.updateBookingStatus", error, "Impossible de mettre \xE0 jour ce rendez-vous.");
      }
    }),
    checkIn: protectedProcedure.input(z2.object({ reference: z2.string().trim().min(4).max(24), token: z2.string().min(20).max(128).optional() })).mutation(async ({ input, ctx }) => {
      try {
        const db = await getDb();
        if (!db) throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Service momentan\xE9ment indisponible." });
        const ownedSalons = await db.select({ id: salons.id }).from(salons).where(eq8(salons.ownerUserId, Number(ctx.user.id)));
        const ownedIds = new Set(ownedSalons.map((item) => item.id));
        const rows = await db.select({ booking: bookings, client: clients }).from(bookings).innerJoin(clients, eq8(bookings.clientId, clients.id)).where(eq8(bookings.reference, input.reference.toUpperCase())).limit(1);
        const row = rows[0];
        if (!row || !ownedIds.has(row.booking.salonId)) throw new TRPCError2({ code: "NOT_FOUND", message: "Ticket introuvable pour ce salon." });
        if (row.booking.status !== "confirmed") throw new TRPCError2({ code: "CONFLICT", message: "Ce ticket a d\xE9j\xE0 \xE9t\xE9 point\xE9 ou annul\xE9." });
        if (row.booking.startsAt.toISOString().slice(0, 10) !== (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)) throw new TRPCError2({ code: "CONFLICT", message: "Ce ticket ne peut \xEAtre point\xE9 qu\u2019\xE0 la date du rendez-vous." });
        await db.update(bookings).set({ status: "checked_in", checkedInAt: /* @__PURE__ */ new Date(), updatedAt: /* @__PURE__ */ new Date() }).where(eq8(bookings.id, row.booking.id));
        return { success: true };
      } catch (error) {
        throw toSafeInternalError("salonDashboard.checkIn", error, "Impossible de pointer ce ticket pour le moment.");
      }
    })
  }),
  adminAuth: router({
    status: publicProcedure.query(() => getAdminAuthStatus()),
    setupPassword: publicProcedure.input(z2.object({
      email: z2.string().trim().email().max(254),
      password: z2.string().min(10).max(160)
    })).mutation(({ input, ctx }) => {
      try {
        return setupInitialAdminPassword({
          email: input.email,
          password: input.password,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        const messages = {
          ADMIN_LOCKED_BY_ENV: "La configuration administrateur est d\xE9j\xE0 verrouill\xE9e c\xF4t\xE9 serveur.",
          ADMIN_ALREADY_CONFIGURED: "Le mot de passe administrateur est d\xE9j\xE0 configur\xE9.",
          INVALID_EMAIL: "Adresse e-mail invalide.",
          INVALID_CREDENTIALS: "Cette adresse n\u2019est pas autoris\xE9e.",
          PASSWORD_TOO_SHORT: "Le mot de passe doit contenir au moins 10 caract\xE8res."
        };
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. R\xE9essayez plus tard." });
        }
        if (messages[msg]) throw new TRPCError2({ code: "FORBIDDEN", message: messages[msg] });
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Configuration impossible." });
      }
    }),
    verifyPassword: publicProcedure.input(z2.object({
      email: z2.string().trim().email().max(254),
      password: z2.string().min(1).max(160)
    })).mutation(async ({ input, ctx }) => {
      try {
        return await verifyAdminPasswordAndSendOtp({
          email: input.email,
          password: input.password,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "SETUP_REQUIRED") {
          throw new TRPCError2({ code: "PRECONDITION_FAILED", message: "Configurez d\u2019abord le mot de passe administrateur." });
        }
        if (msg === "EMAIL_DELIVERY_FAILED") {
          throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible d\u2019envoyer le code de v\xE9rification par e-mail pour le moment." });
        }
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez quelques minutes." });
        }
        throw new TRPCError2({ code: "UNAUTHORIZED", message: "Identifiants administrateur invalides." });
      }
    }),
    verifyOtp: publicProcedure.input(z2.object({
      challengeId: z2.string().min(16).max(128),
      code: z2.string().trim().min(6).max(8)
    })).mutation(async ({ input, ctx }) => {
      try {
        return await verifyAdminMfaOtp({
          challengeId: input.challengeId,
          code: input.code,
          ip: getClientIp(ctx.req)
        });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        const messages = {
          OTP_EXPIRED: "Ce code a expir\xE9. Recommencez la connexion.",
          OTP_LOCKED: "Trop de tentatives erron\xE9es. Recommencez la connexion.",
          INVALID_CODE: "Saisissez le code \xE0 6 chiffres.",
          OTP_MISMATCH: "Code OTP administrateur incorrect."
        };
        if (msg.startsWith("RATE_LIMITED:")) {
          throw new TRPCError2({ code: "TOO_MANY_REQUESTS", message: "Trop de tentatives. Patientez." });
        }
        if (messages[msg]) throw new TRPCError2({ code: "UNAUTHORIZED", message: messages[msg] });
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "V\xE9rification impossible." });
      }
    })
  }),
  admin: router({
    listSalons: adminProcedure.query(async () => {
      try {
        return await listAllSalonsForAdmin();
      } catch (error) {
        console.error(`[Admin] listSalons failed (${safeDbErrorCode(error)})`);
        throw new TRPCError2({
          code: "INTERNAL_SERVER_ERROR",
          message: describeDbQueryError(error, "les salons")
        });
      }
    }),
    listBookings: adminProcedure.query(async () => {
      try {
        return await listAllBookingsForAdmin();
      } catch (error) {
        console.error(`[Admin] listBookings failed (${safeDbErrorCode(error)})`);
        throw new TRPCError2({
          code: "INTERNAL_SERVER_ERROR",
          message: describeDbQueryError(error, "les r\xE9servations")
        });
      }
    }),
    listPayments: adminProcedure.query(async () => {
      try {
        return await listSubscriptionPaymentsForAdmin();
      } catch (error) {
        console.error(`[Admin] listPayments failed (${safeDbErrorCode(error)})`);
        throw new TRPCError2({
          code: "INTERNAL_SERVER_ERROR",
          message: describeDbQueryError(error, "les paiements")
        });
      }
    }),
    updateBookingStatus: adminProcedure.input(z2.object({
      reference: z2.string().trim().min(4).max(32),
      status: z2.enum(["confirmed", "checked_in", "cancelled"])
    })).mutation(async ({ input }) => {
      try {
        return await updateBookingStatusByAdmin(input.reference, input.status);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "BOOKING_NOT_FOUND") {
          throw new TRPCError2({ code: "NOT_FOUND", message: "R\xE9servation introuvable." });
        }
        console.error(`[Admin] updateBookingStatus failed (${safeDbErrorCode(error)})`);
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: describeDbQueryError(error, "la r\xE9servation") });
      }
    }),
    pendingSalons: adminProcedure.query(async () => {
      let all;
      try {
        all = await listAllSalonsForAdmin();
      } catch (error) {
        console.error(`[Admin] pendingSalons failed (${safeDbErrorCode(error)})`);
        throw new TRPCError2({
          code: "INTERNAL_SERVER_ERROR",
          message: describeDbQueryError(error, "les salons en attente")
        });
      }
      return all.filter((salon) => salon.status === "pending").map((salon) => ({
        id: String(salon.id),
        dbId: salon.id,
        name: salon.name,
        code: salon.code,
        city: salon.city,
        address: salon.address,
        phone: salon.phone,
        submittedAt: salon.submittedAt,
        status: salon.status
      }));
    }),
    decideSalon: adminProcedure.input(z2.object({ id: z2.number().int().positive(), status: z2.enum(["approved", "rejected", "suspended"]) })).mutation(async ({ input }) => {
      try {
        return await decideSalonInDb(input.id, input.status);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "SALON_NOT_FOUND") {
          throw new TRPCError2({ code: "NOT_FOUND", message: "Salon introuvable." });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de mettre \xE0 jour ce salon." });
      }
    }),
    updateSalonPlan: adminProcedure.input(z2.object({
      id: z2.number().int().positive(),
      plan: z2.enum(["free", "monthly", "annual"])
    })).mutation(async ({ input }) => {
      try {
        return await updateSalonPlanInDb(input.id, input.plan);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "SALON_NOT_FOUND") {
          throw new TRPCError2({ code: "NOT_FOUND", message: "Salon introuvable." });
        }
        throw toSafeInternalError("admin.updateSalonPlan", error, "Impossible d\u2019activer ce forfait pour le moment.");
      }
    }),
    listAccounts: adminProcedure.query(async () => {
      try {
        return await listAccountsForAdmin();
      } catch (error) {
        throw toSafeInternalError("admin.listAccounts", error, "Impossible de charger les comptes pour le moment.");
      }
    }),
    createAccount: adminProcedure.input(z2.object({
      phone: z2.string().trim().min(8).max(24),
      pin: z2.string().regex(/^\d{6}$/, "Le code PIN doit contenir exactement 6 chiffres."),
      name: z2.string().trim().min(2).max(120),
      accountType: z2.enum(["user", "salon"]),
      salonName: z2.string().trim().max(160).optional(),
      city: z2.string().trim().max(100).optional(),
      plan: z2.enum(["free", "monthly", "annual"]).optional()
    })).mutation(async ({ input }) => {
      try {
        return await createAccountByAdmin(input);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "INVALID_IDENTIFIER") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Num\xE9ro de t\xE9l\xE9phone invalide." });
        }
        if (msg === "INVALID_PIN") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Le code PIN doit contenir exactement 6 chiffres." });
        }
        if (msg === "INVALID_NAME") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Indiquez un nom valide (au moins 2 caract\xE8res)." });
        }
        if (msg === "ACCOUNT_EXISTS") {
          throw new TRPCError2({ code: "CONFLICT", message: "Un compte existe d\xE9j\xE0 avec ce num\xE9ro." });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de cr\xE9er le compte." });
      }
    }),
    resetAccountPin: adminProcedure.input(z2.object({
      openId: z2.string().min(4).max(128),
      pin: z2.string().regex(/^\d{6}$/, "Le code PIN doit contenir exactement 6 chiffres.")
    })).mutation(async ({ input }) => {
      try {
        return await resetAccountPinByAdmin(input);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "ACCOUNT_NOT_FOUND") {
          throw new TRPCError2({ code: "NOT_FOUND", message: "Compte introuvable." });
        }
        if (msg === "INVALID_PIN") {
          throw new TRPCError2({ code: "BAD_REQUEST", message: "Le code PIN doit contenir exactement 6 chiffres." });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de mettre \xE0 jour le code PIN." });
      }
    }),
    setAccountStatus: adminProcedure.input(z2.object({
      openId: z2.string().min(4).max(128),
      status: z2.enum(["active", "pending_approval", "rejected"])
    })).mutation(async ({ input }) => {
      try {
        return await setAccountStatusByAdmin(input);
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "ACCOUNT_NOT_FOUND") {
          throw new TRPCError2({ code: "NOT_FOUND", message: "Compte introuvable." });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de mettre \xE0 jour le statut." });
      }
    }),
    deleteAccount: adminProcedure.input(z2.object({
      openId: z2.string().min(4).max(128)
    })).mutation(async ({ input }) => {
      try {
        await deleteAccountByAdmin(input);
        return { success: true };
      } catch (error) {
        const msg = error instanceof Error ? error.message : "UNKNOWN";
        if (msg === "ACCOUNT_NOT_FOUND") {
          throw new TRPCError2({ code: "NOT_FOUND", message: "Compte introuvable." });
        }
        if (msg === "HAS_LINKED_DATA") {
          throw new TRPCError2({ code: "CONFLICT", message: "Ce compte poss\xE8de des r\xE9servations li\xE9es : refusez l\u2019acc\xE8s au lieu de supprimer." });
        }
        throw new TRPCError2({ code: "INTERNAL_SERVER_ERROR", message: "Impossible de supprimer le compte." });
      }
    })
  })
});

// server/_core/context.ts
async function createContext(opts) {
  const authHeader = opts.req.headers.authorization;
  const now = /* @__PURE__ */ new Date();
  const adminUser = await verifyAdminMfaToken(authHeader);
  if (adminUser) {
    return {
      req: opts.req,
      res: opts.res,
      isAdminMfa: true,
      user: {
        id: adminUser.id,
        openId: adminUser.openId,
        name: adminUser.name,
        email: adminUser.email,
        phone: adminUser.phone,
        pinSalt: null,
        pinHash: null,
        accountType: "user",
        accountStatus: "active",
        loginMethod: adminUser.loginMethod,
        teamRole: null,
        role: "admin",
        createdAt: now,
        updatedAt: now,
        lastSignedIn: now
      }
    };
  }
  const verified = await verifyBearerToken(authHeader);
  const user = verified ? {
    id: verified.id,
    openId: verified.openId,
    name: verified.name,
    email: verified.email,
    phone: verified.phone,
    pinSalt: null,
    pinHash: null,
    accountType: verified.accountType ?? "user",
    accountStatus: "active",
    loginMethod: verified.loginMethod,
    teamRole: verified.mustChangePin ? "pin_reset_required" : null,
    role: "user",
    createdAt: now,
    updatedAt: now,
    lastSignedIn: now
  } : null;
  return {
    req: opts.req,
    res: opts.res,
    isAdminMfa: false,
    user
  };
}

// server/_core/app.ts
function createApiApp() {
  const app2 = express();
  app2.disable("x-powered-by");
  app2.set("trust proxy", 1);
  app2.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    if (ENV.isProduction || req.headers["x-forwarded-proto"] === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    if (req.path === "/sw.js" || req.path.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    }
    next();
  });
  app2.use("/api/trpc", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
      const sendTrpcForbidden = (message) => {
        const isBatch = String(req.originalUrl || "").includes("batch=1");
        const errPayload = {
          error: {
            json: {
              message,
              code: -32003,
              data: { code: "FORBIDDEN", httpStatus: 403 }
            }
          }
        };
        return res.status(403).json(isBatch ? [errPayload] : errPayload);
      };
      const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
      const origin = req.headers.origin;
      if (origin && typeof origin === "string" && secFetchSite !== "same-origin") {
        try {
          const originHost = new URL(origin).host.toLowerCase();
          const fwdHost = typeof req.headers["x-forwarded-host"] === "string" ? req.headers["x-forwarded-host"].split(",")[0].trim().toLowerCase() : "";
          const reqHost = (req.headers.host || "").toLowerCase();
          let appHost = "";
          if (ENV.appUrl) {
            try {
              appHost = new URL(ENV.appUrl).host.toLowerCase();
            } catch {
              appHost = "";
            }
          }
          const isSamePreviewProxy = !ENV.isProduction && (reqHost.startsWith("127.0.0.1:") || reqHost.startsWith("localhost:")) && (originHost === reqHost || originHost.endsWith(".run.app"));
          const allowed = fwdHost && originHost === fwdHost || reqHost && originHost === reqHost || appHost && originHost === appHost || isSamePreviewProxy;
          if (!allowed) {
            return sendTrpcForbidden("Requ\xEAte cross-origin refus\xE9e.");
          }
        } catch {
          return sendTrpcForbidden("Origine invalide.");
        }
      }
    }
    next();
  });
  app2.post(
    "/api/webhooks/saspay",
    express.raw({ type: "application/json", limit: "256kb" }),
    (req, res) => {
      const secret = process.env.SASPAY_WEBHOOK_SECRET?.trim();
      if (!secret) {
        return res.status(503).json({ error: "Service de notification indisponible." });
      }
      const sigHeader = typeof req.headers["x-saspay-signature"] === "string" && req.headers["x-saspay-signature"] || typeof req.headers["x-webhook-signature"] === "string" && req.headers["x-webhook-signature"] || "";
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!sigHeader || rawBody.length === 0) {
        return res.status(401).json({ error: "Signature manquante." });
      }
      const expectedHex = crypto7.createHmac("sha256", secret).update(rawBody).digest("hex");
      const providedHex = sigHeader.replace(/^sha256=/i, "").trim().toLowerCase();
      if (!/^[0-9a-f]+$/.test(providedHex)) {
        return res.status(401).json({ error: "Signature invalide." });
      }
      const bufA = Buffer.from(expectedHex, "hex");
      const bufB = Buffer.from(providedHex, "hex");
      if (bufA.length !== bufB.length || !crypto7.timingSafeEqual(bufA, bufB)) {
        return res.status(401).json({ error: "Signature invalide." });
      }
      try {
        const event = JSON.parse(rawBody.toString("utf8"));
        console.info("[SasPay webhook]", typeof event.event === "string" ? event.event.slice(0, 40) : "unknown", typeof event.status === "string" ? event.status.slice(0, 24) : "n/a");
        return res.status(200).json({ received: true });
      } catch {
        return res.status(400).json({ error: "Charge utile invalide." });
      }
    }
  );
  app2.use(express.json({ limit: "2mb" }));
  app2.use(express.urlencoded({ limit: "2mb", extended: true }));
  app2.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app2.get("/api/cron/reminders", async (req, res) => {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (!cronSecret) {
      return res.status(503).json({ error: "Service de planification indisponible." });
    }
    const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const provided = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const hashA = crypto7.createHash("sha256").update(provided).digest();
    const hashB = crypto7.createHash("sha256").update(cronSecret).digest();
    if (!provided || !crypto7.timingSafeEqual(hashA, hashB)) {
      return res.status(401).json({ error: "Non autoris\xE9." });
    }
    try {
      const processed = await runDueRemindersTick();
      return res.status(200).json({ ok: true, processed });
    } catch (error) {
      console.error(`[Cron reminders] (${safeDbErrorCode(error)})`);
      return res.status(500).json({ error: "Erreur lors du traitement des rappels." });
    }
  });
  app2.get("/api/notifications/stream", async (req, res) => {
    let viewer = null;
    try {
      const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : void 0;
      if (authHeader) {
        const adminUser = await verifyAdminMfaToken(authHeader);
        if (adminUser) {
          viewer = { role: "admin", accountType: "user" };
        } else {
          const regularUser = await verifyBearerToken(authHeader);
          if (regularUser) {
            const ownedSalonCodes = [];
            if (regularUser.accountType === "salon") {
              const db = await getDb();
              if (db) {
                const rows = await db.select({ publicCode: salons.publicCode }).from(salons).where(eq9(salons.ownerUserId, Number(regularUser.id)));
                for (const r of rows) ownedSalonCodes.push(r.publicCode.toUpperCase());
              }
            }
            viewer = {
              role: "user",
              accountType: regularUser.accountType,
              ownedSalonCodes
            };
          }
        }
      }
    } catch {
      viewer = null;
    }
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    res.write("retry: 3000\n: connected\n\n");
    const onNotification = (item) => {
      try {
        const allowed = filterNotificationsForViewer([item], viewer);
        if (allowed.length === 0) return;
        res.write(`event: notification
data: ${JSON.stringify(allowed[0])}

`);
      } catch {
      }
    };
    const heartbeat = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(heartbeat);
      }
    }, 25e3);
    const serverlessCloseTimer = process.env.VERCEL ? setTimeout(() => {
      clearInterval(heartbeat);
      notificationEmitter.off("notification", onNotification);
      try {
        res.end();
      } catch {
      }
    }, 2e4) : null;
    notificationEmitter.on("notification", onNotification);
    req.on("close", () => {
      clearInterval(heartbeat);
      if (serverlessCloseTimer) clearTimeout(serverlessCloseTimer);
      notificationEmitter.off("notification", onNotification);
    });
  });
  app2.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext
    })
  );
  app2.use("/api", (err, req, res, _next) => {
    const rawStatus = typeof err?.status === "number" ? err.status : 500;
    const status = rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    console.error(`[API] Unhandled error status=${status} code=${safeDbErrorCode(err)}`);
    const message = status === 413 ? "Charge utile trop volumineuse." : status >= 400 && status < 500 ? "Requ\xEAte invalide." : "Erreur serveur interne.";
    if (req.originalUrl.includes("/api/trpc")) {
      const isBatch = req.originalUrl.includes("batch=1");
      const payload = {
        error: {
          json: {
            message,
            code: status >= 500 ? -32603 : -32600,
            data: { code: status >= 500 ? "INTERNAL_SERVER_ERROR" : "BAD_REQUEST", httpStatus: status }
          }
        }
      };
      return res.status(status).json(isBatch ? [payload] : payload);
    }
    return res.status(status).json({ error: message });
  });
  return app2;
}

// server/_core/vercel.ts
var config = {
  api: {
    bodyParser: false
  }
};
var app = createApiApp();
function handler(req, res) {
  try {
    const parsed = new URL(req.url || "/", "http://localhost");
    const rewrittenPath = parsed.searchParams.get("__path");
    if (rewrittenPath) {
      parsed.searchParams.delete("__path");
      const cleanSubPath = rewrittenPath.replace(/^\/+/, "");
      if (cleanSubPath.includes("..") || cleanSubPath.includes("\\")) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Chemin API invalide." }));
        return;
      }
      const qs = parsed.searchParams.toString();
      req.url = `/api/${cleanSubPath}${qs ? `?${qs}` : ""}`;
    }
    return app(req, res);
  } catch (error) {
    console.error("[Vercel handler error]", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Erreur serveur interne." }));
    }
  }
}
export {
  config,
  handler as default
};
