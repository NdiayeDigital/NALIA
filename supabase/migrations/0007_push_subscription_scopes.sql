-- 0007_push_subscription_scopes.sql
-- Ajoute le rôle et le code salon sur push_subscriptions pour cibler précisément
-- les notifications en arrière-plan (admin, salons, clientes).
-- Script 100 % idempotent : peut être exécuté plusieurs fois sans risque.

ALTER TABLE public."push_subscriptions"
  ADD COLUMN IF NOT EXISTS "scopeRole" varchar(16) NOT NULL DEFAULT 'client';

ALTER TABLE public."push_subscriptions"
  ADD COLUMN IF NOT EXISTS "salonCode" varchar(32);

CREATE INDEX IF NOT EXISTS "push_subscriptions_salon_code_idx"
  ON public."push_subscriptions" ("salonCode");

CREATE INDEX IF NOT EXISTS "push_subscriptions_scope_role_idx"
  ON public."push_subscriptions" ("scopeRole");

ALTER TABLE public."push_subscriptions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."push_subscriptions" FROM anon, authenticated;
DROP POLICY IF EXISTS "push_subscriptions_deny_client" ON public."push_subscriptions";
CREATE POLICY "push_subscriptions_deny_client"
  ON public."push_subscriptions"
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);
