import { beforeEach, describe, expect, it } from "vitest";
import {
  createPublicBooking,
  decideSalonInDb,
  filterNotificationsForViewer,
  getPublicBooking,
  hasSalonPermission,
  hashToken,
  isSlotOverlapping,
  listAllSalonsForAdmin,
  listPublicSalons,
  normalizePhone,
  registerSalonInDb,
  timingSafeHashEquals,
} from "./booking";
import { checkRateLimit, resetRateLimitsForTest } from "./_core/rateLimit";

import {
  cancelBookingReminder,
  createBroadcastNotification,
  listBroadcastNotifications,
  listScheduledReminders,
  runDueRemindersTick,
  scheduleBookingReminder,
  updateReminderPolicy,
} from "./notificationsHub";
import {
  loginWithPhonePin,
  registerPendingAccount,
  setAccountStatusByAdmin,
  verifyBearerToken,
} from "./otpAuth";
import { verifyAdminMfaToken, verifyAdminPasswordAndSendOtp } from "./adminAuth";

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

describe("notificationsHub persistence fallback", () => {
  it("crée, liste et assainit les URLs de notifications", async () => {
    const created = await createBroadcastNotification({
      title: "Annonce test",
      body: "Message de test",
      audience: "all",
      kind: "announcement",
      targetUrl: "//evil.example/phish",
    });
    expect(created.targetUrl).toBeUndefined();
    const list = await listBroadcastNotifications(20);
    expect(list.some(item => item.id === created.id)).toBe(true);
  });

  it("programme, liste, met à jour la politique et annule un rappel", async () => {
    const updatedPolicy = await updateReminderPolicy({
      autoEnabled: true,
      minutesBefore: 30,
      channel: "both",
    });
    expect(updatedPolicy.minutesBefore).toBe(30);

    const startsAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const reminder = await scheduleBookingReminder({
      reference: "NL-TEST01",
      salonCode: "SL-DEMO",
      salonName: "Salon Test",
      serviceName: "Tresses",
      clientName: "Awa",
      clientPhone: "77 123 45 67",
      startsAt,
    });
    expect(reminder.status).toBe("scheduled");

    const all = await listScheduledReminders();
    const found = all.find(item => item.reference === "NL-TEST01");
    expect(found?.whatsappUrl).toContain("https://wa.me/221771234567");

    await cancelBookingReminder("NL-TEST01");
    const afterCancel = (await listScheduledReminders()).find(item => item.reference === "NL-TEST01");
    expect(afterCancel?.status).toBe("cancelled");

    expect(await runDueRemindersTick()).toBeGreaterThanOrEqual(0);
  });
});

