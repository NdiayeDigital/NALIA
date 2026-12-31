-- NALIA — Persistance des statuts de validation paiement/compte et challenges admin
-- À exécuter APRÈS 0000, 0001, 0002 et 0003 dans : Supabase Dashboard -> SQL Editor -> New query
-- Script 100% idempotent (peut être relancé sans erreur).

ALTER TABLE public."users"
  ADD COLUMN IF NOT EXISTS "accountStatus" varchar(24) NOT NULL DEFAULT 'active';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_accountStatus_check'
  ) THEN
    ALTER TABLE public."users"
      ADD CONSTRAINT "users_accountStatus_check"
      CHECK ("accountStatus" IN ('active', 'pending_approval', 'rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "users_accountStatus_idx"
  ON public."users" ("accountStatus");

CREATE TABLE IF NOT EXISTS public."admin_auth_challenges" (
  "challengeId" varchar(96) PRIMARY KEY,
  "email" varchar(320) NOT NULL,
  "otpSalt" varchar(64) NOT NULL,
  "otpHash" varchar(128) NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "admin_auth_challenges_expiresAt_idx"
  ON public."admin_auth_challenges" ("expiresAt");

-- Row Level Security (RLS) : aucun accès direct depuis le navigateur (anon / authenticated).
ALTER TABLE public."admin_auth_challenges" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."admin_auth_challenges" FROM anon, authenticated;
DROP POLICY IF EXISTS "admin_auth_challenges_deny_client" ON public."admin_auth_challenges";
CREATE POLICY "admin_auth_challenges_deny_client"
  ON public."admin_auth_challenges" FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
