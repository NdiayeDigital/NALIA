import { beforeEach, describe, expect, it } from "vitest";
import {
  createPublicBooking,
  decideSalonInDb,
  filterNotificationsForViewer,
  getPublicBooking,
  hasSalonPermission,
  hashToken,
  isSlotOverlapping,
  listAllBookingsForAdmin,
  listAllSalonsForAdmin,
  listPublicSalons,
  listSubscriptionPaymentsForAdmin,
  normalizePhone,
  registerSalonInDb,
  timingSafeHashEquals,
  updateBookingStatusByAdmin,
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
  changeOwnPin,
  loginWithPhonePin,
  registerPendingAccount,
  resetAccountPinByAdmin,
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

  it("autorise la connexion immédiate à l’inscription (essai 1 mois gratuit) puis bloque immédiatement en cas de refus ou mise en attente admin", async () => {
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
    expect(reg.status).toBe("active");

    // Salon can log in immediately to access their dashboard (in free mode while salon is pending)
    const session = await loginWithPhonePin({ phone, pin: "482913", ip: "127.0.0.1" });
    expect(await verifyBearerToken(`Bearer ${session.token}`)).not.toBeNull();

    // Admin placing account back in pending_approval immediately blocks login and JWTs
    await setAccountStatusByAdmin({ openId: `phone:${phone}`, status: "pending_approval" });
    await expect(
      loginWithPhonePin({ phone, pin: "482913", ip: "127.0.0.1" }),
    ).rejects.toThrow("ACCOUNT_PENDING");
    expect(await verifyBearerToken(`Bearer ${session.token}`)).toBeNull();

    // Admin validating restores access
    await setAccountStatusByAdmin({ openId: `phone:${phone}`, status: "active" });
    const session2 = await loginWithPhonePin({ phone, pin: "482913", ip: "127.0.0.1" });
    expect(await verifyBearerToken(`Bearer ${session2.token}`)).not.toBeNull();

    // Revoking access immediately blocks existing Bearer JWTs
    await setAccountStatusByAdmin({ openId: `phone:${phone}`, status: "rejected" });
    expect(await verifyBearerToken(`Bearer ${session2.token}`)).toBeNull();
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
  it("valide automatiquement le salon (essai 1 mois gratuit, QR immédiat), puis permet à l’admin d’activer le pack mensuel", async () => {
    const created = await registerSalonInDb({
      ownerUserId: 42,
      name: "Atelier Dakar Test",
      city: "Dakar",
      address: "Plateau",
      phone: "+221770001122",
      plan: "monthly",
    });
    expect(created.status).toBe("approved");
    expect(created.plan).toBe("free");
    expect(created.requestedPlan).toBe("monthly");
    expect(created.trialActive).toBe(true);
    expect(created.trialDaysRemaining).toBeGreaterThanOrEqual(29);
    expect(created.services.length).toBeGreaterThan(0);

    // Newly registered salons are immediately visible and scannable on any phone
    const { getPublicSalonStatus, updateSalonPlanInDb } = await import("./booking");
    const publicImmediately = await listPublicSalons();
    expect(publicImmediately.some(s => s.code === created.code)).toBe(true);
    expect((await getPublicSalonStatus(created.code)).state).toBe("approved");
    expect((await getPublicSalonStatus("NL-NOPE99")).state).toBe("not_found");

    // Admin list sees the approved salon on 1-month free trial
    const adminList = await listAllSalonsForAdmin();
    expect(adminList.some(s => s.code === created.code && s.status === "approved" && s.plan === "free")).toBe(true);

    // Admin can suspend a salon and restore it
    const suspended = await decideSalonInDb(created.id, "suspended");
    expect(suspended.status).toBe("suspended");
    expect((await getPublicSalonStatus(created.code)).state).toBe("unavailable");
    const restored = await decideSalonInDb(created.id, "approved");
    expect(restored.status).toBe("approved");
    expect((await getPublicSalonStatus(created.code)).state).toBe("approved");

    // Admin activates the paid monthly pack after payment verification
    const activated = await updateSalonPlanInDb(created.id, "monthly");
    expect(activated.plan).toBe("monthly");
    expect(activated.trialActive).toBe(false);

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

    // Admin global views see the real booking & validated monthly subscription payment
    const adminBookings = await listAllBookingsForAdmin();
    expect(adminBookings.some(b => b.reference === booked.reference && b.status === "confirmed")).toBe(true);

    const adminPayments = await listSubscriptionPaymentsForAdmin();
    const matchedPayment = adminPayments.find(p => p.salonCode === created.code);
    expect(matchedPayment?.status).toBe("validated");
    expect(matchedPayment?.amountXof).toBe(4900);

    // Admin can check in and cancel bookings globally
    const checked = await updateBookingStatusByAdmin(booked.reference, "checked_in");
    expect(checked.status).toBe("checked_in");
    const cancelled = await updateBookingStatusByAdmin(booked.reference, "cancelled");
    expect(cancelled.status).toBe("cancelled");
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

  it("marque mustChangePin après reset admin puis l’efface quand l’utilisateur change son PIN", async () => {
    const phone = "+221778887766";
    await registerPendingAccount({
      phone,
      pin: "112233",
      name: "Cliente Reset Test",
      accountType: "user",
      ip: "127.0.0.1",
    });
    await setAccountStatusByAdmin({ openId: `phone:${phone}`, status: "active" });

    // Admin resets PIN to temporary value
    const afterReset = await resetAccountPinByAdmin({ openId: `phone:${phone}`, pin: "654321" });
    expect(afterReset.mustChangePin).toBe(true);

    // Login with temporary PIN exposes mustChangePin === true
    const tempLogin = await loginWithPhonePin({ phone, pin: "654321", ip: "127.0.0.1" });
    expect(tempLogin.user.mustChangePin).toBe(true);
    expect((await verifyBearerToken(`Bearer ${tempLogin.token}`))?.mustChangePin).toBe(true);

    // User sets their own new PIN
    const changed = await changeOwnPin({ openId: `phone:${phone}`, newPin: "908070", ip: "127.0.0.1" });
    expect(changed.mustChangePin).toBe(false);

    // Temporary PIN no longer works; new PIN logs in with mustChangePin === false
    await expect(loginWithPhonePin({ phone, pin: "654321", ip: "127.0.0.1" })).rejects.toThrow("INVALID_CREDENTIALS");
    const finalLogin = await loginWithPhonePin({ phone, pin: "908070", ip: "127.0.0.1" });
    expect(finalLogin.user.mustChangePin).toBe(false);
  });

  it("ne fuit jamais les codes PostgreSQL, DATABASE_URL, Vercel ni les chemins SQL dans les messages d’erreur", async () => {
    const { describeDbQueryError } = await import("./db");
    const err28P01 = Object.assign(new Error("password authentication failed for user postgres"), { code: "28P01" });
    const msg1 = describeDbQueryError(err28P01, "les réservations");
    expect(msg1).not.toMatch(/28P01|DATABASE_URL|Vercel|postgres|password|supabase/i);

    const err42P01 = Object.assign(new Error('relation "bookings" does not exist'), { code: "42P01" });
    const msg2 = describeDbQueryError(err42P01, "les paiements");
    expect(msg2).not.toMatch(/42P01|migrations|\.sql|bookings|supabase/i);
  });

  it("isole strictement les rappels salon par ownedSalonCodes et bloque les alertes admin", () => {
    const sample = [
      { id: "a", title: "Annonce", body: "Publique", audience: "all" as const, kind: "announcement" as const, createdAt: "2026-12-31T10:00:00Z" },
      { id: "b", title: "Admin", body: "Nouveau compte", audience: "salons" as const, kind: "system" as const, targetUrl: "/#admin", createdAt: "2026-12-31T10:01:00Z" },
      { id: "c", title: "RDV Salon A", body: "Awa", audience: "salon" as const, salonCode: "NL-AAAA", kind: "booking_reminder" as const, targetUrl: "/gestion", createdAt: "2026-12-31T10:02:00Z" },
      { id: "d", title: "RDV Salon B", body: "Fatou", audience: "salon" as const, salonCode: "NL-BBBB", kind: "booking_reminder" as const, targetUrl: "/gestion", createdAt: "2026-12-31T10:03:00Z" },
    ];
    expect(filterNotificationsForViewer(sample, null).map(n => n.id)).toEqual(["a"]);
    expect(
      filterNotificationsForViewer(sample, { role: "user", accountType: "salon", ownedSalonCodes: ["NL-AAAA"] }).map(n => n.id),
    ).toEqual(["a", "c"]);
    expect(
      filterNotificationsForViewer(sample, { role: "admin", accountType: "user" }).map(n => n.id),
    ).toEqual(["a", "b", "c", "d"]);
  });

  it("rejette la réutilisation d’un setupToken OTP déjà consommé (protection rejeu)", async () => {
    const { completePhonePinSetup, requestPhonePinOtp, verifyPhonePinOtp } = await import("./otpAuth");
    const prevEnv = process.env.NODE_ENV;
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    process.env.NODE_ENV = "test";
    try {
      const phone = "+221775551234";
      const otpRes = await requestPhonePinOtp({ phone, purpose: "signup", ip: "127.0.0.1" });
      expect(otpRes.previewCode).toBeTruthy();
      const verified = await verifyPhonePinOtp({
        phone,
        code: otpRes.previewCode!,
        purpose: "signup",
        ip: "127.0.0.1",
      });
      await completePhonePinSetup({ setupToken: verified.setupToken, pin: "246810", name: "Test Replay", ip: "127.0.0.1" });
      await expect(
        completePhonePinSetup({ setupToken: verified.setupToken, pin: "135790", name: "Replay Attack", ip: "127.0.0.1" }),
      ).rejects.toThrow("INVALID_SETUP_TOKEN");
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }
  });

  it("gère le compte client optionnel Téléphone + PIN 4 chiffres sans affaiblir les comptes 6 chiffres", async () => {
    const { createClientPinFromTicket, hasPhoneAccount } = await import("./otpAuth");
    const { listBookingsForClientPhone } = await import("./booking");

    const clientPhone = "+221774443322";
    const otherPhone = "+221771110099";

    expect(await hasPhoneAccount(clientPhone)).toBe(false);

    // Invalid PIN length rejected
    await expect(
      createClientPinFromTicket({ phone: clientPhone, name: "Awa Diop", pin: "12", ip: "127.0.0.1" }),
    ).rejects.toThrow("INVALID_PIN");

    // Valid 4-digit client PIN created from verified ticket
    const created = await createClientPinFromTicket({
      phone: clientPhone,
      name: "Awa Diop",
      pin: "4829",
      ip: "127.0.0.1",
    });
    expect(created.user.accountType).toBe("user");
    expect(created.user.phone).toBe(clientPhone);
    expect(await hasPhoneAccount(clientPhone)).toBe(true);

    // Cannot overwrite an already-protected phone number
    await expect(
      createClientPinFromTicket({ phone: clientPhone, name: "Attacker", pin: "1111", ip: "127.0.0.1" }),
    ).rejects.toThrow("ACCOUNT_EXISTS");

    // Can log in with the 4-digit PIN
    const loggedIn = await loginWithPhonePin({ phone: clientPhone, pin: "4829", ip: "127.0.0.1" });
    expect(loggedIn.user.openId).toBe(`phone:${clientPhone}`);
    expect((await verifyBearerToken(`Bearer ${loggedIn.token}`))?.phone).toBe(clientPhone);

    // Wrong length or wrong PIN rejected with generic INVALID_CREDENTIALS
    await expect(
      loginWithPhonePin({ phone: clientPhone, pin: "482900", ip: "127.0.0.1" }),
    ).rejects.toThrow("INVALID_CREDENTIALS");

    // Standard 6-digit account cannot be probed with a 4-digit PIN
    await expect(
      loginWithPhonePin({ phone: "+221778887766", pin: "1234", ip: "127.0.0.1" }),
    ).rejects.toThrow("INVALID_CREDENTIALS");

    // Bookings lookup is strictly scoped to matching phone digits (and ignores short input)
    expect(await listBookingsForClientPhone("77")).toEqual([]);
    const otherBookings = await listBookingsForClientPhone(otherPhone);
    expect(otherBookings).toEqual([]);
  });
});
