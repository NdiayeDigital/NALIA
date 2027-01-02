export type SalonPlan = "free" | "monthly" | "annual";

export const TRIAL_DURATION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export const SUBSCRIPTION_PLAN_DURATION_DAYS: Record<"monthly" | "annual", number> = {
  monthly: 30,
  annual: 365,
};

export const SASPAY_PLAN_LINKS: Record<"monthly" | "annual", string> = {
  monthly: "https://link.saspay.me/tvlyb8mcu8y",
  annual: "https://link.saspay.me/3oyokesxbg0",
};

export const SUBSCRIPTION_PLAN_PRICE_XOF: Record<SalonPlan, number> = {
  free: 0,
  monthly: 4900,
  annual: 39900,
};

export function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Calcule la date de fin d’un forfait payant à partir de la date d’activation.
 * Renvoie `null` pour la formule d’essai gratuit (`free`).
 */
export function computePlanExpiresAt(
  plan: SalonPlan,
  activatedAt: Date = new Date(),
): Date | null {
  if (plan === "free") return null;
  const baseMs = Number.isNaN(activatedAt.getTime()) ? Date.now() : activatedAt.getTime();
  return new Date(baseMs + SUBSCRIPTION_PLAN_DURATION_DAYS[plan] * DAY_MS);
}

export type SubscriptionState = {
  plan: SalonPlan;
  trialEndsAt: string;
  trialActive: boolean;
  trialDaysRemaining: number;
  subscriptionExpiresAt: string | null;
  subscriptionActive: boolean;
  subscriptionExpired: boolean;
  daysRemaining: number;
  canAcceptBookings: boolean;
  canAdminChangePlan: boolean;
};

/**
 * Source unique de vérité pour l’état d’abonnement d’un salon :
 * - `free` : essai actif pendant 30 jours après `createdAt`.
 * - `monthly` / `annual` : actif tant que `now < subscriptionExpiresAt`.
 *   Pour compatibilité avec les salons payants déjà existants sans date en base,
 *   un fallback est calculé depuis `createdAt` + durée du pack.
 * - Verrou admin : tant qu’un pack payant est actif et non expiré,
 *   `canAdminChangePlan` vaut `false`.
 * - Expiration : si le pack (ou l’essai gratuit) est expiré et non renouvelé,
 *   `subscriptionExpired` vaut `true` et `canAcceptBookings` vaut `false`.
 */
export function computeSubscriptionState(input: {
  plan: SalonPlan;
  createdAt: Date | string | null | undefined;
  subscriptionExpiresAt?: Date | string | null;
  now?: Date | string | number;
}): SubscriptionState {
  const nowMs =
    typeof input.now === "number"
      ? input.now
      : toValidDate(input.now)?.getTime() ?? Date.now();
  const startDate = toValidDate(input.createdAt) ?? new Date(nowMs);
  const startMs = startDate.getTime();

  const trialEndsDate = new Date(startMs + TRIAL_DURATION_DAYS * DAY_MS);
  const trialRemainingMs = trialEndsDate.getTime() - nowMs;
  const trialDaysRemaining =
    input.plan === "free" ? Math.max(0, Math.ceil(trialRemainingMs / DAY_MS)) : 0;
  const trialActive = input.plan === "free" && trialRemainingMs > 0;

  if (input.plan === "free") {
    const expired = trialRemainingMs <= 0;
    return {
      plan: "free",
      trialEndsAt: trialEndsDate.toISOString(),
      trialActive,
      trialDaysRemaining,
      subscriptionExpiresAt: trialEndsDate.toISOString(),
      subscriptionActive: !expired,
      subscriptionExpired: expired,
      daysRemaining: trialDaysRemaining,
      canAcceptBookings: !expired,
      canAdminChangePlan: true,
    };
  }

  const explicitExpiry = toValidDate(input.subscriptionExpiresAt);
  const fallbackExpiry = computePlanExpiresAt(input.plan, startDate)!;
  const effectiveExpiry = explicitExpiry ?? fallbackExpiry;
  const remainingMs = effectiveExpiry.getTime() - nowMs;
  const expired = remainingMs <= 0;
  const daysRemaining = Math.max(0, Math.ceil(remainingMs / DAY_MS));

  return {
    plan: input.plan,
    trialEndsAt: trialEndsDate.toISOString(),
    trialActive: false,
    trialDaysRemaining: 0,
    subscriptionExpiresAt: effectiveExpiry.toISOString(),
    subscriptionActive: !expired,
    subscriptionExpired: expired,
    daysRemaining,
    canAcceptBookings: !expired,
    canAdminChangePlan: expired,
  };
}

/**
 * Formate une date ISO en français court (ex. `15 mars 2027`).
 */
export function formatSubscriptionDateFr(iso: string | Date | null | undefined): string {
  const date = toValidDate(iso);
  if (!date) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}
