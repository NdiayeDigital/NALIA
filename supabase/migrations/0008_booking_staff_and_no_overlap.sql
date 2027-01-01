-- 0008_booking_staff_and_no_overlap.sql
-- Étapes 2 & 3 :
--   1) Ajouter "staffId" sur public."bookings" lié à public."salon_staff"("id")
--   2) Attribuer automatiquement une gérante aux anciens rendez-vous
--   3) Rendre "staffId" obligatoire (NOT NULL + FK)
--   4) Activer btree_gist, supprimer l’ancien index bookings_salon_start_idx
--      et poser la contrainte d’exclusion EXCLUDE USING gist empêchant tout
--      chevauchement pour une même gérante et un même salon (hors annulés).
--
-- Script idempotent : à exécuter APRÈS 0006 et 0007 dans Supabase SQL Editor.

-- 1) S’assurer que la colonne "staffId" existe (nullable le temps du backfill)
ALTER TABLE public."bookings"
  ADD COLUMN IF NOT EXISTS "staffId" varchar(64);

-- 2) Garantir qu’au moins une gérante existe dans salon_staff pour chaque salon
INSERT INTO public."salon_staff" ("id", "salonId", "name", "role")
SELECT
  'principal-' || s."id"::text,
  s."id",
  'Équipe principale',
  'Planning'
FROM public."salons" s
WHERE NOT EXISTS (
  SELECT 1
  FROM public."salon_staff" st
  WHERE st."salonId" = s."id"
)
ON CONFLICT ("id") DO NOTHING;

-- 3) Attribuer la première gérante du salon à tous les anciens rendez-vous sans staffId
UPDATE public."bookings" b
SET "staffId" = (
  SELECT st."id"
  FROM public."salon_staff" st
  WHERE st."salonId" = b."salonId"
  ORDER BY st."createdAt" ASC, st."id" ASC
  LIMIT 1
)
WHERE b."staffId" IS NULL;

-- 4) Vérifier qu’aucun rendez-vous non annulé ne se chevauche avant d’ajouter la contrainte
DO $$
DECLARE
  conflict_count integer;
  sample_refs text;
BEGIN
  SELECT
    count(*),
    string_agg(pair.ref_pair, ', ')
  INTO conflict_count, sample_refs
  FROM (
    SELECT a."reference" || ' <-> ' || b."reference" AS ref_pair
    FROM public."bookings" a
    JOIN public."bookings" b
      ON a."id" < b."id"
     AND a."salonId" = b."salonId"
     AND a."staffId" = b."staffId"
     AND a."status" <> 'cancelled'
     AND b."status" <> 'cancelled'
     AND tstzrange(a."startsAt", a."endsAt") && tstzrange(b."startsAt", b."endsAt")
    LIMIT 5
  ) pair;

  IF conflict_count > 0 THEN
    RAISE EXCEPTION
      'Chevauchements détectés (% exemple(s) : %). Corrigez ou annulez ces rendez-vous puis relancez 0008_booking_staff_and_no_overlap.sql.',
      conflict_count,
      sample_refs;
  END IF;
END $$;

-- 5) Rendre "staffId" obligatoire et créer la clé étrangère vers salon_staff(id)
ALTER TABLE public."bookings"
  ALTER COLUMN "staffId" SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bookings_staffId_salon_staff_id_fk'
      AND conrelid = 'public."bookings"'::regclass
  ) THEN
    ALTER TABLE public."bookings"
      ADD CONSTRAINT "bookings_staffId_salon_staff_id_fk"
      FOREIGN KEY ("staffId") REFERENCES public."salon_staff"("id")
      ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "bookings_salon_staff_start_idx"
  ON public."bookings" ("salonId", "staffId", "startsAt");

-- 6) Interdire tout chevauchement au niveau PostgreSQL (hors rendez-vous annulés)
CREATE EXTENSION IF NOT EXISTS btree_gist;

DROP INDEX IF EXISTS public."bookings_salon_start_idx";

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'bookings_no_overlap'
      AND conrelid = 'public."bookings"'::regclass
  ) THEN
    ALTER TABLE public."bookings"
      ADD CONSTRAINT bookings_no_overlap
      EXCLUDE USING gist (
        "salonId" WITH =,
        "staffId" WITH =,
        tstzrange("startsAt", "endsAt") WITH &&
      ) WHERE (status <> 'cancelled');
  END IF;
END $$;

-- 7) Requête de test optionnelle sur une vraie base (voir étape 3) :
--    Deux INSERT simultanés pour le même ("salonId", "staffId") et créneau
--    provoqueront exactement un succès et une erreur PostgreSQL 23P01.
--    Après passage du statut à 'cancelled', le créneau redevient immédiatement réservable.
