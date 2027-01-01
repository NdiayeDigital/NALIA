-- NALIA — Persistance complète des données gérante dans PostgreSQL / Supabase
-- À exécuter APRÈS 0005 dans : Supabase Dashboard -> SQL Editor -> New query
-- Script 100% idempotent (sans perte de données, peut être relancé sans erreur).
-- Persiste : logo du salon, catégories & photos portfolio, photos des prestations,
-- équipe/gérantes (avec PIN haché, rôles, jours & créneaux) et plages horaires bloquées.

-- 1) Colonnes ajoutées à "salons" (logo & catégories portfolio)
ALTER TABLE public."salons"
  ADD COLUMN IF NOT EXISTS "logoUrl" text,
  ADD COLUMN IF NOT EXISTS "portfolioCategories" text NOT NULL DEFAULT '[]';

-- 2) Colonne ajoutée à "services" (photo de la prestation)
ALTER TABLE public."services"
  ADD COLUMN IF NOT EXISTS "photoUrl" text;

-- 3) Galerie / Portfolio du salon
CREATE TABLE IF NOT EXISTS public."salon_portfolio_photos" (
  "id" varchar(64) PRIMARY KEY,
  "salonId" integer NOT NULL REFERENCES public."salons"("id") ON DELETE CASCADE,
  "title" varchar(160) NOT NULL,
  "category" varchar(80) NOT NULL,
  "serviceType" varchar(16) NOT NULL DEFAULT 'coiffure' CHECK ("serviceType" IN ('coiffure', 'maquillage')),
  "linkedServiceId" integer REFERENCES public."services"("id") ON DELETE SET NULL,
  "imageUrl" text NOT NULL,
  "durationMinutes" integer NOT NULL DEFAULT 60 CHECK ("durationMinutes" >= 15 AND "durationMinutes" <= 720),
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "salon_portfolio_photos_salonId_idx"
  ON public."salon_portfolio_photos" ("salonId", "createdAt");

-- 4) Équipe / Gérantes du salon (profils internes, PIN haché, disponibilités)
CREATE TABLE IF NOT EXISTS public."salon_staff" (
  "id" varchar(64) PRIMARY KEY,
  "salonId" integer NOT NULL REFERENCES public."salons"("id") ON DELETE CASCADE,
  "name" varchar(120) NOT NULL,
  "email" varchar(320),
  "phone" varchar(32),
  "role" varchar(32) NOT NULL DEFAULT 'Planning' CHECK ("role" IN ('Planning', 'Accueil', 'Clientèle', 'Catalogue')),
  "pinHash" varchar(256),
  "availableDays" text NOT NULL DEFAULT '[1,2,3,4,5,6]',
  "availableSlots" text NOT NULL DEFAULT '["09:00","09:45","10:30","11:15","13:00","14:30"]',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "salon_staff_salonId_idx"
  ON public."salon_staff" ("salonId");

-- 5) Plages horaires bloquées / indisponibilités
CREATE TABLE IF NOT EXISTS public."salon_blocked_ranges" (
  "id" varchar(64) PRIMARY KEY,
  "salonId" integer NOT NULL REFERENCES public."salons"("id") ON DELETE CASCADE,
  "managerName" varchar(120) NOT NULL DEFAULT 'all',
  "date" varchar(10) NOT NULL,
  "startTime" varchar(5) NOT NULL,
  "endTime" varchar(5) NOT NULL,
  "reason" varchar(240),
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "salon_blocked_ranges_salonId_date_idx"
  ON public."salon_blocked_ranges" ("salonId", "date");

-- 6) Sécurité Row Level Security (RLS) : accès uniquement via le serveur API
ALTER TABLE public."salon_portfolio_photos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."salon_staff" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."salon_blocked_ranges" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
  public."salon_portfolio_photos",
  public."salon_staff",
  public."salon_blocked_ranges"
FROM anon, authenticated;

DO $$
DECLARE
  t text;
  tbls text[] := ARRAY[
    'salon_portfolio_photos',
    'salon_staff',
    'salon_blocked_ranges'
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
