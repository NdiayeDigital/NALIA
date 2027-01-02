-- 0010_security_rate_limits_and_webhooks.sql
-- Ajoute le compteur de rate-limiting persistant (multi-instances Vercel)
-- et le registre d'idempotence des webhooks de paiement (anti-rejeu).

CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  "key" varchar(191) PRIMARY KEY,
  "count" integer NOT NULL DEFAULT 1,
  "resetAt" timestamp with time zone NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limit_buckets_reset_idx
  ON public.rate_limit_buckets ("resetAt");

CREATE TABLE IF NOT EXISTS public.processed_webhook_events (
  "eventId" varchar(191) PRIMARY KEY,
  "provider" varchar(32) NOT NULL,
  "eventType" varchar(64) NOT NULL,
  "status" varchar(32) NOT NULL,
  "receivedAt" timestamp with time zone NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS processed_webhook_events_received_idx
  ON public.processed_webhook_events ("receivedAt");

-- Sécurité Supabase : activer RLS pour bloquer tout accès direct anon/authenticated
-- (seul le backend Node avec connexion serveur/service role lit et écrit ces tables).
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_webhook_events ENABLE ROW LEVEL SECURITY;
