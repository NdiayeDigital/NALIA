-- 0009_salon_subscription_lifecycle.sql
-- Ajoute le suivi du pack demandé et de la date d'expiration d'abonnement
-- sur la table salons (verrou admin tant que le pack payant est actif,
-- blocage réservations et flou dashboard à l'expiration).

ALTER TABLE public.salons
  ADD COLUMN IF NOT EXISTS "requestedPlan" salon_plan NOT NULL DEFAULT 'free';

ALTER TABLE public.salons
  ADD COLUMN IF NOT EXISTS "subscriptionExpiresAt" timestamp with time zone;

-- Initialise la date d'expiration pour les salons payants déjà existants
-- qui n'avaient pas encore cette colonne renseignée.
UPDATE public.salons
SET "subscriptionExpiresAt" = CASE
  WHEN plan = 'annual' THEN COALESCE("updatedAt", "createdAt", NOW()) + INTERVAL '365 days'
  WHEN plan = 'monthly' THEN COALESCE("updatedAt", "createdAt", NOW()) + INTERVAL '30 days'
  ELSE NULL
END
WHERE plan IN ('monthly', 'annual')
  AND "subscriptionExpiresAt" IS NULL;

-- Harmonise requestedPlan avec plan pour les salons existants
UPDATE public.salons
SET "requestedPlan" = plan
WHERE "requestedPlan" = 'free'
  AND plan IN ('monthly', 'annual');
