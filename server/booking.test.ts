import { beforeEach, describe, expect, it } from "vitest";
import {
  createPublicBooking,
  decideSalonInDb,
  filterNotificationsForViewer,
  getPublicBooking,
  getReservedIntervals,
  hasSalonPermission,
  hashToken,
  isOverlapExclusionError,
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
import { addSalonPortfolioPhoto, upsertSalonStaffMember } from "./salonWorkspace";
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

    // Admin CANNOT change a paid plan while the active pack has not expired
    const { _setMockSalonSubscriptionForTest } = await import("./booking");
    await expect(updateSalonPlanInDb(created.id, "annual")).rejects.toThrow("PLAN_CHANGE_LOCKED");
    await expect(updateSalonPlanInDb(created.id, "free")).rejects.toThrow("PLAN_CHANGE_LOCKED");

    // Simulate expiration: bookings are blocked while public viewing stays available
    _setMockSalonSubscriptionForTest(created.id, {
      subscriptionExpiresAt: new Date(Date.now() - 60_000),
    });
    const publicAfterExpiry = await listPublicSalons();
    expect(publicAfterExpiry.some(s => s.code === created.code)).toBe(true);
    await expect(
      createPublicBooking({
        publicCode: created.code,
        serviceId: created.services[0]!.id,
        startsAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
        clientName: "Awa Diop",
        clientPhone: "+221772223344",
      }),
    ).rejects.toThrow("SUBSCRIPTION_EXPIRED");

    // Once expired, admin can switch/renew to annual pack and bookings resume
    const renewed = await updateSalonPlanInDb(created.id, "annual");
    expect(renewed.plan).toBe("annual");
    expect(renewed.subscriptionExpired).toBe(false);
    expect(renewed.canAdminChangePlan).toBe(false);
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
    await expect(
      registerPendingAccount({
        phone,
        pin: "123456",
        name: "Cliente PIN Faible",
        accountType: "user",
        ip: "127.0.0.1",
      }),
    ).rejects.toThrow("WEAK_PIN");

    await expect(
      registerPendingAccount({
        phone,
        pin: "000000",
        name: "Cliente PIN Faible",
        accountType: "user",
        ip: "127.0.0.1",
      }),
    ).rejects.toThrow("WEAK_PIN");

    await registerPendingAccount({
      phone,
      pin: "592847",
      name: "Cliente Reset Test",
      accountType: "user",
      ip: "127.0.0.1",
    });
    await setAccountStatusByAdmin({ openId: `phone:${phone}`, status: "active" });

    // Admin resets PIN to temporary value
    const afterReset = await resetAccountPinByAdmin({ openId: `phone:${phone}`, pin: "738294" });
    expect(afterReset.mustChangePin).toBe(true);

    // Login with temporary PIN exposes mustChangePin === true
    const tempLogin = await loginWithPhonePin({ phone, pin: "738294", ip: "127.0.0.1" });
    expect(tempLogin.user.mustChangePin).toBe(true);
    expect((await verifyBearerToken(`Bearer ${tempLogin.token}`))?.mustChangePin).toBe(true);

    // User cannot pick a weak PIN when changing
    await expect(
      changeOwnPin({ openId: `phone:${phone}`, newPin: "112233", ip: "127.0.0.1" }),
    ).rejects.toThrow("WEAK_PIN");

    // User sets their own new strong PIN
    const changed = await changeOwnPin({ openId: `phone:${phone}`, newPin: "908070", ip: "127.0.0.1" });
    expect(changed.mustChangePin).toBe(false);

    // Temporary PIN no longer works; new PIN logs in with mustChangePin === false
    await expect(loginWithPhonePin({ phone, pin: "738294", ip: "127.0.0.1" })).rejects.toThrow("INVALID_CREDENTIALS");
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

describe("salon workspace persistence & security", () => {
  it("enregistre logo, galerie, photos de prestations, équipe et plages bloquées sans exposer de champs privés côté public", async () => {
    const {
      addSalonBlockedRange,
      addSalonPortfolioPhoto,
      deleteSalonBlockedRange,
      deleteSalonPortfolioPhoto,
      deleteSalonStaffMember,
      loadServicePhotosMap,
      loadWorkspaceMapForSalons,
      sanitizeImageUrl,
      saveSalonLogo,
      saveSalonPortfolioCategories,
      saveServicePhoto,
      toPublicStaff,
      updateSalonPortfolioPhotoDuration,
      updateSalonStaffPatch,
      upsertSalonStaffMember,
    } = await import("./salonWorkspace");

    // Image URL validation rejects unsafe protocols & oversized payloads
    expect(sanitizeImageUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeImageUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(sanitizeImageUrl("//evil.example/a.png")).toBeNull();
    expect(sanitizeImageUrl("x".repeat(700_005))).toBeNull();
    const validPng = "data:image/png;base64,iVBORw0KGgo=";
    expect(sanitizeImageUrl(validPng)).toBe(validPng);

    // Create an approved salon to verify public exposure rules
    const salon = await registerSalonInDb({
      ownerUserId: 909,
      name: "Salon Workspace Test",
      city: "Dakar",
      address: "Mermoz",
      phone: "+221772223344",
      plan: "free",
    });

    await saveSalonLogo(salon.id, validPng);
    await expect(saveSalonLogo(salon.id, "javascript:alert(1)")).rejects.toThrow("INVALID_IMAGE");

    await saveSalonPortfolioCategories(salon.id, ["Tresses", "Mariée", "Tresses"]);
    const photo = await addSalonPortfolioPhoto(salon.id, {
      title: "Knotless Longues",
      category: "Tresses",
      serviceType: "coiffure",
      linkedServiceId: salon.services[0]!.id,
      imageUrl: validPng,
      durationMinutes: 150,
    });
    await updateSalonPortfolioPhotoDuration(salon.id, photo.id, 180);

    await saveServicePhoto(salon.id, salon.services[0]!.id, validPng);

    const staff = await upsertSalonStaffMember(salon.id, {
      name: "Mariama",
      email: "mariama@salon.sn",
      phone: "+221776665544",
      role: "Planning",
      pinHash: "salt123:hashedpin456",
      availableDays: [1, 2, 3, 4, 5],
      availableSlots: ["09:00", "10:30", "14:00"],
    });
    await updateSalonStaffPatch(salon.id, staff.id, {
      role: "Accueil",
      availableDays: [1, 3, 5],
      availableSlots: ["09:00", "15:00"],
    });

    const blocked = await addSalonBlockedRange(salon.id, {
      managerName: "Mariama",
      date: "2027-01-10",
      startTime: "12:00",
      endTime: "14:00",
      reason: "Pause déjeuner",
    });

    // Owner bundle includes private fields
    const ws = (await loadWorkspaceMapForSalons([salon.id])).get(salon.id);
    expect(ws?.logoUrl).toBe(validPng);
    expect(ws?.portfolioCategories).toEqual(["Tresses", "Mariée"]);
    expect(ws?.portfolioPhotos.find(p => p.id === photo.id)?.durationMinutes).toBe(180);
    expect(ws?.staff.find(m => m.id === staff.id)?.pinHash).toBe("salt123:hashedpin456");
    expect(ws?.staff.find(m => m.id === staff.id)?.role).toBe("Accueil");
    expect(ws?.blockedRanges.some(r => r.id === blocked.id)).toBe(true);

    const srvPhotos = await loadServicePhotosMap([salon.id]);
    expect(srvPhotos.get(salon.services[0]!.id)).toBe(validPng);

    // Public staff projection strips pinHash, email, phone
    const pubStaff = toPublicStaff(ws?.staff ?? []);
    expect(pubStaff[0]).not.toHaveProperty("pinHash");
    expect(pubStaff[0]).not.toHaveProperty("email");
    expect(pubStaff[0]).not.toHaveProperty("phone");

    // listPublicSalons exposes workspace fields while redacting private staff data
    const publicList = await listPublicSalons();
    const publicMatch = publicList.find(s => s.code === salon.code);
    expect(publicMatch?.logoUrl).toBe(validPng);
    expect(publicMatch?.portfolioPhotos.some(p => p.id === photo.id)).toBe(true);
    expect(publicMatch?.services[0]?.photoUrl).toBe(validPng);
    expect(publicMatch?.staff[0]).not.toHaveProperty("pinHash");
    expect(publicMatch?.staff[0]).not.toHaveProperty("email");
    expect(publicMatch?.staff[0]).not.toHaveProperty("phone");

    // Deletions persist cleanly
    await deleteSalonPortfolioPhoto(salon.id, photo.id);
    await deleteSalonStaffMember(salon.id, staff.id);
    await deleteSalonBlockedRange(salon.id, blocked.id);
    const afterDelete = (await loadWorkspaceMapForSalons([salon.id])).get(salon.id);
    expect(afterDelete?.portfolioPhotos.some(p => p.id === photo.id)).toBe(false);
    expect(afterDelete?.staff.some(m => m.id === staff.id)).toBe(false);
    expect(afterDelete?.blockedRanges.some(r => r.id === blocked.id)).toBe(false);
  });
});

describe("web push background notifications", () => {
  it("valide les endpoints HTTPS (anti-SSRF) et cible strictement admin, salons et rappels client", async () => {
    const {
      clearMemoryPushSubscriptionsForTest,
      isValidBase64UrlKey,
      isValidPushEndpoint,
      listPushSubscriptionsForDelivery,
      removePushSubscription,
      savePushSubscription,
      selectPushTargetsForNotification,
      sendWebPushForNotification,
    } = await import("./webPush");

    clearMemoryPushSubscriptionsForTest();

    // Endpoint & key validation
    expect(isValidPushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isValidPushEndpoint("https://localhost/push")).toBe(false);
    expect(isValidPushEndpoint("https://192.168.1.10/push")).toBe(false);
    expect(isValidPushEndpoint("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isValidPushEndpoint("https://user:pass@fcm.googleapis.com/push")).toBe(false);
    expect(isValidPushEndpoint("https://fcm.googleapis.com/fcm/send/valid-endpoint-1")).toBe(true);
    expect(isValidBase64UrlKey("bad key with spaces!", 12)).toBe(false);
    expect(isValidBase64UrlKey("short", 20)).toBe(false);
    expect(isValidBase64UrlKey("valid_base64-Key1234567890", 20)).toBe(true);

    const p256dh = "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
    const auth = "tBHItJI5svbpez7KI4CCXg";

    await savePushSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/admin-device",
      p256dh,
      auth,
      scopeRole: "admin",
    });
    await savePushSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/salon-a-device",
      p256dh,
      auth,
      scopeRole: "salon",
      salonCode: "NL-AAAA",
    });
    await savePushSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/salon-b-device",
      p256dh,
      auth,
      scopeRole: "salon",
      salonCode: "NL-BBBB",
    });
    await savePushSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/client-fatou",
      p256dh,
      auth,
      scopeRole: "client",
      clientPhoneNormalized: "+221771112233",
    });
    await savePushSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/client-awa",
      p256dh,
      auth,
      scopeRole: "client",
      clientPhoneNormalized: "+221774445566",
    });

    await expect(
      savePushSubscription({
        endpoint: "https://127.0.0.1/ssrf",
        p256dh,
        auth,
      }),
    ).rejects.toThrow("INVALID_ENDPOINT");

    const all = await listPushSubscriptionsForDelivery();
    expect(all.length).toBe(5);

    // Admin alerts stay strictly on admin devices
    const adminTargets = selectPushTargetsForNotification(all, {
      id: "n-admin",
      title: "Nouveau salon",
      body: "Validation",
      audience: "salons",
      kind: "system",
      targetUrl: "/#admin",
    });
    expect(adminTargets.map(s => s.endpoint)).toEqual([
      "https://fcm.googleapis.com/fcm/send/admin-device",
    ]);

    // Salon-specific alert goes to matching salon + admin
    const salonATargets = selectPushTargetsForNotification(all, {
      id: "n-rdv",
      title: "Nouveau RDV",
      body: "Fatou",
      audience: "salon",
      salonCode: "NL-AAAA",
      kind: "booking_reminder",
      targetUrl: "/gestion",
    });
    expect(salonATargets.map(s => s.endpoint).sort()).toEqual([
      "https://fcm.googleapis.com/fcm/send/admin-device",
      "https://fcm.googleapis.com/fcm/send/salon-a-device",
    ]);

    // Client booking reminder goes strictly to matching client phone (+ admin)
    const reminderTargets = selectPushTargetsForNotification(
      all,
      {
        id: "n-rem",
        title: "Rappel RDV",
        body: "Dans 30 min",
        audience: "clients",
        kind: "booking_reminder",
        targetUrl: "/ticket/NL-TEST",
      },
      { targetClientPhone: "77 111 22 33" },
    );
    expect(reminderTargets.map(s => s.endpoint).sort()).toEqual([
      "https://fcm.googleapis.com/fcm/send/admin-device",
      "https://fcm.googleapis.com/fcm/send/client-fatou",
    ]);

    // Public announcement reaches everyone
    const publicTargets = selectPushTargetsForNotification(all, {
      id: "n-all",
      title: "Info",
      body: "Bienvenue",
      audience: "all",
      kind: "announcement",
    });
    expect(publicTargets.length).toBe(5);

    // Without VAPID env vars, send gracefully skips instead of crashing
    const prevPub = process.env.VAPID_PUBLIC_KEY;
    const prevPriv = process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    try {
      const res = await sendWebPushForNotification({
        id: "n-skip",
        title: "Test",
        body: "Test",
        audience: "all",
        kind: "announcement",
      });
      expect(res.skipped).toBe(true);
    } finally {
      if (prevPub !== undefined) process.env.VAPID_PUBLIC_KEY = prevPub;
      if (prevPriv !== undefined) process.env.VAPID_PRIVATE_KEY = prevPriv;
    }

    // Unsubscribe removes endpoint
    await removePushSubscription("https://fcm.googleapis.com/fcm/send/client-awa");
    const afterRemove = await listPushSubscriptionsForDelivery();
    expect(afterRemove.some(s => s.endpoint.endsWith("client-awa"))).toBe(false);
  });
});