describe("manual payment validation & admin auth", () => {
  beforeEach(() => resetRateLimitsForTest());

  it("bloque la connexion tant que l’admin n’a pas validé le paiement puis autorise et révoque le JWT", async () => {
    const phone = "+221779990011";
    const reg = await registerPendingAccount({
      phone,
      pin: "482913",
      name: "Salon Test Validation",
      accountType: "salon",
      salonName: "Salon Validation",
      city: "Dakar",
      plan: "monthly",
      ip: "127.0.0.1",
    });
    expect(reg.status).toBe("pending_approval");

    await expect(
      loginWithPhonePin({ phone, pin: "482913", ip: "127.0.0.1" }),
    ).rejects.toThrow("ACCOUNT_PENDING");

    await setAccountStatusByAdmin({ openId: `phone:${phone}`, status: "active" });
    const session = await loginWithPhonePin({ phone, pin: "482913", ip: "127.0.0.1" });
    expect(await verifyBearerToken(`Bearer ${session.token}`)).not.toBeNull();

    // Revoking access immediately blocks existing Bearer JWTs
    await setAccountStatusByAdmin({ openId: `phone:${phone}`, status: "rejected" });
    expect(await verifyBearerToken(`Bearer ${session.token}`)).toBeNull();
  });

  it("connecte l’admin avec OWNER_EMAIL + ADMIN_PASSWORD sans blocage OTP quand RESEND_API_KEY est absent", async () => {
    const prevEmail = process.env.OWNER_EMAIL;
    const prevPwd = process.env.ADMIN_PASSWORD;
    const prevResend = process.env.RESEND_API_KEY;
    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.OWNER_EMAIL = "owner@nalia.sn";
      process.env.ADMIN_PASSWORD = "SuperStrongPassword123!";
      delete process.env.RESEND_API_KEY;
      process.env.NODE_ENV = "production";

      await expect(
        verifyAdminPasswordAndSendOtp({
          email: "owner@nalia.sn",
          password: "WrongPassword!",
          ip: "127.0.0.1",
        }),
      ).rejects.toThrow("INVALID_CREDENTIALS");

      const ok = await verifyAdminPasswordAndSendOtp({
        email: "owner@nalia.sn",
        password: "SuperStrongPassword123!",
        ip: "127.0.0.1",
      });
      expect(ok.otpRequired).toBe(false);
      if (!ok.otpRequired) {
        const verified = await verifyAdminMfaToken(`Bearer ${ok.token}`);
        expect(verified?.role).toBe("admin");
        expect(verified?.email).toBe("owner@nalia.sn");
      }
    } finally {
      if (prevEmail === undefined) delete process.env.OWNER_EMAIL;
      else process.env.OWNER_EMAIL = prevEmail;
      if (prevPwd === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = prevPwd;
      if (prevResend === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevResend;
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }
  });
});

describe("salons & bookings lifecycle + notification filtering", () => {
  it("crée un salon en attente, le valide via admin, le publie et accepte une réservation", async () => {
    const created = await registerSalonInDb({
      ownerUserId: 42,
      name: "Atelier Dakar Test",
      city: "Dakar",
      address: "Plateau",
      phone: "+221770001122",
      plan: "monthly",
    });
    expect(created.status).toBe("pending");
    expect(created.services.length).toBeGreaterThan(0);

    // Pending salons must NOT appear in public list
    const publicBefore = await listPublicSalons();
    expect(publicBefore.some(s => s.code === created.code)).toBe(false);

    // Admin list MUST see the pending salon
    const adminList = await listAllSalonsForAdmin();
    expect(adminList.some(s => s.code === created.code && s.status === "pending")).toBe(true);

    // Approve salon
    const decided = await decideSalonInDb(created.id, "approved");
    expect(decided.status).toBe("approved");

    const publicAfter = await listPublicSalons();
    expect(publicAfter.some(s => s.code === created.code)).toBe(true);

    // Create a public booking for tomorrow
    const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const booked = await createPublicBooking({
      publicCode: created.code,
      serviceId: created.services[0]!.id,
      startsAt,
      clientName: "Fatou Ndiaye",
      clientPhone: "+221771112233",
      whatsappOptIn: true,
    });
    expect(booked.reference.startsWith("NL-")).toBe(true);

    // Ticket lookup works with exact token and rejects wrong token
    expect(await getPublicBooking(booked.reference, booked.rawToken)).not.toBeNull();
    expect(await getPublicBooking(booked.reference, "wrong-token")).toBeNull();
  });

  it("filtre les notifications internes et admin pour les visiteurs publics", () => {
    const sample = [
      { id: "1", title: "Promo", body: "Ouvert !", audience: "all" as const, kind: "announcement" as const, createdAt: "2026-12-31T10:00:00Z" },
      { id: "2", title: "Admin alert", body: "Nouveau salon", audience: "all" as const, kind: "system" as const, targetUrl: "/#admin", createdAt: "2026-12-31T10:01:00Z" },
      { id: "3", title: "RDV", body: "Awa 14h", audience: "salon" as const, kind: "booking_reminder" as const, targetUrl: "/gestion", createdAt: "2026-12-31T10:02:00Z" },
    ];

    expect(filterNotificationsForViewer(sample, null).map(n => n.id)).toEqual(["1"]);
    expect(filterNotificationsForViewer(sample, { role: "user", accountType: "user" }).map(n => n.id)).toEqual(["1"]);
    expect(filterNotificationsForViewer(sample, { role: "user", accountType: "salon" }).map(n => n.id)).toEqual(["1", "3"]);
    expect(filterNotificationsForViewer(sample, { role: "admin", accountType: "user" }).map(n => n.id)).toEqual(["1", "2", "3"]);
  });
});

