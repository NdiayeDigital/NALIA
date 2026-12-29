-- Supabase / PostgreSQL initial schema for NALIA
DO $$ BEGIN
  CREATE TYPE "user_role" AS ENUM ('user', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "salon_status" AS ENUM ('pending', 'approved', 'rejected', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "salon_plan" AS ENUM ('free', 'monthly', 'annual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "salon_member_role" AS ENUM ('principal', 'Planning', 'Accueil', 'Clientèle', 'Catalogue');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "service_category" AS ENUM ('coiffure', 'maquillage');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "booking_status" AS ENUM ('confirmed', 'checked_in', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "notification_kind" AS ENUM ('booking_created', 'booking_cancelled', 'booking_checked_in');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "notification_status" AS ENUM ('pending', 'sent', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "users" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "openId" varchar(64) NOT NULL UNIQUE,
  "name" text,
  "email" varchar(320),
  "loginMethod" varchar(64),
  "teamRole" varchar(64),
  "role" "user_role" NOT NULL DEFAULT 'user',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "lastSignedIn" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "salons" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "ownerUserId" integer NOT NULL REFERENCES "users"("id"),
  "name" varchar(160) NOT NULL,
  "publicCode" varchar(32) NOT NULL UNIQUE,
  "description" text,
  "city" varchar(100) NOT NULL,
  "address" varchar(255),
  "phone" varchar(32),
  "status" "salon_status" NOT NULL DEFAULT 'pending',
  "plan" "salon_plan" NOT NULL DEFAULT 'free',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "salons_publicCode_idx" ON "salons" ("publicCode");

CREATE TABLE IF NOT EXISTS "salon_members" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "salonId" integer NOT NULL REFERENCES "salons"("id"),
  "userId" integer NOT NULL REFERENCES "users"("id"),
  "role" "salon_member_role" NOT NULL DEFAULT 'principal',
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "salon_members_salon_user_idx" ON "salon_members" ("salonId", "userId");

CREATE TABLE IF NOT EXISTS "services" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "salonId" integer NOT NULL REFERENCES "salons"("id"),
  "name" varchar(160) NOT NULL,
  "description" text,
  "category" "service_category" NOT NULL,
  "durationMinutes" integer NOT NULL,
  "priceXof" integer NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "clients" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "salonId" integer NOT NULL REFERENCES "salons"("id"),
  "name" varchar(160) NOT NULL,
  "phone" varchar(32) NOT NULL,
  "email" varchar(320),
  "phoneNormalized" varchar(32) NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "clients_salon_phone_idx" ON "clients" ("salonId", "phoneNormalized");

CREATE TABLE IF NOT EXISTS "bookings" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "reference" varchar(24) NOT NULL UNIQUE,
  "ticketTokenHash" varchar(128) NOT NULL UNIQUE,
  "salonId" integer NOT NULL REFERENCES "salons"("id"),
  "clientId" integer NOT NULL REFERENCES "clients"("id"),
  "serviceId" integer NOT NULL REFERENCES "services"("id"),
  "startsAt" timestamptz NOT NULL,
  "endsAt" timestamptz NOT NULL,
  "priceXof" integer NOT NULL,
  "status" "booking_status" NOT NULL DEFAULT 'confirmed',
  "checkedInAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "bookings_salon_start_idx" ON "bookings" ("salonId", "startsAt");

CREATE TABLE IF NOT EXISTS "push_subscriptions" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "endpoint" varchar(2048) NOT NULL UNIQUE,
  "p256dh" varchar(255) NOT NULL,
  "auth" varchar(255) NOT NULL,
  "salonId" integer REFERENCES "salons"("id"),
  "clientPhoneNormalized" varchar(32),
  "userId" integer REFERENCES "users"("id"),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "lastUsedAt" timestamptz
);

CREATE TABLE IF NOT EXISTS "notification_events" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "bookingId" integer REFERENCES "bookings"("id"),
  "kind" "notification_kind" NOT NULL,
  "recipient" varchar(320) NOT NULL,
  "status" "notification_status" NOT NULL DEFAULT 'pending',
  "errorCode" varchar(64),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "sentAt" timestamptz
);
