import crypto from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";
import { bookings, salonMembers, salons, users } from "../drizzle/schema";
import { getDb, safeDbErrorCode } from "./db";
import { ENV } from "./_core/env";
import { checkRateLimitPersistent } from "./_core/rateLimit";
import { isWeakSixDigitPin } from "../shared/pinPolicy";
import { createBroadcastNotification } from "./notificationsHub";

export type AuthChannel = "email" | "phone";
export type AccountType = "user" | "salon";

export type OtpSessionUser = {
  id: number;
  openId: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: "user" | "admin";
  accountType?: AccountType;
  mustChangePin?: boolean;
  loginMethod: AuthChannel | "supabase";
  verifiedAt: string;
};

export type AccountStatus = "active" | "pending_approval" | "rejected";

export type AdminAccountView = {
  id: number;
  openId: string;
  name: string;
  phone: string | null;
  email: string | null;
  accountType: AccountType;
  status: AccountStatus;
  mustChangePin?: boolean;
  salonCode: string | null;
  createdAt: string;
  lastSignedIn: string;
  hasPin: boolean;
};

type OtpEntry = {
  channel: AuthChannel;
  identifier: string;
  salt: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
};

type AccountRecord = {
  id: number;
  openId: string;
  name: string;
  email: string | null;
  phone: string | null;
  pinSalt: string | null;
  pinHash: string | null;
  accountType: AccountType;
  status: AccountStatus;
  mustChangePin?: boolean;
  pinKind?: "pin4" | "pin6";
  salonCode: string | null;
  role: "user" | "admin";
  loginMethod: AuthChannel | "supabase";
  createdAt: string;
  lastSignedIn: string;
};

const PIN_RESET_MARKER = "pin_reset_required";
const CLIENT_PIN4_MARKER = "client_pin4";

function computeTeamRoleMarker(account: AccountRecord): string | null {
  if (account.mustChangePin) return PIN_RESET_MARKER;
  if (account.pinKind === "pin4" && account.accountType === "user") return CLIENT_PIN4_MARKER;
  return null;
}

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const PIN_LOCK_MAX_ATTEMPTS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
const SESSION_TTL = "7d";
const PIN_SETUP_TTL = "10m";

const otpStore = new Map<string, OtpEntry>();
const accountsByOpenId = new Map<string, AccountRecord>();
const pinFailures = new Map<string, { count: number; lockedUntil: number }>();
const consumedSetupJtis = new Map<string, number>();
let nextAccountId = 1;

function getSecretKey() {
  return new TextEncoder().encode(ENV.authSecret);
}

function hashOtp(code: string, salt: string) {
  return crypto
    .createHmac("sha256", salt)
    .update(code)
    .digest("hex");
}

