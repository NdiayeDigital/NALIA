-- NALIA — Persistance des notifications, rappels de rendez-vous et politique de rappel
-- À exécuter APRÈS 0000_supabase_init.sql, 0001_nalia_rls_security.sql et 0002_auth_pin_and_accounts.sql
-- dans : Supabase Dashboard -> SQL Editor -> New query
-- Script 100% idempotent (peut être relancé sans erreur).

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

CREATE INDEX IF NOT EXISTS "app_notifications_createdAt_idx"
  ON public."app_notifications" ("createdAt" DESC);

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

CREATE INDEX IF NOT EXISTS "booking_reminders_due_idx"
  ON public."booking_reminders" ("status", "scheduledFor");

CREATE INDEX IF NOT EXISTS "booking_reminders_salonCode_idx"
  ON public."booking_reminders" ("salonCode");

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

-- Row Level Security (RLS) : aucun accès direct depuis le navigateur (anon / authenticated).
-- Toutes les lectures/écritures passent exclusivement par le serveur NALIA (DATABASE_URL).
ALTER TABLE public."app_notifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."booking_reminders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."notification_settings" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public."app_notifications",
  public."booking_reminders",
  public."notification_settings"
FROM anon, authenticated;

DROP POLICY IF EXISTS "app_notifications_deny_client" ON public."app_notifications";
DROP POLICY IF EXISTS "booking_reminders_deny_client" ON public."booking_reminders";
DROP POLICY IF EXISTS "notification_settings_deny_client" ON public."notification_settings";

CREATE POLICY "app_notifications_deny_client"
  ON public."app_notifications" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "booking_reminders_deny_client"
  ON public."booking_reminders" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "notification_settings_deny_client"
  ON public."notification_settings" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
