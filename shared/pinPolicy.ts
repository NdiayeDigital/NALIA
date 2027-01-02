/**
 * Politique commune de validation des codes PIN à 6 chiffres.
 * Bloque les codes triviaux (chiffres identiques, suites, motifs répétés).
 */

const WEAK_SEQUENCES = new Set([
  "012345",
  "123456",
  "234567",
  "345678",
  "456789",
  "987654",
  "876543",
  "765432",
  "654321",
  "543210",
  "123123",
  "112233",
  "001122",
  "123321",
  "000111",
]);

export function isWeakSixDigitPin(pin: string): boolean {
  const clean = pin.replace(/\D/g, "");
  if (clean.length !== 6) return true;
  // Tous les chiffres identiques (ex: 000000, 111111)
  if (/^(\d)\1{5}$/.test(clean)) return true;
  // Paire répétée 3 fois (ex: 121212, 202020)
  if (/^(\d{2})\1\1$/.test(clean)) return true;
  // Triplet répété 2 fois (ex: 123123, 456456)
  if (/^(\d{3})\1$/.test(clean)) return true;
  // Suites simples connues
  if (WEAK_SEQUENCES.has(clean)) return true;
  return false;
}

export function validateStrictSixDigitPin(pin: string): {
  ok: boolean;
  clean: string;
  error?: string;
} {
  const clean = pin.replace(/\D/g, "");
  if (!/^\d{6}$/.test(clean)) {
    return {
      ok: false,
      clean,
      error: "Le code PIN doit contenir exactement 6 chiffres.",
    };
  }
  if (isWeakSixDigitPin(clean)) {
    return {
      ok: false,
      clean,
      error: "Choisissez un code PIN moins prévisible (évitez 000000, 123456 ou les répétitions).",
    };
  }
  return { ok: true, clean };
}
