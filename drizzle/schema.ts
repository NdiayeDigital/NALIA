import { index, int, mysqlEnum, mysqlTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  teamRole: varchar("teamRole", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const salons = mysqlTable("salons", {
  id: int("id").autoincrement().primaryKey(),
  ownerUserId: int("ownerUserId").notNull().references(() => users.id),
  name: varchar("name", { length: 160 }).notNull(),
  publicCode: varchar("publicCode", { length: 32 }).notNull().unique(),
  description: text("description"),
  city: varchar("city", { length: 100 }).notNull(),
  address: varchar("address", { length: 255 }),
  phone: varchar("phone", { length: 32 }),
  status: mysqlEnum("status", ["pending", "approved", "rejected", "suspended"]).default("pending").notNull(),
  plan: mysqlEnum("plan", ["free", "monthly", "annual"]).default("free").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ publicCodeIdx: uniqueIndex("salons_publicCode_idx").on(table.publicCode) }));

export const salonMembers = mysqlTable("salon_members", {
  id: int("id").autoincrement().primaryKey(),
  salonId: int("salonId").notNull().references(() => salons.id),
  userId: int("userId").notNull().references(() => users.id),
  role: mysqlEnum("role", ["principal", "Planning", "Accueil", "Clientèle", "Catalogue"]).default("principal").notNull(),
  active: int("active").default(1).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, table => ({ membershipIdx: uniqueIndex("salon_members_salon_user_idx").on(table.salonId, table.userId) }));

export const services = mysqlTable("services", {
  id: int("id").autoincrement().primaryKey(),
  salonId: int("salonId").notNull().references(() => salons.id),
  name: varchar("name", { length: 160 }).notNull(),
  description: text("description"),
  category: mysqlEnum("category", ["coiffure", "maquillage"]).notNull(),
  durationMinutes: int("durationMinutes").notNull(),
  priceXof: int("priceXof").notNull(),
  active: int("active").default(1).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const clients = mysqlTable("clients", {
  id: int("id").autoincrement().primaryKey(),
  salonId: int("salonId").notNull().references(() => salons.id),
  name: varchar("name", { length: 160 }).notNull(),
  phone: varchar("phone", { length: 32 }).notNull(),
  email: varchar("email", { length: 320 }),
  phoneNormalized: varchar("phoneNormalized", { length: 32 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ clientTenantPhoneIdx: uniqueIndex("clients_salon_phone_idx").on(table.salonId, table.phoneNormalized) }));

export const bookings = mysqlTable("bookings", {
  id: int("id").autoincrement().primaryKey(),
  reference: varchar("reference", { length: 24 }).notNull().unique(),
  ticketTokenHash: varchar("ticketTokenHash", { length: 128 }).notNull().unique(),
  salonId: int("salonId").notNull().references(() => salons.id),
  clientId: int("clientId").notNull().references(() => clients.id),
  serviceId: int("serviceId").notNull().references(() => services.id),
  startsAt: timestamp("startsAt").notNull(),
  endsAt: timestamp("endsAt").notNull(),
  priceXof: int("priceXof").notNull(),
  status: mysqlEnum("status", ["confirmed", "checked_in", "cancelled"]).default("confirmed").notNull(),
  checkedInAt: timestamp("checkedInAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ bookingSlotIdx: index("bookings_salon_start_idx").on(table.salonId, table.startsAt) }));

export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: int("id").autoincrement().primaryKey(),
  endpoint: varchar("endpoint", { length: 2048 }).notNull().unique(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  auth: varchar("auth", { length: 255 }).notNull(),
  salonId: int("salonId").references(() => salons.id),
  clientPhoneNormalized: varchar("clientPhoneNormalized", { length: 32 }),
  userId: int("userId").references(() => users.id),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  lastUsedAt: timestamp("lastUsedAt"),
});

export const notificationEvents = mysqlTable("notification_events", {
  id: int("id").autoincrement().primaryKey(),
  bookingId: int("bookingId").references(() => bookings.id),
  kind: mysqlEnum("kind", ["booking_created", "booking_cancelled", "booking_checked_in"]).notNull(),
  recipient: varchar("recipient", { length: 320 }).notNull(),
  status: mysqlEnum("status", ["pending", "sent", "failed"]).default("pending").notNull(),
  errorCode: varchar("errorCode", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  sentAt: timestamp("sentAt"),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Salon = typeof salons.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Booking = typeof bookings.$inferSelect;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