function safeEqualHex(a: string, b: string) {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashSecretPin(pin: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(`nalia-secret-pin-v1:${pin}`, salt, 64);
  return { salt, hash: derived.toString("hex") };
}

function verifySecretPin(pin: string, salt: string | null, expectedHash: string | null): boolean {
  if (!salt || !expectedHash) return false;
  const { hash } = hashSecretPin(pin, salt);
  return safeEqualHex(hash, expectedHash);
}

function isValidSecretPin(pin: string): boolean {
  return /^\d{6}$/.test(pin);
}

function isValidClientPin4(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function normalizePhoneE164(value: string) {
  const cleaned = value.trim().replace(/[^\d+]/g, "").replace(/^00/, "+");
  if (cleaned.startsWith("+")) return cleaned;
  // Default to Senegal (+221) if a 9-digit local number is provided
  if (/^\d{9}$/.test(cleaned)) return `+221${cleaned}`;
  return `+${cleaned}`;
}

export function normalizeIdentifier(channel: AuthChannel, raw: string) {
  return channel === "email" ? normalizeEmail(raw) : normalizePhoneE164(raw);
}

export function isValidIdentifier(channel: AuthChannel, normalized: string) {
  if (channel === "email") {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) && normalized.length <= 254;
  }
  return /^\+\d{8,15}$/.test(normalized);
}

export function hasAnyAdminConfigured() {
  return Boolean(ENV.ownerEmail || ENV.adminPassword.trim());
}

function getSupabaseHttpsOrigin(): string | null {
  if (!ENV.isSupabaseConfigured) return null;
  try {
    const parsed = new URL(ENV.supabaseUrl);
    if (parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export async function requestOtpCode(input: {
  channel: AuthChannel;
  identifier: string;
  ip: string;
}): Promise<{
  ok: true;
  channel: AuthChannel;
  maskedIdentifier: string;
  expiresInSeconds: number;
  supabaseMode: boolean;
  previewCode?: string;
}> {
  const normalized = normalizeIdentifier(input.channel, input.identifier);
  if (!isValidIdentifier(input.channel, normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }

  const ipLimit = await checkRateLimitPersistent(`otp-req-ip:${input.ip}`, 20, 15 * 60 * 1000);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);

  const idLimit = await checkRateLimitPersistent(`otp-req-id:${normalized}`, 5, 15 * 60 * 1000);
  if (!idLimit.allowed) throw new Error(`RATE_LIMITED:${idLimit.retryAfterSeconds}`);

  const maskedIdentifier =
    input.channel === "email"
      ? normalized.replace(/(^.).+(@.*$)/, "$1***$2")
      : normalized.replace(/^(\+\d{3})\d+(\d{2})$/, "$1 •••• $2");

  const supabaseOrigin = getSupabaseHttpsOrigin();
  if (supabaseOrigin) {
    const body =
      input.channel === "email"
        ? { email: normalized, create_user: true }
        : { phone: normalized, create_user: true };

    const response = await fetch(`${supabaseOrigin}/auth/v1/otp`, {
      method: "POST",
      headers: {
        apikey: ENV.supabaseAnonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) {
      throw new Error(response.status === 429 ? "RATE_LIMITED:60" : "SUPABASE_OTP_FAILED");
    }

    return {
      ok: true,
      channel: input.channel,
      maskedIdentifier,
      expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
      supabaseMode: true,
    };
  }

  const now = Date.now();
  // Prune expired OTP entries
  for (const [k, v] of otpStore) {
    if (v.expiresAt <= now) otpStore.delete(k);
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const code = String(crypto.randomInt(100000, 1_000_000));
  const key = `${input.channel}:${normalized}`;

  otpStore.set(key, {
    channel: input.channel,
    identifier: normalized,
    salt,
    codeHash: hashOtp(code, salt),
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
  });

  // Never leak OTP codes in production. When Supabase is not configured in local dev,
  // expose the code only to facilitate development testing before email/SMS wiring.
  const canReturnPreviewCode = !ENV.isProduction && !ENV.isSupabaseConfigured;
  if (canReturnPreviewCode) {
    console.info(`[NALIA OTP dev] ${input.channel} ${maskedIdentifier} -> ${code}`);
  }

  return {
    ok: true,
    channel: input.channel,
    maskedIdentifier,
    expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    supabaseMode: false,
    ...(canReturnPreviewCode ? { previewCode: code } : {}),
  };
}

function upsertAccount(params: {
  openId: string;
  channel: AuthChannel | "supabase";
  email: string | null;
  phone: string | null;
  name?: string;
}): AccountRecord {
  const nowIso = new Date().toISOString();
  const existing = accountsByOpenId.get(params.openId);
  if (existing) {
    existing.lastSignedIn = nowIso;
    if (params.name?.trim()) existing.name = params.name.trim().slice(0, 120);
    if (params.email) existing.email = params.email;
    if (params.phone) existing.phone = params.phone;
    existing.role = "user";
    return existing;
  }

  const defaultName =
    params.name?.trim().slice(0, 120) ||
    (params.email ? params.email.split("@")[0] : params.phone || "Utilisateur");

  const account: AccountRecord = {
    id: nextAccountId++,
    openId: params.openId,
    name: defaultName,
    email: params.email,
    phone: params.phone,
    pinSalt: null,
    pinHash: null,
    accountType: "user",
    status: "active",
    salonCode: null,
    // Standard OTP accounts NEVER hold admin privileges; admin requires /#admin 2FA.
    role: "user",
    loginMethod: params.channel,
    createdAt: nowIso,
    lastSignedIn: nowIso,
  };
  accountsByOpenId.set(params.openId, account);
  return account;
}

function toAdminAccountView(account: AccountRecord): AdminAccountView {
  return {
    id: account.id,
    openId: account.openId,
    name: account.name,
    phone: account.phone,
    email: account.email,
    accountType: account.accountType,
    status: account.status,
    mustChangePin: Boolean(account.mustChangePin),
    salonCode: account.salonCode,
    createdAt: account.createdAt,
    lastSignedIn: account.lastSignedIn,
    hasPin: Boolean(account.pinHash),
  };
}

function generateSalonPublicCode() {
  const digits = crypto.randomInt(1000, 10000);
  return `NL-${digits}`;
}

const VALID_ACCOUNT_STATUSES = new Set<AccountStatus>(["active", "pending_approval", "rejected"]);

function normalizeAccountStatus(raw: unknown): AccountStatus {
  return typeof raw === "string" && VALID_ACCOUNT_STATUSES.has(raw as AccountStatus)
    ? (raw as AccountStatus)
    : "active";
}

function accountStatusToSalonStatus(status: AccountStatus): "approved" | "pending" | "rejected" {
  if (status === "active") return "approved";
  if (status === "rejected") return "rejected";
  return "pending";
}

async function loadAccountFromDbByOpenId(openId: string): Promise<AccountRecord | null> {
  const db = await getDb();
  if (!db) return null;
  try {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.openId, openId))
      .limit(1);
    const row = rows[0];
    if (!row) return null;

    let salonCode: string | null = null;
    if (row.accountType === "salon") {
      const salonRows = await db
        .select({ publicCode: salons.publicCode })
        .from(salons)
        .where(eq(salons.ownerUserId, row.id))
        .limit(1);
      salonCode = salonRows[0]?.publicCode ?? null;
    }

    const record: AccountRecord = {
      id: row.id,
      openId: row.openId,
      name: row.name || "Utilisateur",
      email: row.email ?? null,
      phone: row.phone ?? null,
      pinSalt: row.pinSalt ?? null,
      pinHash: row.pinHash ?? null,
      accountType: row.accountType === "salon" ? "salon" : "user",
      status: normalizeAccountStatus(row.accountStatus),
      mustChangePin: row.teamRole === PIN_RESET_MARKER,
      pinKind: row.teamRole === CLIENT_PIN4_MARKER && row.accountType !== "salon" ? "pin4" : "pin6",
      salonCode,
      role: row.role === "admin" ? "admin" : "user",
      loginMethod: row.loginMethod === "email" || row.loginMethod === "supabase" ? row.loginMethod : "phone",
      createdAt: row.createdAt.toISOString(),
      lastSignedIn: row.lastSignedIn.toISOString(),
    };
    accountsByOpenId.set(record.openId, record);
    return record;
  } catch (error) {
    console.warn(`[Auth] Lecture compte DB ignorée (${safeDbErrorCode(error)})`);
    return null;
  }
}

async function syncAccountToDb(
  account: AccountRecord,
  salonDetails?: { salonName: string; city: string; plan: "free" | "monthly" | "annual" },
) {
  const db = await getDb();
  if (!db) return;
  try {
    const existingRows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.openId, account.openId))
      .limit(1);

    let dbUserId = existingRows[0]?.id;
    if (dbUserId) {
      await db
        .update(users)
        .set({
          name: account.name,
          phone: account.phone,
          pinSalt: account.pinSalt,
          pinHash: account.pinHash,
          accountType: account.accountType,
          accountStatus: account.status,
          teamRole: computeTeamRoleMarker(account),
          loginMethod: account.loginMethod,
          lastSignedIn: new Date(),
        })
        .where(eq(users.id, dbUserId));
    } else {
      const inserted = await db
        .insert(users)
        .values({
          openId: account.openId,
          name: account.name,
          email: account.email,
          phone: account.phone,
          pinSalt: account.pinSalt,
          pinHash: account.pinHash,
          accountType: account.accountType,
          accountStatus: account.status,
          teamRole: computeTeamRoleMarker(account),
          loginMethod: account.loginMethod,
          role: "user",
          lastSignedIn: new Date(),
        })
        .returning({ id: users.id });
      dbUserId = inserted[0]?.id;
    }

    if (dbUserId) {
      account.id = dbUserId;
    }

    if (account.accountType === "salon" && dbUserId) {
      const existingSalon = await db
        .select({ id: salons.id, publicCode: salons.publicCode })
        .from(salons)
        .where(eq(salons.ownerUserId, dbUserId))
        .limit(1);

      const targetSalonStatus = accountStatusToSalonStatus(account.status);
      if (existingSalon[0]) {
        account.salonCode = existingSalon[0].publicCode;
        await db
          .update(salons)
          .set({ status: targetSalonStatus, updatedAt: new Date() })
          .where(eq(salons.id, existingSalon[0].id));
      } else if (salonDetails) {
        const publicCode = account.salonCode || generateSalonPublicCode();
        await db.insert(salons).values({
          ownerUserId: dbUserId,
          name: salonDetails.salonName,
          publicCode,
          city: salonDetails.city,
          phone: account.phone,
          // Auto-approve membership so QR code works immediately.
          // Self-service signup passes plan: "free" (1-month trial); admin creation passes chosen plan.
          status: targetSalonStatus,
          plan: salonDetails.plan,
        });
        account.salonCode = publicCode;
      }
    }
  } catch (error) {
    console.warn(`[Auth] Synchronisation compte DB ignorée (${safeDbErrorCode(error)})`);
  }
}

export async function listAccountsForAdmin(): Promise<AdminAccountView[]> {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db.select().from(users);
      const salonRows = await db
        .select({ ownerUserId: salons.ownerUserId, publicCode: salons.publicCode })
        .from(salons);
      const salonCodeByOwner = new Map<number, string>();
      for (const s of salonRows) {
        if (!salonCodeByOwner.has(s.ownerUserId)) {
          salonCodeByOwner.set(s.ownerUserId, s.publicCode);
        }
      }

      const views: AdminAccountView[] = rows.map(row => {
        const salonCode = salonCodeByOwner.get(row.id) ?? null;
        const record: AccountRecord = {
          id: row.id,
          openId: row.openId,
          name: row.name || "Utilisateur",
          email: row.email ?? null,
          phone: row.phone ?? null,
          pinSalt: row.pinSalt ?? null,
          pinHash: row.pinHash ?? null,
          accountType: row.accountType === "salon" ? "salon" : "user",
          status: normalizeAccountStatus(row.accountStatus),
          mustChangePin: row.teamRole === PIN_RESET_MARKER,
          pinKind: row.teamRole === CLIENT_PIN4_MARKER && row.accountType !== "salon" ? "pin4" : "pin6",
          salonCode,
          role: row.role === "admin" ? "admin" : "user",
          loginMethod: row.loginMethod === "email" || row.loginMethod === "supabase" ? row.loginMethod : "phone",
          createdAt: row.createdAt.toISOString(),
          lastSignedIn: row.lastSignedIn.toISOString(),
        };
        accountsByOpenId.set(record.openId, record);
        return toAdminAccountView(record);
      });

      return views.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (error) {
      console.warn(`[Auth] Liste comptes DB ignorée (${safeDbErrorCode(error)})`);
    }
  }
  return Array.from(accountsByOpenId.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toAdminAccountView);
}

export async function createAccountByAdmin(input: {
  phone: string;
  pin: string;
  name: string;
  accountType: AccountType;
  salonName?: string;
  city?: string;
  plan?: "free" | "monthly" | "annual";
}): Promise<AdminAccountView> {
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  const cleanName = input.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error("INVALID_NAME");
  }

  const openId = `phone:${normalized}`;
  const existingDb = await loadAccountFromDbByOpenId(openId);
  if (existingDb || accountsByOpenId.has(openId)) {
    throw new Error("ACCOUNT_EXISTS");
  }

  const nowIso = new Date().toISOString();
  const { salt, hash } = hashSecretPin(cleanPin);
  const salonCode = input.accountType === "salon" ? generateSalonPublicCode() : null;

  const account: AccountRecord = {
    id: nextAccountId++,
    openId,
    name: cleanName,
    email: null,
    phone: normalized,
    pinSalt: salt,
    pinHash: hash,
    accountType: input.accountType,
    status: "active",
    salonCode,
    role: "user",
    loginMethod: "phone",
    createdAt: nowIso,
    lastSignedIn: nowIso,
  };
  accountsByOpenId.set(openId, account);

  const salonDetails =
    input.accountType === "salon"
      ? {
          salonName: (input.salonName?.trim() || cleanName).slice(0, 160),
          city: (input.city?.trim() || "Dakar").slice(0, 100),
          plan: input.plan ?? "monthly",
        }
      : undefined;

  await syncAccountToDb(account, salonDetails);
  return toAdminAccountView(account);
}

/**
 * Self-service registration awaiting manual Super Admin validation
 * (used while SMS/SMTP OTP delivery is not configured yet).
 */
export async function registerPendingAccount(input: {
  phone: string;
  pin: string;
  name: string;
  accountType: AccountType;
  salonName?: string;
  city?: string;
  plan?: "free" | "monthly" | "annual";
  ip: string;
}): Promise<{ ok: true; status: "active" | "pending_approval" }> {
  const ipLimit = await checkRateLimitPersistent(`signup-pending-ip:${input.ip}`, 10, 15 * 60 * 1000);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);

  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  if (isWeakSixDigitPin(cleanPin)) {
    throw new Error("WEAK_PIN");
  }
  const cleanName = input.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error("INVALID_NAME");
  }

  const openId = `phone:${normalized}`;
  const existingDb = await loadAccountFromDbByOpenId(openId);
  if (existingDb || accountsByOpenId.has(openId)) {
    throw new Error("ACCOUNT_EXISTS");
  }

  const nowIso = new Date().toISOString();
  const { salt, hash } = hashSecretPin(cleanPin);
  const salonCode = input.accountType === "salon" ? generateSalonPublicCode() : null;

  // Accounts are approved immediately with a 1-month free trial ("free") for salons.
  // Paid salon packs (monthly / annual) are activated by the administrator after payment verification.
  const requestedPlan = input.plan ?? "free";
  const account: AccountRecord = {
    id: nextAccountId++,
    openId,
    name: cleanName,
    email: null,
    phone: normalized,
    pinSalt: salt,
    pinHash: hash,
    accountType: input.accountType,
    status: "active",
    salonCode,
    role: "user",
    loginMethod: "phone",
    createdAt: nowIso,
    lastSignedIn: nowIso,
  };
  accountsByOpenId.set(openId, account);

  const salonDetails =
    input.accountType === "salon"
      ? {
          salonName: (input.salonName?.trim() || cleanName).slice(0, 160),
          city: (input.city?.trim() || "Dakar").slice(0, 100),
          plan: "free" as const,
        }
      : undefined;

  await syncAccountToDb(account, salonDetails);

  const maskedPhone = `${normalized.slice(0, 4)}****${normalized.slice(-2)}`;
  await createBroadcastNotification({
    title:
      input.accountType === "salon"
        ? requestedPlan !== "free"
          ? `Nouveau salon · Essai 1 mois (pack ${requestedPlan === "annual" ? "Annuel" : "Mensuel"} demandé)`
          : "Nouveau salon inscrit (essai 1 mois gratuit)"
        : "Nouveau compte inscrit",
    body: `${cleanName} (${maskedPhone})${salonDetails ? ` · ${salonDetails.salonName} (${salonDetails.city})` : ""}${input.accountType === "salon" ? " est actif immédiatement en essai 1 mois gratuit." : " a créé son compte."}`,
    audience: "salons",
    salonCode: account.salonCode ?? undefined,
    kind: "system",
    targetUrl: "/#admin",
  }).catch(() => undefined);

  return { ok: true, status: "active" };
}

