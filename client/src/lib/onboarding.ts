export type OnboardingRole = "client" | "salon";

export const ONBOARDING_ROLE_KEY = "nalia-onboarding-profile";
export const ONBOARDING_SEEN_KEY = "nalia-onboarding-seen";

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function getDefaultStorage(): KeyValueStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isOnboardingRole(value: string | null | undefined): value is OnboardingRole {
  return value === "client" || value === "salon";
}

export function readOnboardingChoice(storage: KeyValueStorage | null = getDefaultStorage()): OnboardingRole | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ONBOARDING_ROLE_KEY);
    return isOnboardingRole(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function hasCompletedOnboarding(storage: KeyValueStorage | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(ONBOARDING_SEEN_KEY) === "1" && readOnboardingChoice(storage) !== null;
  } catch {
    return false;
  }
}

export function saveOnboardingChoice(
  role: OnboardingRole,
  storage: KeyValueStorage | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(ONBOARDING_ROLE_KEY, role);
    storage.setItem(ONBOARDING_SEEN_KEY, "1");
  } catch {
    // Ignore storage quota or private mode failures gracefully.
  }
}

export function clearOnboardingChoice(storage: KeyValueStorage | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(ONBOARDING_ROLE_KEY);
    storage.removeItem(ONBOARDING_SEEN_KEY);
  } catch {
    // Ignore storage failures gracefully.
  }
}

export function destinationForOnboardingRole(role: OnboardingRole): string {
  if (role === "salon") {
    return "/connexion?role=salon&next=%2Fgestion";
  }
  return "/connexion?mode=signup&guest=1&next=%2F";
}
