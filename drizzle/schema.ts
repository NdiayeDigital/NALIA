import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["user", "admin"]);
export const salonStatusEnum = pgEnum("salon_status", [
  "pending",
  "approved",
  "rejected",
  "suspended",
]);
export const salonPlanEnum = pgEnum("salon_plan", [
  "free",
  "monthly",
  "annual",
]);
export const salonMemberRoleEnum = pgEnum("salon_member_role", [
  "principal",
  "Planning",
  "Accueil",
  "Clientèle",
  "Catalogue",
]);
export const serviceCategoryEnum = pgEnum("service_category", [
  "coiffure",
  "maquillage",
]);
export const bookingStatusEnum = pgEnum("booking_status", [
  "confirmed",
  "checked_in",
  "cancelled",
]);
export const notificationKindEnum = pgEnum("notification_kind", [
  "booking_created",
  "booking_cancelled",
  "booking_checked_in",
]);
export const notificationStatusEnum = pgEnum("notification_status", [
  "pending",
  "sent",
  "failed",
]);

export const users = pgTable("users", {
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
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  lastSignedIn: timestamp("lastSignedIn", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const salons = pgTable(
  "salons",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    ownerUserId: integer("ownerUserId")
      .notNull()
      .references(() => users.id),
    name: varchar("name", { length: 160 }).notNull(),
    publicCode: varchar("publicCode", { length: 32 }).notNull().unique(),
    description: text("description"),
    city: varchar("city", { length: 100 }).notNull(),
    address: varchar("address", { length: 255 }),
    phone: varchar("phone", { length: 32 }),
    status: salonStatusEnum("status").default("pending").notNull(),
    plan: salonPlanEnum("plan").default("free").notNull(),
    requestedPlan: salonPlanEnum("requestedPlan").default("free").notNull(),
    subscriptionExpiresAt: timestamp("subscriptionExpiresAt", {
      withTimezone: true,
    }),
    logoUrl: text("logoUrl"),
    portfolioCategories: text("portfolioCategories").default("[]").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  table => ({
    publicCodeIdx: uniqueIndex("salons_publicCode_idx").on(table.publicCode),
  })
);

export const salonMembers = pgTable(
  "salon_members",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    salonId: integer("salonId")
      .notNull()
      .references(() => salons.id),
    userId: integer("userId")
      .notNull()
      .references(() => users.id),
    role: salonMemberRoleEnum("role").default("principal").notNull(),
    active: boolean("active").default(true).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  table => ({
    membershipIdx: uniqueIndex("salon_members_salon_user_idx").on(
      table.salonId,
      table.userId
    ),
  })
);

export const services = pgTable("services", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  salonId: integer("salonId")
    .notNull()
    .references(() => salons.id),
  name: varchar("name", { length: 160 }).notNull(),
  description: text("description"),
  category: serviceCategoryEnum("category").notNull(),
  durationMinutes: integer("durationMinutes").notNull(),
  priceXof: integer("priceXof").notNull(),
  photoUrl: text("photoUrl"),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const clients = pgTable(
  "clients",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    salonId: integer("salonId")
      .notNull()
      .references(() => salons.id),
    name: varchar("name", { length: 160 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    email: varchar("email", { length: 320 }),
    phoneNormalized: varchar("phoneNormalized", { length: 32 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  table => ({
    clientTenantPhoneIdx: uniqueIndex("clients_salon_phone_idx").on(
      table.salonId,
      table.phoneNormalized
    ),
  })
);

export const bookings = pgTable(
  "bookings",
  {
    id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
    reference: varchar("reference", { length: 24 }).notNull().unique(),
    ticketTokenHash: varchar("ticketTokenHash", { length: 128 })
      .notNull()
      .unique(),
    salonId: integer("salonId")
      .notNull()
      .references(() => salons.id),
    staffId: varchar("staffId", { length: 64 })
      .notNull()
      .references(() => salonStaff.id),
    clientId: integer("clientId")
      .notNull()
      .references(() => clients.id),
    serviceId: integer("serviceId")
      .notNull()
      .references(() => services.id),
    startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
    endsAt: timestamp("endsAt", { withTimezone: true }).notNull(),
    priceXof: integer("priceXof").notNull(),
    status: bookingStatusEnum("status").default("confirmed").notNull(),
    checkedInAt: timestamp("checkedInAt", { withTimezone: true }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  table => ({
    // Overlap prevention across (salonId, staffId, tstzrange(startsAt, endsAt))
    // for status <> 'cancelled' is enforced by the PostgreSQL GiST exclusion constraint
    // `bookings_no_overlap` (see supabase/migrations/0008_booking_staff_and_no_overlap.sql).
    bookingSalonStaffStartIdx: index("bookings_salon_staff_start_idx").on(
      table.salonId,
      table.staffId,
      table.startsAt
    ),
  })
);

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  endpoint: varchar("endpoint", { length: 2048 }).notNull().unique(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  auth: varchar("auth", { length: 255 }).notNull(),
  salonId: integer("salonId").references(() => salons.id),
  salonCode: varchar("salonCode", { length: 32 }),
  scopeRole: varchar("scopeRole", { length: 16 }).default("client").notNull(),
  clientPhoneNormalized: varchar("clientPhoneNormalized", { length: 32 }),
  userId: integer("userId").references(() => users.id),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
  lastUsedAt: timestamp("lastUsedAt", { withTimezone: true }),
});

export const notificationEvents = pgTable("notification_events", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  bookingId: integer("bookingId").references(() => bookings.id),
  kind: notificationKindEnum("kind").notNull(),
  recipient: varchar("recipient", { length: 320 }).notNull(),
  status: notificationStatusEnum("status").default("pending").notNull(),
  errorCode: varchar("errorCode", { length: 64 }),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
  sentAt: timestamp("sentAt", { withTimezone: true }),
});

export const appNotifications = pgTable("app_notifications", {
  id: varchar("id", { length: 64 }).primaryKey(),
  title: varchar("title", { length: 160 }).notNull(),
  body: text("body").notNull(),
  audience: varchar("audience", { length: 16 }).default("all").notNull(),
  salonCode: varchar("salonCode", { length: 32 }),
  kind: varchar("kind", { length: 32 }).default("announcement").notNull(),
  targetUrl: varchar("targetUrl", { length: 240 }),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const bookingReminders = pgTable("booking_reminders", {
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
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const notificationSettings = pgTable("notification_settings", {
  id: integer("id").primaryKey(),
  autoEnabled: boolean("autoEnabled").default(true).notNull(),
  minutesBefore: integer("minutesBefore").default(30).notNull(),
  channel: varchar("channel", { length: 16 }).default("both").notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const adminAuthChallenges = pgTable("admin_auth_challenges", {
  challengeId: varchar("challengeId", { length: 96 }).primaryKey(),
  email: varchar("email", { length: 320 }).notNull(),
  otpSalt: varchar("otpSalt", { length: 64 }).notNull(),
  otpHash: varchar("otpHash", { length: 128 }).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const salonPortfolioPhotos = pgTable("salon_portfolio_photos", {
  id: varchar("id", { length: 64 }).primaryKey(),
  salonId: integer("salonId")
    .notNull()
    .references(() => salons.id),
  title: varchar("title", { length: 160 }).notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  serviceType: varchar("serviceType", { length: 16 }).default("coiffure").notNull(),
  linkedServiceId: integer("linkedServiceId").references(() => services.id),
  imageUrl: text("imageUrl").notNull(),
  durationMinutes: integer("durationMinutes").default(60).notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const salonStaff = pgTable("salon_staff", {
  id: varchar("id", { length: 64 }).primaryKey(),
  salonId: integer("salonId")
    .notNull()
    .references(() => salons.id),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 32 }),
  role: varchar("role", { length: 32 }).default("Planning").notNull(),
  pinHash: varchar("pinHash", { length: 256 }),
  availableDays: text("availableDays").default("[1,2,3,4,5,6]").notNull(),
  availableSlots: text("availableSlots").default('["09:00","09:45","10:30","11:15","13:00","14:30"]').notNull(),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updatedAt", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const salonBlockedRanges = pgTable("salon_blocked_ranges", {
  id: varchar("id", { length: 64 }).primaryKey(),
  salonId: integer("salonId")
    .notNull()
    .references(() => salons.id),
  managerName: varchar("managerName", { length: 120 }).default("all").notNull(),
  date: varchar("date", { length: 10 }).notNull(),
  startTime: varchar("startTime", { length: 5 }).notNull(),
  endTime: varchar("endTime", { length: 5 }).notNull(),
  reason: varchar("reason", { length: 240 }),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const rateLimitBuckets = pgTable("rate_limit_buckets", {
  key: varchar("key", { length: 191 }).primaryKey(),
  count: integer("count").default(1).notNull(),
  resetAt: timestamp("resetAt", { withTimezone: true }).notNull(),
});

export const processedWebhookEvents = pgTable("processed_webhook_events", {
  eventId: varchar("eventId", { length: 191 }).primaryKey(),
  provider: varchar("provider", { length: 32 }).notNull(),
  eventType: varchar("eventType", { length: 64 }).notNull(),
  status: varchar("status", { length: 32 }).notNull(),
  receivedAt: timestamp("receivedAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Salon = typeof salons.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type AppNotificationRow = typeof appNotifications.$inferSelect;
export type BookingReminderRow = typeof bookingReminders.$inferSelect;
export type NotificationSettingsRow = typeof notificationSettings.$inferSelect;
export type AdminAuthChallengeRow = typeof adminAuthChallenges.$inferSelect;
export type SalonPortfolioPhotoRow = typeof salonPortfolioPhotos.$inferSelect;
export type SalonStaffRow = typeof salonStaff.$inferSelect;
export type SalonBlockedRangeRow = typeof salonBlockedRanges.$inferSelect;
export type RateLimitBucketRow = typeof rateLimitBuckets.$inferSelect;
export type ProcessedWebhookEventRow = typeof processedWebhookEvents.$inferSelect;
