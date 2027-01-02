// Client-side salted PBKDF2-SHA256 (100,000 iterations) PIN hashing for salon team profiles.
// PINs are never stored in plaintext inside localStorage.
// Backward-compatible verification is preserved for existing v1 SHA-256 hashes.

export { isWeakSixDigitPin, validateStrictSixDigitPin } from "@shared/pinPolicy";

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_PREFIX = "pbkdf2v2";

export async function hashPin(pin: string, existingSaltHex?: string): Promise<string> {
  const clean = pin.replace(/\D/g, "");
  if (clean.length < 4 || clean.length > 6) {
    throw new Error("Le code PIN doit contenir exactement 6 chiffres.");
  }
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const saltHex = bytesToHex(saltBytes);
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(`nalia-pin-v2:${clean}`),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltBytes.buffer.slice(saltBytes.byteOffset, saltBytes.byteOffset + saltBytes.byteLength) as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
    },
    baseKey,
    256,
  );
  return `${PBKDF2_PREFIX}:${saltHex}:${bytesToHex(new Uint8Array(bits))}`;
}

async function hashLegacySha256(pin: string, saltHex: string): Promise<string> {
  const clean = pin.replace(/\D/g, "");
  const encoder = new TextEncoder();
  const data = encoder.encode(`nalia-pin-v1:${saltHex}:${clean}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return `${saltHex}:${bytesToHex(new Uint8Array(digest))}`;
}

export async function verifyPin(pin: string, storedHash: string | undefined): Promise<boolean> {
  if (!storedHash || !storedHash.includes(":")) return false;
  try {
    const parts = storedHash.split(":");
    if (parts[0] === PBKDF2_PREFIX && parts.length === 3) {
      const computed = await hashPin(pin, parts[1]);
      return constantTimeEqual(computed, storedHash);
    }
    // Legacy v1 compatibility (salt:sha256)
    if (parts.length === 2 && parts[0]) {
      const computed = await hashLegacySha256(pin, parts[0]);
      return constantTimeEqual(computed, storedHash);
    }
    return false;
  } catch {
    return false;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
