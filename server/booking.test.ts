import { beforeEach, describe, expect, it } from "vitest";
import {
  hasSalonPermission,
  hashToken,
  isSlotOverlapping,
  normalizePhone,
  timingSafeHashEquals,
} from "./booking";
import { checkRateLimit, resetRateLimitsForTest } from "./_core/rateLimit";

describe("booking helpers", () => {
  it("normalise les numéros sénégalais avec indicatif 00 ou espaces", () => {
    expect(normalizePhone("00 221 77 123 45 67")).toBe("+221771234567");
    expect(normalizePhone("+221 76-234-56-78")).toBe("+221762345678");
    expect(normalizePhone("77 000 00 00")).toBe("770000000");
  });

  it("détecte les chevauchements de créneaux selon la durée", () => {
    const existingStart = new Date("2026-12-30T10:30:00.000Z");
    const existingEnd = new Date("2026-12-30T12:00:00.000Z");

    // Chevauchement interne (11:15 - 12:00)
    expect(
      isSlotOverlapping(
        new Date("2026-12-30T11:15:00.000Z"),
        new Date("2026-12-30T12:00:00.000Z"),
        existingStart,
        existingEnd
      )
    ).toBe(true);

    // Adjacent exact (12:00 - 13:00) : autorisé
    expect(
      isSlotOverlapping(
        new Date("2026-12-30T12:00:00.000Z"),
        new Date("2026-12-30T13:00:00.000Z"),
        existingStart,
        existingEnd
      )
    ).toBe(false);
  });

  it("compare les hashes de tokens en temps constant", () => {
    const h1 = hashToken("secret-token-value-1");
    const h2 = hashToken("secret-token-value-2");
    expect(timingSafeHashEquals(h1, h1)).toBe(true);
    expect(timingSafeHashEquals(h1, h2)).toBe(false);
    expect(timingSafeHashEquals(h1, "short")).toBe(false);
  });

  it("applique correctement les permissions par rôle salon_members", () => {
    expect(hasSalonPermission("principal", ["Catalogue"])).toBe(true);
    expect(hasSalonPermission("Catalogue", ["Catalogue"])).toBe(true);
    expect(hasSalonPermission("Accueil", ["Catalogue"])).toBe(false);
    expect(hasSalonPermission("Accueil", ["Planning", "Accueil"])).toBe(true);
    expect(hasSalonPermission("Clientèle", ["Planning"])).toBe(false);
  });
});

describe("checkRateLimit", () => {
  beforeEach(() => resetRateLimitsForTest());

  it("bloque au-delà du seuil puis réautorise après la fenêtre", () => {
    expect(checkRateLimit("booking:1.2.3.4", 2, 10_000, 1000).allowed).toBe(
      true
    );
    expect(checkRateLimit("booking:1.2.3.4", 2, 10_000, 2000).allowed).toBe(
      true
    );
    const blocked = checkRateLimit("booking:1.2.3.4", 2, 10_000, 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(8);
    expect(checkRateLimit("booking:1.2.3.4", 2, 10_000, 11_001).allowed).toBe(
      true
    );
  });
});
