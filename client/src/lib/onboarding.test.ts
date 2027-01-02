import test from "node:test";
import assert from "node:assert/strict";
import {
  clearOnboardingChoice,
  destinationForOnboardingRole,
  hasCompletedOnboarding,
  isOnboardingRole,
  ONBOARDING_ROLE_KEY,
  ONBOARDING_SEEN_KEY,
  readOnboardingChoice,
  saveOnboardingChoice,
  type KeyValueStorage,
} from "./onboarding";

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: key => {
      map.delete(key);
    },
  };
}

test("retourne null et non complété quand aucun choix n’est enregistré", () => {
  const storage = createMemoryStorage();
  assert.equal(readOnboardingChoice(storage), null);
  assert.equal(hasCompletedOnboarding(storage), false);
});

test("enregistre et relit le profil cliente", () => {
  const storage = createMemoryStorage();
  saveOnboardingChoice("client", storage);
  assert.equal(readOnboardingChoice(storage), "client");
  assert.equal(hasCompletedOnboarding(storage), true);
  assert.equal(storage.getItem(ONBOARDING_ROLE_KEY), "client");
  assert.equal(storage.getItem(ONBOARDING_SEEN_KEY), "1");
});

test("enregistre et relit le profil salon", () => {
  const storage = createMemoryStorage();
  saveOnboardingChoice("salon", storage);
  assert.equal(readOnboardingChoice(storage), "salon");
  assert.equal(hasCompletedOnboarding(storage), true);
});

test("ignore les valeurs invalides stockées", () => {
  const storage = createMemoryStorage();
  storage.setItem(ONBOARDING_ROLE_KEY, "admin");
  storage.setItem(ONBOARDING_SEEN_KEY, "1");
  assert.equal(isOnboardingRole("admin"), false);
  assert.equal(readOnboardingChoice(storage), null);
  assert.equal(hasCompletedOnboarding(storage), false);
});

test("efface proprement le choix de profil lors du changement", () => {
  const storage = createMemoryStorage();
  saveOnboardingChoice("salon", storage);
  clearOnboardingChoice(storage);
  assert.equal(readOnboardingChoice(storage), null);
  assert.equal(hasCompletedOnboarding(storage), false);
});

test("calcule les bonnes destinations pour chaque profil", () => {
  assert.equal(
    destinationForOnboardingRole("client"),
    "/connexion?mode=signup&guest=1&next=%2F",
  );
  assert.equal(
    destinationForOnboardingRole("salon"),
    "/connexion?role=salon&next=%2Fgestion",
  );
});