export async function setAccountStatusByAdmin(input: {
  openId: string;
  status: AccountStatus;
}): Promise<AdminAccountView> {
  const account = (await loadAccountFromDbByOpenId(input.openId)) ?? accountsByOpenId.get(input.openId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");
  account.status = input.status;
  if (input.status === "active") {
    pinFailures.delete(input.openId);
  }
  await syncAccountToDb(account);

  if (input.status === "active") {
    await createBroadcastNotification({
      title: "Accès validé par l’administrateur",
      body: `Le compte ${account.name} est désormais actif. Vous pouvez vous connecter avec votre numéro et code secret.`,
      audience: account.accountType === "salon" ? "salons" : "clients",
      salonCode: account.salonCode ?? undefined,
      kind: "system",
      targetUrl: "/connexion",
    }).catch(() => undefined);
  }

  return toAdminAccountView(account);
}

export async function resetAccountPinByAdmin(input: {
  openId: string;
  pin: string;
}): Promise<AdminAccountView> {
  const account = (await loadAccountFromDbByOpenId(input.openId)) ?? accountsByOpenId.get(input.openId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  const { salt, hash } = hashSecretPin(cleanPin);
  account.pinSalt = salt;
  account.pinHash = hash;
  account.mustChangePin = true;
  pinFailures.delete(input.openId);
  await syncAccountToDb(account);
  return toAdminAccountView(account);
}

export async function changeOwnPin(input: {
  openId: string;
  newPin: string;
  currentPin?: string;
  ip: string;
}): Promise<{ ok: true; mustChangePin: false }> {
  const rate = await checkRateLimitPersistent(`pin-change:${input.openId}:${input.ip}`, 10, 15 * 60 * 1000);
  if (!rate.allowed) throw new Error(`RATE_LIMITED:${rate.retryAfterSeconds}`);

  const account = (await loadAccountFromDbByOpenId(input.openId)) ?? accountsByOpenId.get(input.openId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");
  if (account.status !== "active") throw new Error("ACCOUNT_PENDING");

  if (!account.mustChangePin) {
    const cleanCurrent = (input.currentPin ?? "").replace(/\D/g, "");
    const expectedLen = account.pinKind === "pin4" && account.accountType === "user" ? 4 : 6;
    if (cleanCurrent.length !== expectedLen || !verifySecretPin(cleanCurrent, account.pinSalt, account.pinHash)) {
      throw new Error("INVALID_CREDENTIALS");
    }
  }

  const cleanNew = input.newPin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanNew)) throw new Error("INVALID_PIN");
  if (isWeakSixDigitPin(cleanNew)) throw new Error("WEAK_PIN");

  const { salt, hash } = hashSecretPin(cleanNew);
  account.pinSalt = salt;
  account.pinHash = hash;
  account.pinKind = "pin6";
  account.mustChangePin = false;
  pinFailures.delete(input.openId);
  await syncAccountToDb(account);
  return { ok: true, mustChangePin: false };
}

export async function deleteAccountByAdmin(input: { openId: string }): Promise<void> {
  const account = (await loadAccountFromDbByOpenId(input.openId)) ?? accountsByOpenId.get(input.openId);
  if (!account) throw new Error("ACCOUNT_NOT_FOUND");

  const db = await getDb();
  if (db) {
    try {
      const ownedSalons = await db
        .select({ id: salons.id })
        .from(salons)
        .where(eq(salons.ownerUserId, account.id));
      const salonIds = ownedSalons.map(s => s.id);
      if (salonIds.length > 0) {
        const linkedBookings = await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(inArray(bookings.salonId, salonIds))
          .limit(1);
        if (linkedBookings.length > 0) {
          throw new Error("HAS_LINKED_DATA");
        }
        await db.delete(salonMembers).where(inArray(salonMembers.salonId, salonIds));
        await db.delete(salons).where(inArray(salons.id, salonIds));
      }
      await db.delete(salonMembers).where(eq(salonMembers.userId, account.id));
      await db.delete(users).where(eq(users.id, account.id));
    } catch (error) {
      if (error instanceof Error && error.message === "HAS_LINKED_DATA") {
        throw error;
      }
      console.warn(`[Auth] Suppression compte DB ignorée (${safeDbErrorCode(error)})`);
    }
  }

  accountsByOpenId.delete(input.openId);
  pinFailures.delete(input.openId);
}

// Seed 2 ready-to-test accounts strictly outside production (hashing PINs via scrypt).
function seedDevTestAccounts() {
  if (ENV.isProduction || process.env.SEED_TEST_ACCOUNTS === "false") return;
  const nowIso = new Date().toISOString();
  const defaults: Array<{
    phone: string;
    name: string;
    accountType: AccountType;
    salonCode: string | null;
    pin: string;
  }> = [
    {
      phone: "+221770000001",
      name: "Awa Diop (Test Cliente)",
      accountType: "user",
      salonCode: null,
      pin: process.env.TEST_USER_PIN?.trim() || "123456",
    },
    {
      phone: "+221770000002",
      name: "Maison NALIA (Test Salon)",
      accountType: "salon",
      salonCode: "NL-4821",
      pin: process.env.TEST_SALON_PIN?.trim() || "654321",
    },
  ];
  for (const item of defaults) {
    const openId = `phone:${item.phone}`;
    if (accountsByOpenId.has(openId)) continue;
    if (!isValidSecretPin(item.pin)) continue;
    const { salt, hash } = hashSecretPin(item.pin);
    accountsByOpenId.set(openId, {
      id: nextAccountId++,
      openId,
      name: item.name,
      email: null,
      phone: item.phone,
      pinSalt: salt,
      pinHash: hash,
      accountType: item.accountType,
      status: "active",
      salonCode: item.salonCode,
      role: "user",
      loginMethod: "phone",
      createdAt: nowIso,
      lastSignedIn: nowIso,
    });
  }
}

seedDevTestAccounts();

export async function signSessionToken(user: OtpSessionUser): Promise<string> {
  return new SignJWT({
    sub: user.openId,
    uid: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    method: user.loginMethod,
    verifiedAt: user.verifiedAt,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(SESSION_TTL)
    .sign(getSecretKey());
}

export async function verifyOtpCode(input: {
  channel: AuthChannel;
  identifier: string;
  code: string;
  name?: string;
  ip: string;
}): Promise<{ token: string; user: OtpSessionUser }> {
  const normalized = normalizeIdentifier(input.channel, input.identifier);
  if (!isValidIdentifier(input.channel, normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanCode = input.code.replace(/\D/g, "");
  if (cleanCode.length !== 6) {
    throw new Error("INVALID_CODE");
  }

  const ipLimit = await checkRateLimitPersistent(`otp-ver-ip:${input.ip}`, 30, 15 * 60 * 1000);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);

  const supabaseOrigin = getSupabaseHttpsOrigin();
  if (supabaseOrigin) {
    const body =
      input.channel === "email"
        ? { type: "email", email: normalized, token: cleanCode }
        : { type: "sms", phone: normalized, token: cleanCode };

    const response = await fetch(`${supabaseOrigin}/auth/v1/verify`, {
      method: "POST",
      headers: {
        apikey: ENV.supabaseAnonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) {
      throw new Error(response.status === 429 ? "RATE_LIMITED:60" : "OTP_MISMATCH");
    }

    const rawPayload = await response.text().catch(() => "");
    let payload: {
      user?: {
        id?: string;
        email?: string | null;
        phone?: string | null;
        user_metadata?: { name?: string; full_name?: string };
      };
    } = {};
    if (rawPayload.trim()) {
      try {
        payload = JSON.parse(rawPayload) as typeof payload;
      } catch {
        throw new Error("OTP_MISMATCH");
      }
    }

    const supabaseUser = payload.user;
    if (!supabaseUser?.id) {
      throw new Error("OTP_MISMATCH");
    }

    const openId = `supabase:${supabaseUser.id}`;
    const account = upsertAccount({
      openId,
      channel: "supabase",
      email: supabaseUser.email ? normalizeEmail(supabaseUser.email) : (input.channel === "email" ? normalized : null),
      phone: supabaseUser.phone ? normalizePhoneE164(supabaseUser.phone) : (input.channel === "phone" ? normalized : null),
      name: input.name || supabaseUser.user_metadata?.full_name || supabaseUser.user_metadata?.name,
    });

    const user: OtpSessionUser = {
      id: account.id,
      openId: account.openId,
      name: account.name,
      email: account.email,
      phone: account.phone,
      // Standard OTP accounts NEVER receive admin role without /#admin 2FA.
      role: "user",
      loginMethod: input.channel,
      verifiedAt: new Date().toISOString(),
    };

    const token = await signSessionToken(user);
    return { token, user };
  }

  const key = `${input.channel}:${normalized}`;
  const entry = otpStore.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    otpStore.delete(key);
    throw new Error("OTP_EXPIRED");
  }

  if (entry.attempts >= MAX_OTP_ATTEMPTS) {
    otpStore.delete(key);
    throw new Error("OTP_LOCKED");
  }

  entry.attempts += 1;
  const candidateHash = hashOtp(cleanCode, entry.salt);
  if (!safeEqualHex(candidateHash, entry.codeHash)) {
    if (entry.attempts >= MAX_OTP_ATTEMPTS) otpStore.delete(key);
    throw new Error("OTP_MISMATCH");
  }

  // One-time use: delete immediately on success
  otpStore.delete(key);

  const openId = `${input.channel}:${normalized}`;
  const account = upsertAccount({
    openId,
    channel: input.channel,
    email: input.channel === "email" ? normalized : null,
    phone: input.channel === "phone" ? normalized : null,
    name: input.name,
  });

  const user: OtpSessionUser = {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: account.email,
    phone: account.phone,
    // Standard OTP accounts NEVER hold admin privileges; admin requires /#admin auth.
    role: "user",
    loginMethod: account.loginMethod,
    verifiedAt: new Date().toISOString(),
  };

  const token = await signSessionToken(user);
  return { token, user };
}

export async function requestPhonePinOtp(input: {
  phone: string;
  purpose: "signup" | "reset";
  ip: string;
}) {
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const openId = `phone:${normalized}`;
  const existing = (await loadAccountFromDbByOpenId(openId)) ?? accountsByOpenId.get(openId);
  if (input.purpose === "signup" && existing?.pinHash) {
    throw new Error("ACCOUNT_EXISTS");
  }
  if (input.purpose === "reset" && !existing) {
    throw new Error("ACCOUNT_NOT_FOUND");
  }
  if (input.purpose === "reset" && existing && existing.status !== "active") {
    throw new Error("ACCOUNT_NOT_FOUND");
  }
  return requestOtpCode({
    channel: "phone",
    identifier: normalized,
    ip: input.ip,
  });
}

export async function verifyPhonePinOtp(input: {
  phone: string;
  code: string;
  purpose: "signup" | "reset";
  ip: string;
}): Promise<{ setupToken: string; phone: string }> {
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  // Verify the OTP once (throws on invalid/expired/locked code)
  await verifyOtpCode({
    channel: "phone",
    identifier: normalized,
    code: input.code,
    ip: input.ip,
  });
  const jti = crypto.randomBytes(16).toString("hex");
  const setupToken = await new SignJWT({
    sub: normalized,
    jti,
    purpose: input.purpose,
    kind: "nalia_pin_setup",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(PIN_SETUP_TTL)
    .sign(getSecretKey());

  return { setupToken, phone: normalized };
}

export async function completePhonePinSetup(input: {
  setupToken: string;
  pin: string;
  name?: string;
  ip: string;
}): Promise<{ token: string; user: OtpSessionUser }> {
  const ipLimit = await checkRateLimitPersistent(`pin-setup-ip:${input.ip}`, 20, 15 * 60 * 1000);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);

  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin)) {
    throw new Error("INVALID_PIN");
  }
  if (isWeakSixDigitPin(cleanPin)) {
    throw new Error("WEAK_PIN");
  }

  let phone = "";
  let purpose = "";
  let jti = "";
  let expMs = Date.now() + 10 * 60 * 1000;
  try {
    const { payload } = await jwtVerify(input.setupToken, getSecretKey(), {
      algorithms: ["HS256"],
    });
    if (payload.kind !== "nalia_pin_setup") throw new Error("INVALID_SETUP_TOKEN");
    phone = typeof payload.sub === "string" ? payload.sub : "";
    purpose = typeof payload.purpose === "string" ? payload.purpose : "";
    jti = typeof payload.jti === "string" ? payload.jti : "";
    if (typeof payload.exp === "number") expMs = payload.exp * 1000;
  } catch {
    throw new Error("INVALID_SETUP_TOKEN");
  }
  if (!isValidIdentifier("phone", phone) || (purpose !== "signup" && purpose !== "reset") || !jti) {
    throw new Error("INVALID_SETUP_TOKEN");
  }

  const now = Date.now();
  for (const [k, expiry] of consumedSetupJtis) {
    if (expiry <= now) consumedSetupJtis.delete(k);
  }
  if (consumedSetupJtis.has(jti)) {
    throw new Error("INVALID_SETUP_TOKEN");
  }

  const openId = `phone:${phone}`;
  const existing = (await loadAccountFromDbByOpenId(openId)) ?? accountsByOpenId.get(openId);
  if (purpose === "signup" && existing?.pinHash) {
    throw new Error("ACCOUNT_EXISTS");
  }
  if (purpose === "reset" && (!existing || existing.status !== "active")) {
    throw new Error("INVALID_SETUP_TOKEN");
  }

  consumedSetupJtis.set(jti, expMs);

  const account = upsertAccount({
    openId,
    channel: "phone",
    email: null,
    phone,
    name: input.name,
  });
  const { salt, hash } = hashSecretPin(cleanPin);
  account.pinSalt = salt;
  account.pinHash = hash;
  account.mustChangePin = false;
  pinFailures.delete(openId);
  await syncAccountToDb(account);

  const user: OtpSessionUser = {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: account.email,
    phone: account.phone,
    role: "user",
    accountType: account.accountType,
    loginMethod: "phone",
    verifiedAt: new Date().toISOString(),
  };
  const token = await signSessionToken(user);
  return { token, user };
}

export async function hasPhoneAccount(rawPhone: string): Promise<boolean> {
  const normalized = normalizePhoneE164(rawPhone);
  if (!isValidIdentifier("phone", normalized)) return false;
  const openId = `phone:${normalized}`;
  const dbAccount = await loadAccountFromDbByOpenId(openId);
  return Boolean(dbAccount || accountsByOpenId.has(openId));
}

export async function createClientPinFromTicket(input: {
  phone: string;
  name: string;
  pin: string;
  ip: string;
}): Promise<{ token: string; user: OtpSessionUser }> {
  const ipLimit = await checkRateLimitPersistent(`client-pin-setup-ip:${input.ip}`, 15, 15 * 60 * 1000);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);

  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidClientPin4(cleanPin)) {
    throw new Error("INVALID_PIN");
  }

  const openId = `phone:${normalized}`;
  const existing = (await loadAccountFromDbByOpenId(openId)) ?? accountsByOpenId.get(openId);
  if (existing) {
    throw new Error("ACCOUNT_EXISTS");
  }

  const cleanName = input.name.trim().slice(0, 120) || "Cliente NALIA";
  const nowIso = new Date().toISOString();
  const { salt, hash } = hashSecretPin(cleanPin);

  const account: AccountRecord = {
    id: nextAccountId++,
    openId,
    name: cleanName,
    email: null,
    phone: normalized,
    pinSalt: salt,
    pinHash: hash,
    accountType: "user",
    status: "active",
    pinKind: "pin4",
    salonCode: null,
    role: "user",
    loginMethod: "phone",
    createdAt: nowIso,
    lastSignedIn: nowIso,
  };
  accountsByOpenId.set(openId, account);
  await syncAccountToDb(account);

  const user: OtpSessionUser = {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: null,
    phone: account.phone,
    role: "user",
    accountType: "user",
    mustChangePin: false,
    loginMethod: "phone",
    verifiedAt: nowIso,
  };
  const token = await signSessionToken(user);
  return { token, user };
}

export async function loginWithPhonePin(input: {
  phone: string;
  pin: string;
  ip: string;
}): Promise<{ token: string; user: OtpSessionUser }> {
  const normalized = normalizePhoneE164(input.phone);
  if (!isValidIdentifier("phone", normalized)) {
    throw new Error("INVALID_IDENTIFIER");
  }
  const cleanPin = input.pin.replace(/\D/g, "");
  if (!isValidSecretPin(cleanPin) && !isValidClientPin4(cleanPin)) {
    throw new Error("INVALID_PIN");
  }

  const ipLimit = await checkRateLimitPersistent(`pin-login-ip:${input.ip}`, 30, 15 * 60 * 1000);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);

  const openId = `phone:${normalized}`;
  const failure = pinFailures.get(openId);
  if (failure && failure.lockedUntil > Date.now()) {
    const secs = Math.max(1, Math.ceil((failure.lockedUntil - Date.now()) / 1000));
    throw new Error(`RATE_LIMITED:${secs}`);
  }

  const account = (await loadAccountFromDbByOpenId(openId)) ?? accountsByOpenId.get(openId);
  const expectedLength = account?.pinKind === "pin4" && account.accountType === "user" ? 4 : 6;
  const validFormatForAccount = Boolean(account && cleanPin.length === expectedLength);
  if (!account || !validFormatForAccount || !account.pinHash || !verifySecretPin(cleanPin, account.pinSalt, account.pinHash)) {
    const nextCount = (failure && failure.lockedUntil <= Date.now() ? 0 : failure?.count ?? 0) + 1;
    if (nextCount >= PIN_LOCK_MAX_ATTEMPTS) {
      pinFailures.set(openId, { count: 0, lockedUntil: Date.now() + PIN_LOCK_MS });
      throw new Error("PIN_LOCKED");
    }
    pinFailures.set(openId, { count: nextCount, lockedUntil: 0 });
    throw new Error("INVALID_CREDENTIALS");
  }

  if (account.status === "pending_approval") {
    throw new Error("ACCOUNT_PENDING");
  }
  if (account.status === "rejected") {
    throw new Error("INVALID_CREDENTIALS");
  }

  pinFailures.delete(openId);
  account.lastSignedIn = new Date().toISOString();

  const user: OtpSessionUser = {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: account.email,
    phone: account.phone,
    role: "user",
    accountType: account.accountType,
    mustChangePin: Boolean(account.mustChangePin),
    loginMethod: "phone",
    verifiedAt: new Date().toISOString(),
  };
  const token = await signSessionToken(user);
  return { token, user };
}

export async function verifyBearerToken(rawHeader: string | undefined): Promise<OtpSessionUser | null> {
  if (!rawHeader || !rawHeader.startsWith("Bearer ")) return null;
  const token = rawHeader.slice(7).trim();
  if (!token || token.length > 4096) return null;

  // 1) Try verifying NALIA-issued HS256 JWT
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
    });
    const openId = typeof payload.sub === "string" ? payload.sub : "";
    if (!openId) return null;
    const email = typeof payload.email === "string" ? payload.email : null;
    const phone = typeof payload.phone === "string" ? payload.phone : null;
    const stored = (await loadAccountFromDbByOpenId(openId)) ?? accountsByOpenId.get(openId);
    // Block access immediately when an account is pending payment validation or rejected
    if (stored && stored.status !== "active") {
      return null;
    }
    const role: "user" | "admin" = "user";

    return {
      id: stored?.id ?? (typeof payload.uid === "number" ? payload.uid : 1),
      openId,
      name: typeof payload.name === "string" ? payload.name : stored?.name ?? "Utilisateur",
      email,
      phone,
      role,
      accountType: stored?.accountType ?? (payload.accountType === "salon" ? "salon" : "user"),
      mustChangePin: Boolean(stored?.mustChangePin),
      loginMethod: (payload.method === "email" || payload.method === "phone" ? payload.method : "supabase"),
      verifiedAt: typeof payload.verifiedAt === "string" ? payload.verifiedAt : new Date().toISOString(),
    };
  } catch {
    // 2) If Supabase is configured with HTTPS, validate the access token directly against Supabase Auth API
    if (!ENV.isSupabaseConfigured) return null;
    try {
      const parsedSupabase = new URL(ENV.supabaseUrl);
      if (parsedSupabase.protocol !== "https:") return null;
      const response = await fetch(`${parsedSupabase.origin}/auth/v1/user`, {
        headers: {
          apikey: ENV.supabaseAnonKey,
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return null;
      const rawUserText = await response.text().catch(() => "");
      if (!rawUserText.trim()) return null;
      let supabaseUser: {
        id?: string;
        email?: string | null;
        phone?: string | null;
        user_metadata?: { name?: string; full_name?: string };
      };
      try {
        supabaseUser = JSON.parse(rawUserText) as typeof supabaseUser;
      } catch {
        return null;
      }
      if (!supabaseUser.id) return null;
      const openId = `supabase:${supabaseUser.id}`;
      const account = upsertAccount({
        openId,
        channel: "supabase",
        email: supabaseUser.email ? normalizeEmail(supabaseUser.email) : null,
        phone: supabaseUser.phone ? normalizePhoneE164(supabaseUser.phone) : null,
        name: supabaseUser.user_metadata?.full_name || supabaseUser.user_metadata?.name,
      });
      return {
        id: account.id,
        openId: account.openId,
        name: account.name,
        email: account.email,
        phone: account.phone,
        // Never grant admin privileges from a non-MFA Supabase session token.
        role: "user",
        loginMethod: "supabase",
        verifiedAt: new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }
}
