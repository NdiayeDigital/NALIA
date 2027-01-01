-- NALIA — Vérification et réparation complète du schéma Supabase (100% aligné sur drizzle/schema.ts)
-- À exécuter dans : Supabase Dashboard -> SQL Editor -> New query
-- Ce script est IDEMPOTENT (sans danger pour les données existantes au bon format) :
-- il crée les enums, tables, colonnes manquantes, index et politiques RLS nécessaires
-- pour /#admin (Réservations, Paiements, Salons, Comptes, Notifications) et l'API.
--
-- IMPORTANT : Si une ancienne version snake_case (owner_id, public_code, id uuid) a été
-- exécutée auparavant sur "salons"/"services"/"bookings", ce script s'arrête avec un message
-- clair SANS supprimer vos données.

-- 0) Garde-fou : détecte une ancienne structure snake_case incompatible avec Drizzle
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'salons' AND column_name = 'owner_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'salons' AND column_name = 'ownerUserId'
  ) THEN
    RAISE EXCEPTION 'Ancienne table public.salons (snake_case owner_id) détectée. Sauvegardez vos données éventuelles puis supprimez les anciennes tables legacy (bookings, services, salons) avant de relancer ce script.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'ticket_reference'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'ticketTokenHash'
  ) THEN
    RAISE EXCEPTION 'Ancienne table public.bookings (snake_case ticket_reference) détectée. Sauvegardez vos données éventuelles puis supprimez les anciennes tables legacy (bookings, services, salons) avant de relancer ce script.';
  END IF;
END $$;

