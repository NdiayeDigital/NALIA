-- NALIA — Politiques de sécurité Row Level Security (RLS) pour Supabase
-- À exécuter APRÈS drizzle/0000_supabase_init.sql
-- dans : Supabase Dashboard -> SQL Editor -> New query
--
-- Ce script correspond exactement au schéma Drizzle (colonnes camelCase, IDs integer).
-- Principe du moindre privilège :
--   • RLS activé sur TOUTES les tables métier.
--   • Aucun accès direct en lecture/écriture depuis le navigateur (rôles anon / authenticated).
--   • Toutes les opérations passent exclusivement par le serveur NALIA (DATABASE_URL).

-- 1) Vérification / création des index alignés sur drizzle/0000_supabase_init.sql
CREATE UNIQUE INDEX IF NOT EXISTS "salons_publicCode_idx" ON public."salons" ("publicCode");
CREATE INDEX IF NOT EXISTS "salons_ownerUserId_idx" ON public."salons" ("ownerUserId");
CREATE INDEX IF NOT EXISTS "salons_status_idx" ON public."salons" ("status");
CREATE INDEX IF NOT EXISTS "services_salonId_idx" ON public."services" ("salonId");
CREATE INDEX IF NOT EXISTS "bookings_salonId_idx" ON public."bookings" ("salonId");
CREATE INDEX IF NOT EXISTS "bookings_clientId_idx" ON public."bookings" ("clientId");
CREATE INDEX IF NOT EXISTS "clients_salonId_idx" ON public."clients" ("salonId");

-- 2) Activation obligatoire de Row Level Security (RLS) sur toutes les tables
ALTER TABLE public."users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."salons" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."salon_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."clients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."push_subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."notification_events" ENABLE ROW LEVEL SECURITY;

-- 3) Révocation des privilèges directs depuis l'API publique Supabase (anon / authenticated)
REVOKE ALL ON TABLE
  public."users",
  public."salons",
  public."salon_members",
  public."services",
  public."clients",
  public."bookings",
  public."push_subscriptions",
  public."notification_events"
FROM anon, authenticated;

-- 4) Nettoyage d'anciennes politiques éventuelles (idempotent)
DROP POLICY IF EXISTS "users_deny_client" ON public."users";
DROP POLICY IF EXISTS "salons_deny_client" ON public."salons";
DROP POLICY IF EXISTS "salon_members_deny_client" ON public."salon_members";
DROP POLICY IF EXISTS "services_deny_client" ON public."services";
DROP POLICY IF EXISTS "clients_deny_client" ON public."clients";
DROP POLICY IF EXISTS "bookings_deny_client" ON public."bookings";
DROP POLICY IF EXISTS "push_subscriptions_deny_client" ON public."push_subscriptions";
DROP POLICY IF EXISTS "notification_events_deny_client" ON public."notification_events";

-- Politiques explicites de refus pour les rôles navigateur (le serveur bypass RLS via owner/service)
CREATE POLICY "users_deny_client" ON public."users" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "salons_deny_client" ON public."salons" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "salon_members_deny_client" ON public."salon_members" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "services_deny_client" ON public."services" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "clients_deny_client" ON public."clients" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "bookings_deny_client" ON public."bookings" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "push_subscriptions_deny_client" ON public."push_subscriptions" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
CREATE POLICY "notification_events_deny_client" ON public."notification_events" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 5) Vue publique minimale (aucune donnée personnelle : ni ownerUserId, ni téléphone, ni email)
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
