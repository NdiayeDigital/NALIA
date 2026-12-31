-- Migration idempotente pour supporter l'authentification par téléphone + code PIN (haché scrypt)
-- et la distinction entre comptes utilisateur (cliente) et comptes salon.
-- À exécuter dans Supabase SQL Editor après 0000_supabase_init.sql et 0001_nalia_rls_security.sql.

ALTER TABLE public."users"
  ADD COLUMN IF NOT EXISTS "phone" varchar(32),
  ADD COLUMN IF NOT EXISTS "pinSalt" varchar(64),
  ADD COLUMN IF NOT EXISTS "pinHash" varchar(128),
  ADD COLUMN IF NOT EXISTS "accountType" varchar(16) NOT NULL DEFAULT 'user';

CREATE UNIQUE INDEX IF NOT EXISTS "users_phone_idx"
  ON public."users" ("phone")
  WHERE "phone" IS NOT NULL;

-- Les comptes de test (utilisateur et salon) sont créés de manière sécurisée
-- avec leur code PIN haché côté serveur (scrypt) via l'onglet « Comptes »
-- de l'espace Super Admin (/#admin) ou le script d'initialisation serveur.