-- 1) Types ENUM requis par drizzle/schema.ts
DO $$ BEGIN CREATE TYPE "user_role" AS ENUM ('user', 'admin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "salon_status" AS ENUM ('pending', 'approved', 'rejected', 'suspended'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "salon_plan" AS ENUM ('free', 'monthly', 'annual'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "salon_member_role" AS ENUM ('principal', 'Planning', 'Accueil', 'Clientèle', 'Catalogue'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "service_category" AS ENUM ('coiffure', 'maquillage'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "booking_status" AS ENUM ('confirmed', 'checked_in', 'cancelled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "notification_kind" AS ENUM ('booking_created', 'booking_cancelled', 'booking_checked_in'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "notification_status" AS ENUM ('pending', 'sent', 'failed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2) Tables principales (colonnes camelCase & IDs integer identity)
CREATE TABLE IF NOT EXISTS public."users" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "openId" varchar(64) NOT NULL UNIQUE,
  "name" text,
  "email" varchar(320),
  "phone" varchar(32),
  "pinSalt" varchar(64),
  "pinHash" varchar(128),
  "accountType" varchar(16) NOT NULL DEFAULT 'user',
  "accountStatus" varchar(24) NOT NULL DEFAULT 'active',
  "loginMethod" varchar(64),
  "teamRole" varchar(64),
  "role" "user_role" NOT NULL DEFAULT 'user',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  "lastSignedIn" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public."users"
  ADD COLUMN IF NOT EXISTS "phone" varchar(32),
  ADD COLUMN IF NOT EXISTS "pinSalt" varchar(64),
  ADD COLUMN IF NOT EXISTS "pinHash" varchar(128),
  ADD COLUMN IF NOT EXISTS "accountType" varchar(16) NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS "accountStatus" varchar(24) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS "loginMethod" varchar(64),
  ADD COLUMN IF NOT EXISTS "teamRole" varchar(64),
  ADD COLUMN IF NOT EXISTS "createdAt" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS "lastSignedIn" timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS "users_phone_idx"
  ON public."users" ("phone") WHERE "phone" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "users_accountStatus_idx"
  ON public."users" ("accountStatus");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_accountStatus_check') THEN
    ALTER TABLE public."users"
      ADD CONSTRAINT "users_accountStatus_check"
      CHECK ("accountStatus" IN ('active', 'pending_approval', 'rejected'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public."salons" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "ownerUserId" integer NOT NULL REFERENCES public."users"("id"),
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

ALTER TABLE public."salons"
  ADD COLUMN IF NOT EXISTS "description" text,
  ADD COLUMN IF NOT EXISTS "address" varchar(255),
  ADD COLUMN IF NOT EXISTS "phone" varchar(32),
  ADD COLUMN IF NOT EXISTS "status" "salon_status" NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "plan" "salon_plan" NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS "createdAt" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS "salons_publicCode_idx" ON public."salons" ("publicCode");
CREATE INDEX IF NOT EXISTS "salons_ownerUserId_idx" ON public."salons" ("ownerUserId");
CREATE INDEX IF NOT EXISTS "salons_status_idx" ON public."salons" ("status");

CREATE TABLE IF NOT EXISTS public."salon_members" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "salonId" integer NOT NULL REFERENCES public."salons"("id"),
  "userId" integer NOT NULL REFERENCES public."users"("id"),
  "role" "salon_member_role" NOT NULL DEFAULT 'principal',
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "salon_members_salon_user_idx" ON public."salon_members" ("salonId", "userId");

CREATE TABLE IF NOT EXISTS public."services" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "salonId" integer NOT NULL REFERENCES public."salons"("id"),
  "name" varchar(160) NOT NULL,
  "description" text,
  "category" "service_category" NOT NULL,
  "durationMinutes" integer NOT NULL,
  "priceXof" integer NOT NULL,
  "active" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "services_salonId_idx" ON public."services" ("salonId");

CREATE TABLE IF NOT EXISTS public."clients" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "salonId" integer NOT NULL REFERENCES public."salons"("id"),
  "name" varchar(160) NOT NULL,
  "phone" varchar(32) NOT NULL,
  "email" varchar(320),
  "phoneNormalized" varchar(32) NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "clients_salon_phone_idx" ON public."clients" ("salonId", "phoneNormalized");
CREATE INDEX IF NOT EXISTS "clients_salonId_idx" ON public."clients" ("salonId");

CREATE TABLE IF NOT EXISTS public."bookings" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "reference" varchar(24) NOT NULL UNIQUE,
  "ticketTokenHash" varchar(128) NOT NULL UNIQUE,
  "salonId" integer NOT NULL REFERENCES public."salons"("id"),
  "clientId" integer NOT NULL REFERENCES public."clients"("id"),
  "serviceId" integer NOT NULL REFERENCES public."services"("id"),
  "startsAt" timestamptz NOT NULL,
  "endsAt" timestamptz NOT NULL,
  "priceXof" integer NOT NULL,
  "status" "booking_status" NOT NULL DEFAULT 'confirmed',
  "checkedInAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public."bookings"
  ADD COLUMN IF NOT EXISTS "checkedInAt" timestamptz,
  ADD COLUMN IF NOT EXISTS "createdAt" timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS "updatedAt" timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS "bookings_salon_start_idx" ON public."bookings" ("salonId", "startsAt");
CREATE INDEX IF NOT EXISTS "bookings_salonId_idx" ON public."bookings" ("salonId");
CREATE INDEX IF NOT EXISTS "bookings_clientId_idx" ON public."bookings" ("clientId");

CREATE TABLE IF NOT EXISTS public."push_subscriptions" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "endpoint" varchar(2048) NOT NULL UNIQUE,
  "p256dh" varchar(255) NOT NULL,
  "auth" varchar(255) NOT NULL,
  "salonId" integer REFERENCES public."salons"("id"),
  "clientPhoneNormalized" varchar(32),
  "userId" integer REFERENCES public."users"("id"),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "lastUsedAt" timestamptz
);

CREATE TABLE IF NOT EXISTS public."notification_events" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "bookingId" integer REFERENCES public."bookings"("id"),
  "kind" "notification_kind" NOT NULL,
  "recipient" varchar(320) NOT NULL,
  "status" "notification_status" NOT NULL DEFAULT 'pending',
  "errorCode" varchar(64),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "sentAt" timestamptz
);

CREATE TABLE IF NOT EXISTS public."app_notifications" (
  "id" varchar(64) PRIMARY KEY,
  "title" varchar(160) NOT NULL,
  "body" text NOT NULL,
  "audience" varchar(16) NOT NULL DEFAULT 'all' CHECK ("audience" IN ('all', 'salons', 'clients', 'salon')),
  "salonCode" varchar(32),
  "kind" varchar(32) NOT NULL DEFAULT 'announcement' CHECK ("kind" IN ('announcement', 'booking_reminder', 'system')),
  "targetUrl" varchar(240),
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "app_notifications_createdAt_idx" ON public."app_notifications" ("createdAt" DESC);

CREATE TABLE IF NOT EXISTS public."booking_reminders" (
  "reference" varchar(32) PRIMARY KEY,
  "salonCode" varchar(32) NOT NULL,
  "salonName" varchar(160) NOT NULL,
  "serviceName" varchar(160) NOT NULL,
  "clientName" varchar(160) NOT NULL,
  "clientPhone" varchar(32) NOT NULL,
  "startsAt" timestamptz NOT NULL,
  "minutesBefore" integer NOT NULL DEFAULT 30 CHECK ("minutesBefore" >= 15 AND "minutesBefore" <= 1440),
  "channel" varchar(16) NOT NULL DEFAULT 'both' CHECK ("channel" IN ('push', 'whatsapp', 'both')),
  "whatsappOptIn" boolean NOT NULL DEFAULT true,
  "status" varchar(24) NOT NULL DEFAULT 'scheduled' CHECK ("status" IN ('scheduled', 'sent_push', 'sent_whatsapp', 'sent_both', 'pending_manual', 'failed', 'cancelled')),
  "pushSentAt" timestamptz,
  "whatsappSentAt" timestamptz,
  "whatsappError" varchar(120),
  "scheduledFor" timestamptz NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "booking_reminders_due_idx" ON public."booking_reminders" ("status", "scheduledFor");
CREATE INDEX IF NOT EXISTS "booking_reminders_salonCode_idx" ON public."booking_reminders" ("salonCode");

CREATE TABLE IF NOT EXISTS public."notification_settings" (
  "id" integer PRIMARY KEY CHECK ("id" = 1),
  "autoEnabled" boolean NOT NULL DEFAULT true,
  "minutesBefore" integer NOT NULL DEFAULT 30 CHECK ("minutesBefore" >= 15 AND "minutesBefore" <= 1440),
  "channel" varchar(16) NOT NULL DEFAULT 'both' CHECK ("channel" IN ('push', 'whatsapp', 'both')),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public."notification_settings" ("id", "autoEnabled", "minutesBefore", "channel")
VALUES (1, true, 30, 'both')
ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS public."admin_auth_challenges" (
  "challengeId" varchar(96) PRIMARY KEY,
  "email" varchar(320) NOT NULL,
  "otpSalt" varchar(64) NOT NULL,
  "otpHash" varchar(128) NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "admin_auth_challenges_expiresAt_idx" ON public."admin_auth_challenges" ("expiresAt");

-- 3) RLS activé sur toutes les tables (aucun accès direct depuis le navigateur)
ALTER TABLE public."users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."salons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."salon_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."clients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."push_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."notification_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."app_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."booking_reminders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."notification_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."admin_auth_challenges" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public."users",
  public."salons",
  public."salon_members",
  public."services",
  public."clients",
  public."bookings",
  public."push_subscriptions",
  public."notification_events",
  public."app_notifications",
  public."booking_reminders",
  public."notification_settings",
  public."admin_auth_challenges"
FROM anon, authenticated;

DO $$
DECLARE
  t text;
  tbls text[] := ARRAY[
    'users', 'salons', 'salon_members', 'services', 'clients', 'bookings',
    'push_subscriptions', 'notification_events', 'app_notifications',
    'booking_reminders', 'notification_settings', 'admin_auth_challenges'
  ];
BEGIN
  FOREACH t IN ARRAY tbls LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_deny_client', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
      t || '_deny_client', t
    );
  END LOOP;
END $$;

-- 4) Vue publique minimale (aucune donnée personnelle exposée)
CREATE OR REPLACE VIEW public."salons_public"
WITH (security_invoker = false) AS
SELECT
  s."id",
  s."name",
  s."publicCode",
  s."description",
  s."city",
  s."address",
  s."plan",
  s."status"
FROM public."salons" s
WHERE s."status" = 'approved';

REVOKE ALL ON TABLE public."salons_public" FROM anon, authenticated;
GRANT SELECT ON TABLE public."salons_public" TO anon, authenticated;