describe("étapes 1 à 3 : durée serveur, staffId obligatoire et anti-chevauchement", () => {
  it("ignore toute durée falsifiée par le navigateur et valide photoId par salon", async () => {
    const salonA = await registerSalonInDb({
      ownerUserId: 901,
      name: "Salon Durée A",
      city: "Dakar",
      address: "Plateau",
      phone: "77 100 00 01",
      plan: "free",
    });
    const salonB = await registerSalonInDb({
      ownerUserId: 902,
      name: "Salon Durée B",
      city: "Dakar",
      address: "Mermoz",
      phone: "77 100 00 02",
      plan: "free",
    });
    const serviceA = salonA.services[0]!; // 45 min par défaut

    const photoB = await addSalonPortfolioPhoto(salonB.id, {
      title: "Tresses longues B",
      category: "Tresses",
      serviceType: "coiffure",
      imageUrl: "/gallery/tresses-stitch-box-braids-longues.png",
      durationMinutes: 180,
    });
    const photoA = await addSalonPortfolioPhoto(salonA.id, {
      title: "Nattes vagues A",
      category: "Nattes",
      serviceType: "coiffure",
      imageUrl: "/gallery/nattes-couchees-motifs-vagues.png",
      durationMinutes: 120,
    });

    const start1 = new Date("2028-02-10T10:00:00.000Z");
    // Tentative de falsification : durationMinutes = 15 envoyé malgré tout
    const bookedSpoofed = await createPublicBooking({
      publicCode: salonA.code,
      serviceId: serviceA.id,
      startsAt: start1,
      clientName: "Aminata",
      clientPhone: "77 200 00 01",
      ...({ durationMinutes: 15 } as Record<string, unknown>),
    } as Parameters<typeof createPublicBooking>[0]);
    expect(bookedSpoofed.endsAt.getTime() - start1.getTime()).toBe(serviceA.duration * 60_000);

    // Un photoId appartenant au salon A applique bien sa durée serveur (120 min)
    const start2 = new Date("2028-02-10T14:00:00.000Z");
    const bookedPhoto = await createPublicBooking({
      publicCode: salonA.code,
      serviceId: serviceA.id,
      photoId: photoA.id,
      startsAt: start2,
      clientName: "Fatou",
      clientPhone: "77 200 00 02",
    });
    expect(bookedPhoto.endsAt.getTime() - start2.getTime()).toBe(120 * 60_000);

    // Un photoId appartenant à un autre salon est strictement rejeté
    await expect(
      createPublicBooking({
        publicCode: salonA.code,
        serviceId: serviceA.id,
        photoId: photoB.id,
        startsAt: new Date("2028-02-11T10:00:00.000Z"),
        clientName: "Mariama",
        clientPhone: "77 200 00 03",
      }),
    ).rejects.toThrow("PHOTO_NOT_FOUND");
  });

  it("autorise deux gérantes à la même heure, attribue la 1re libre et filtre reservedIntervals", async () => {
    const salon = await registerSalonInDb({
      ownerUserId: 903,
      name: "Salon Multi-Gérantes",
      city: "Dakar",
      address: "Almadies",
      phone: "77 300 00 01",
      plan: "free",
    });
    const otherSalon = await registerSalonInDb({
      ownerUserId: 904,
      name: "Salon Externe",
      city: "Dakar",
      address: "Yoff",
      phone: "77 300 00 02",
      plan: "free",
    });
    const service = salon.services[0]!;

    const staff1 = await upsertSalonStaffMember(salon.id, {
      name: "Khady",
      role: "Planning",
      availableDays: [0, 1, 2, 3, 4, 5, 6],
    });
    const staff2 = await upsertSalonStaffMember(salon.id, {
      name: "Binta",
      role: "Planning",
      availableDays: [0, 1, 2, 3, 4, 5, 6],
    });
    const foreignStaff = await upsertSalonStaffMember(otherSalon.id, {
      name: "Intruse",
      role: "Planning",
    });

    const slot = new Date("2028-02-12T10:00:00.000Z");

    // Rejette une gérante qui n'appartient pas au salon
    await expect(
      createPublicBooking({
        publicCode: salon.code,
        serviceId: service.id,
        staffId: foreignStaff.id,
        startsAt: slot,
        clientName: "Ndeye",
        clientPhone: "77 300 00 10",
      }),
    ).rejects.toThrow("STAFF_NOT_FOUND");

    // Réservation sur staff1
    const r1 = await createPublicBooking({
      publicCode: salon.code,
      serviceId: service.id,
      staffId: staff1.id,
      startsAt: slot,
      clientName: "Aïssatou",
      clientPhone: "77 300 00 11",
    });
    expect(r1.staffId).toBe(staff1.id);

    // Deuxième réservation à la MÊME HEURE sur staff2 : autorisée !
    const r2 = await createPublicBooking({
      publicCode: salon.code,
      serviceId: service.id,
      staffId: staff2.id,
      startsAt: slot,
      clientName: "Coumba",
      clientPhone: "77 300 00 12",
    });
    expect(r2.staffId).toBe(staff2.id);

    // reservedIntervals filtré par gérante ne retourne que le créneau de cette gérante
    const from = new Date("2028-02-12T00:00:00.000Z");
    const to = new Date("2028-02-12T23:59:59.000Z");
    const onlyStaff1 = await getReservedIntervals(salon.id, from, to, staff1.id);
    expect(onlyStaff1).toHaveLength(1);
    expect(onlyStaff1[0]?.staffId).toBe(staff1.id);

    // « Peu importe » (any) attribue la première gérante libre (la gérante principale si libre)
    const r3 = await createPublicBooking({
      publicCode: salon.code,
      serviceId: service.id,
      staffId: "any",
      startsAt: slot,
      clientName: "Dieynaba",
      clientPhone: "77 300 00 13",
    });
    expect(r3.staffId).toBe(`principal-${salon.id}`);

    // Maintenant les 3 gérantes sont prises à 10:00 : une 4e demande échoue
    await expect(
      createPublicBooking({
        publicCode: salon.code,
        serviceId: service.id,
        staffId: "any",
        startsAt: slot,
        clientName: "Oumou",
        clientPhone: "77 300 00 14",
      }),
    ).rejects.toThrow("SLOT_UNAVAILABLE");
  });

  it("empêche les doubles réservations simultanées, reconnaît 23P01 et libère un créneau annulé", async () => {
    expect(isOverlapExclusionError({ code: "23P01" })).toBe(true);
    expect(isOverlapExclusionError({ cause: { code: "23P01" } })).toBe(true);
    expect(isOverlapExclusionError({ code: "23505" })).toBe(false);

    const salon = await registerSalonInDb({
      ownerUserId: 905,
      name: "Salon Anti-Chevauchement",
      city: "Dakar",
      address: "Sacré-Cœur",
      phone: "77 400 00 01",
      plan: "free",
    });
    const service = salon.services[0]!;
    const staff = await upsertSalonStaffMember(salon.id, {
      name: "Rama",
      role: "Planning",
      availableDays: [0, 1, 2, 3, 4, 5, 6],
    });
    const slot = new Date("2028-02-15T11:00:00.000Z");

    const results = await Promise.allSettled([
      createPublicBooking({
        publicCode: salon.code,
        serviceId: service.id,
        staffId: staff.id,
        startsAt: slot,
        clientName: "Cliente 1",
        clientPhone: "77 400 00 11",
      }),
      createPublicBooking({
        publicCode: salon.code,
        serviceId: service.id,
        staffId: staff.id,
        startsAt: slot,
        clientName: "Cliente 2",
        clientPhone: "77 400 00 12",
      }),
    ]);

    const fulfilled = results.filter(r => r.status === "fulfilled");
    const rejected = results.filter(r => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason?.message).toBe("SLOT_UNAVAILABLE");

    // Annuler le rendez-vous libère immédiatement le créneau
    const createdRef = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof createPublicBooking>>>).value.reference;
    await updateBookingStatusByAdmin(createdRef, "cancelled");

    const rebooked = await createPublicBooking({
      publicCode: salon.code,
      serviceId: service.id,
      staffId: staff.id,
      startsAt: slot,
      clientName: "Cliente 3",
      clientPhone: "77 400 00 13",
    });
    expect(rebooked.reference).toBeTruthy();
    expect(rebooked.staffId).toBe(staff.id);
  });

  it("crée un salon dédié permanent pour l’admin avec un openId borné à 64 caractères", async () => {
    const {
      buildAdminOwnerOpenId,
      ensureAdminDedicatedSalon,
      verifyAdminMfaToken,
    } = await import("./adminAuth");
    const longEmail = `${"superlongadminprefix".repeat(4)}@example.com`;
    const longOpenId = buildAdminOwnerOpenId(longEmail);
    expect(longOpenId.length).toBeLessThanOrEqual(64);
    expect(longOpenId.startsWith("admin:")).toBe(true);

    const first = await ensureAdminDedicatedSalon("admin-salon@nalia.sn");
    const second = await ensureAdminDedicatedSalon("admin-salon@nalia.sn");
    expect(first.openId).toBe(second.openId);
    expect(first.salon.publicCode).toBe(second.salon.publicCode);
    expect(first.salon.status).toBe("approved");
    expect(first.salon.plan).toBe("annual");
    expect(first.salon.subscriptionExpiresAt!.getTime()).toBeGreaterThan(Date.now());

    // A non-admin Bearer token must never pass verifyAdminMfaToken
    expect(await verifyAdminMfaToken("Bearer not-a-valid-admin-jwt")).toBeNull();
  });
});



