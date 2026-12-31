import crypto from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { ENV } from "./_core/env";
import { checkRateLimit } from "./_core/rateLimit";

export type AuthChannel = "email" | "phone";

export type OtpSessionUser = {
  id: number;
  openId: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: "user" | "admin";
  loginMethod: AuthChannel | "supabase";
  verifiedAt: string;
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
  role: "user" | "admin";
  loginMethod: AuthChannel | "supabase";
  createdAt: string;
  lastSignedIn: string;
};

const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const SESSION_TTL = "7d";

const otpStore = new Map<string, OtpEntry>();
const accountsByOpenId = new Map<string, AccountRecord>();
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

  const ipLimit = checkRateLimit(`otp-req-ip:${input.ip}`, 20, 15 * 60 * 1000);
  if (!ipLimit.allowed) throw new Error(`RATE_LIMITED:${ipLimit.retryAfterSeconds}`);

  const idLimit = checkRateLimit(`otp-req-id:${normalized}`, 5, 15 * 60 * 1000);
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
    // Standard OTP accounts NEVER hold admin privileges; admin requires /#admin 2FA.
    role: "user",
    loginMethod: params.channel,
    createdAt: nowIso,
    lastSignedIn: nowIso,
  };
  accountsByOpenId.set(params.openId, account);
  return account;
}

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

  const ipLimit = checkRateLimit(`otp-ver-ip:${input.ip}`, 30, 15 * 60 * 1000);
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

    const payload = (await response.json()) as {
      user?: {
        id?: string;
        email?: string | null;
        phone?: string | null;
        user_metadata?: { name?: string; full_name?: string };
      };
    };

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
    role: account.role,
    loginMethod: account.loginMethod,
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
    const stored = accountsByOpenId.get(openId);
    const role: "user" | "admin" = "user";

    return {
      id: typeof payload.uid === "number" ? payload.uid : stored?.id ?? 1,
      openId,
      name: typeof payload.name === "string" ? payload.name : stored?.name ?? "Utilisateur",
      email,
      phone,
      role,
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
      const supabaseUser = (await response.json()) as {
        id?: string;
        email?: string | null;
        phone?: string | null;
        user_metadata?: { name?: string; full_name?: string };
      };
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
