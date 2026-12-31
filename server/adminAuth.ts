import crypto from "node:crypto";
import { jwtVerify, SignJWT } from "jose";
import { ENV } from "./_core/env";
import { checkRateLimit } from "./_core/rateLimit";
import { normalizeEmail, type OtpSessionUser } from "./otpAuth";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const ADMIN_SESSION_TTL = "30m";
const MAX_OTP_ATTEMPTS = 5;

type PasswordHash = { salt: string; derived: string };

type AdminChallenge = {
  email: string;
  otpSalt: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
};

let claimedPasswordHash: PasswordHash | null = null;
let claimedOwnerEmail: string | null = null;
const adminChallenges = new Map<string, AdminChallenge>();

function getSecretKey() {
  return new TextEncoder().encode(ENV.authSecret);
}

function hashPasswordScrypt(password: string, salt?: string): PasswordHash {
  const actualSalt = salt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, actualSalt, 64).toString("hex");
  return { salt: actualSalt, derived };
}

function verifyPasswordHash(candidate: string, stored: PasswordHash): boolean {
  const computed = crypto.scryptSync(candidate, stored.salt, 64);
  const expected = Buffer.from(stored.derived, "hex");
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function verifyPlainPasswordTimingSafe(candidate: string, expected: string): boolean {
  const hashA = crypto.createHash("sha256").update(candidate).digest();
  const hashB = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashOtp(code: string, salt: string) {
  return crypto.createHmac("sha256", salt).update(code).digest("hex");
}

function safeEqualHex(a: string, b: string) {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAdminAuthStatus() {
  const envPasswordConfigured = Boolean(ENV.adminPassword.trim());
  const setupRequired = !envPasswordConfigured && !claimedPasswordHash;
  return {
    envPasswordConfigured,
    ownerEmailConfigured: Boolean(ENV.ownerEmail),
    supabaseConfigured: ENV.isSupabaseConfigured,
    setupRequired,
  };
}

/**
 * One-time bootstrap ONLY when ADMIN_PASSWORD env var is not configured yet
 * and no password hash has been claimed on the server.
 */
export function setupInitialAdminPassword(input: {
  email: string;
  password: string;
  ip: string;
}) {
  const rate = checkRateLimit(`admin-setup:${input.ip}`, 5, 15 * 60 * 1000);
  if (!rate.allowed) throw new Error(`RATE_LIMITED:${rate.retryAfterSeconds}`);

  if (ENV.adminPassword.trim()) {
    throw new Error("ADMIN_LOCKED_BY_ENV");
  }
  if (claimedPasswordHash) {
    throw new Error("ADMIN_ALREADY_CONFIGURED");
  }
  const cleanEmail = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error("INVALID_EMAIL");
  }
  if (ENV.ownerEmail && cleanEmail !== ENV.ownerEmail) {
    throw new Error("INVALID_CREDENTIALS");
  }
  if (input.password.length < 10) {
    throw new Error("PASSWORD_TOO_SHORT");
  }

  claimedPasswordHash = hashPasswordScrypt(input.password);
  claimedOwnerEmail = ENV.ownerEmail || cleanEmail;
  return { ok: true } as const;
}

export function verifyAdminPasswordAndSendOtp(input: {
  email: string;
  password: string;
  ip: string;
}): {
  challengeId: string;
  maskedEmail: string;
  expiresInSeconds: number;
  supabaseMode: boolean;
  previewCode?: string;
} {
  const ipRate = checkRateLimit(`admin-pwd-ip:${input.ip}`, 8, 15 * 60 * 1000);
  if (!ipRate.allowed) throw new Error(`RATE_LIMITED:${ipRate.retryAfterSeconds}`);

  const cleanEmail = normalizeEmail(input.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
    throw new Error("INVALID_CREDENTIALS");
  }

  const emailRate = checkRateLimit(`admin-pwd-email:${cleanEmail}`, 6, 15 * 60 * 1000);
  if (!emailRate.allowed) throw new Error(`RATE_LIMITED:${emailRate.retryAfterSeconds}`);

  const envPassword = ENV.adminPassword.trim();
  const allowedEmail = ENV.ownerEmail || claimedOwnerEmail || "";

  if (!envPassword && !claimedPasswordHash) {
    throw new Error("SETUP_REQUIRED");
  }

  // Always check email when configured
  const emailValid = !allowedEmail || verifyPlainPasswordTimingSafe(cleanEmail, allowedEmail);
  const passwordValid = envPassword
    ? verifyPlainPasswordTimingSafe(input.password, envPassword)
    : claimedPasswordHash
      ? verifyPasswordHash(input.password, claimedPasswordHash)
      : false;

  if (!emailValid || !passwordValid) {
    throw new Error("INVALID_CREDENTIALS");
  }

  // Prune expired challenges
  const now = Date.now();
  for (const [id, entry] of adminChallenges) {
    if (entry.expiresAt <= now) adminChallenges.delete(id);
  }

  const challengeId = crypto.randomBytes(24).toString("base64url");
  const otpSalt = crypto.randomBytes(16).toString("hex");
  const code = String(crypto.randomInt(100000, 1_000_000));

  adminChallenges.set(challengeId, {
    email: cleanEmail,
    otpSalt,
    otpHash: hashOtp(code, otpSalt),
    expiresAt: now + CHALLENGE_TTL_MS,
    attempts: 0,
  });

  const maskedEmail = cleanEmail.replace(/(^.).+(@.*$)/, "$1***$2");
  const canReturnPreview = !ENV.isProduction && !ENV.isSupabaseConfigured;
  if (canReturnPreview) {
    console.info(`[NALIA ADMIN OTP dev] ${maskedEmail} -> ${code}`);
  }

  return {
    challengeId,
    maskedEmail,
    expiresInSeconds: Math.round(CHALLENGE_TTL_MS / 1000),
    supabaseMode: ENV.isSupabaseConfigured,
    ...(canReturnPreview ? { previewCode: code } : {}),
  };
}

export async function verifyAdminMfaOtp(input: {
  challengeId: string;
  code: string;
  ip: string;
}): Promise<{ token: string; user: OtpSessionUser }> {
  const rate = checkRateLimit(`admin-otp-ip:${input.ip}`, 15, 15 * 60 * 1000);
  if (!rate.allowed) throw new Error(`RATE_LIMITED:${rate.retryAfterSeconds}`);

  const challenge = adminChallenges.get(input.challengeId);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    adminChallenges.delete(input.challengeId);
    throw new Error("OTP_EXPIRED");
  }

  if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
    adminChallenges.delete(input.challengeId);
    throw new Error("OTP_LOCKED");
  }

  const cleanCode = input.code.replace(/\D/g, "");
  if (cleanCode.length !== 6) throw new Error("INVALID_CODE");

  challenge.attempts += 1;
  const candidateHash = hashOtp(cleanCode, challenge.otpSalt);
  if (!safeEqualHex(candidateHash, challenge.otpHash)) {
    if (challenge.attempts >= MAX_OTP_ATTEMPTS) adminChallenges.delete(input.challengeId);
    throw new Error("OTP_MISMATCH");
  }

  // One-time use: destroy challenge immediately
  adminChallenges.delete(input.challengeId);

  const user: OtpSessionUser = {
    id: 0,
    openId: `admin:${challenge.email}`,
    name: "Administrateur NALIA",
    email: challenge.email,
    phone: null,
    role: "admin",
    loginMethod: "email",
    verifiedAt: new Date().toISOString(),
  };

  const token = await new SignJWT({
    sub: user.openId,
    uid: 0,
    name: user.name,
    email: user.email,
    phone: null,
    role: "admin",
    mfa: true,
    method: "email",
    verifiedAt: user.verifiedAt,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(ADMIN_SESSION_TTL)
    .sign(getSecretKey());

  return { token, user };
}

export async function verifyAdminMfaToken(rawHeader: string | undefined): Promise<OtpSessionUser | null> {
  if (!rawHeader || !rawHeader.startsWith("Bearer ")) return null;
  const token = rawHeader.slice(7).trim();
  if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
    });
    if (payload.role !== "admin" || payload.mfa !== true) return null;
    const openId = typeof payload.sub === "string" ? payload.sub : "";
    const email = typeof payload.email === "string" ? payload.email : null;
    if (!openId || !email) return null;
    return {
      id: 0,
      openId,
      name: "Administrateur NALIA",
      email,
      phone: null,
      role: "admin",
      loginMethod: "email",
      verifiedAt: typeof payload.verifiedAt === "string" ? payload.verifiedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}
