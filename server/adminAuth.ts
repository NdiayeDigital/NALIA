import crypto from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";
import { adminAuthChallenges } from "../drizzle/schema";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import { checkRateLimit } from "./_core/rateLimit";
import { normalizeEmail, type OtpSessionUser } from "./otpAuth";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const ADMIN_SESSION_TTL = "30m";
const MAX_OTP_ATTEMPTS = 5;

type PasswordHash = { salt: string; derived: string };

type AdminChallenge = {
  challengeId: string;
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

async function signAdminSessionToken(email: string, mfaVerified: boolean): Promise<{ token: string; user: OtpSessionUser }> {
  const user: OtpSessionUser = {
    id: 0,
    openId: `admin:${email}`,
    name: "Administrateur NALIA",
    email,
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
    mfa: mfaVerified,
    adminSession: true,
    method: "email",
    verifiedAt: user.verifiedAt,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(ADMIN_SESSION_TTL)
    .sign(getSecretKey());

  return { token, user };
}

async function sendAdminOtpEmail(toEmail: string, code: string): Promise<boolean> {
  if (!ENV.resendApiKey) return false;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ENV.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: ENV.emailFrom,
        to: [toEmail],
        subject: "Votre code de connexion administrateur NALIA",
        text: `Bonjour,\n\nVotre code de vérification à usage unique pour la console administrateur NALIA est : ${code}\n\nCe code expire dans 5 minutes.\nSi vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.`,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      console.warn(`[NALIA Admin OTP] Envoi Resend échoué (${response.status}):`, errText.slice(0, 180));
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[NALIA Admin OTP] Erreur réseau Resend:", error instanceof Error ? error.message : "UNKNOWN");
    return false;
  }
}

async function saveChallenge(entry: AdminChallenge) {
  adminChallenges.set(entry.challengeId, entry);
  const db = await getDb();
  if (!db) return;
  try {
    const now = new Date();
    await db.delete(adminAuthChallenges).where(lt(adminAuthChallenges.expiresAt, now));
    await db.insert(adminAuthChallenges).values({
      challengeId: entry.challengeId,
      email: entry.email,
      otpSalt: entry.otpSalt,
      otpHash: entry.otpHash,
      attempts: entry.attempts,
      expiresAt: new Date(entry.expiresAt),
      createdAt: now,
    });
  } catch (error) {
    console.warn(
      "[NALIA Admin OTP] Persistance challenge ignorée (exécutez migration 0004):",
      error instanceof Error ? error.message : "UNKNOWN",
    );
  }
}

async function loadChallenge(challengeId: string): Promise<AdminChallenge | null> {
  const db = await getDb();
  if (db) {
    try {
      const rows = await db
        .select()
        .from(adminAuthChallenges)
        .where(eq(adminAuthChallenges.challengeId, challengeId))
        .limit(1);
      if (rows[0]) {
        return {
          challengeId: rows[0].challengeId,
          email: rows[0].email,
          otpSalt: rows[0].otpSalt,
          otpHash: rows[0].otpHash,
          attempts: rows[0].attempts,
          expiresAt: rows[0].expiresAt.getTime(),
        };
      }
    } catch {
      // Fall back to in-memory map
    }
  }
  return adminChallenges.get(challengeId) ?? null;
}

async function updateChallengeAttempts(challengeId: string, attempts: number) {
  const local = adminChallenges.get(challengeId);
  if (local) local.attempts = attempts;
  const db = await getDb();
  if (!db) return;
  try {
    await db
      .update(adminAuthChallenges)
      .set({ attempts })
      .where(eq(adminAuthChallenges.challengeId, challengeId));
  } catch {
    // ignore fallback error
  }
}

async function deleteChallenge(challengeId: string) {
  adminChallenges.delete(challengeId);
  const db = await getDb();
  if (!db) return;
  try {
    await db
      .delete(adminAuthChallenges)
      .where(eq(adminAuthChallenges.challengeId, challengeId));
  } catch {
    // ignore fallback error
  }
}

export function getAdminAuthStatus() {
  const envPasswordConfigured = Boolean(ENV.adminPassword.trim());
  const setupRequired = !envPasswordConfigured && !claimedPasswordHash;
  return {
    envPasswordConfigured,
    ownerEmailConfigured: Boolean(ENV.ownerEmail),
    supabaseConfigured: ENV.isSupabaseConfigured,
    emailOtpConfigured: ENV.isEmailOtpConfigured,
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

export type AdminPasswordVerifyResult =
  | {
      otpRequired: false;
      token: string;
      user: OtpSessionUser;
    }
  | {
      otpRequired: true;
      challengeId: string;
      maskedEmail: string;
      expiresInSeconds: number;
      supabaseMode: boolean;
      emailSent: boolean;
      previewCode?: string;
    };

export async function verifyAdminPasswordAndSendOtp(input: {
  email: string;
  password: string;
  ip: string;
}): Promise<AdminPasswordVerifyResult> {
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

  // When no email provider (RESEND_API_KEY) is configured yet, sign in directly
  // using the strong server-side OWNER_EMAIL + ADMIN_PASSWORD check instead of
  // locking the administrator out behind an undelivered OTP.
  if (!ENV.isEmailOtpConfigured) {
    const { token, user } = await signAdminSessionToken(cleanEmail, false);
    return { otpRequired: false, token, user };
  }

  const now = Date.now();
  for (const [id, entry] of adminChallenges) {
    if (entry.expiresAt <= now) adminChallenges.delete(id);
  }

  const challengeId = crypto.randomBytes(24).toString("base64url");
  const otpSalt = crypto.randomBytes(16).toString("hex");
  const code = String(crypto.randomInt(100000, 1_000_000));

  await saveChallenge({
    challengeId,
    email: cleanEmail,
    otpSalt,
    otpHash: hashOtp(code, otpSalt),
    expiresAt: now + CHALLENGE_TTL_MS,
    attempts: 0,
  });

  const emailSent = await sendAdminOtpEmail(cleanEmail, code);
  if (!emailSent && ENV.isProduction) {
    await deleteChallenge(challengeId);
    throw new Error("EMAIL_DELIVERY_FAILED");
  }

  const maskedEmail = cleanEmail.replace(/(^.).+(@.*$)/, "$1***$2");
  const canReturnPreview = !ENV.isProduction && !emailSent;
  if (canReturnPreview) {
    console.info(`[NALIA ADMIN OTP dev] ${maskedEmail} -> ${code}`);
  }

  return {
    otpRequired: true,
    challengeId,
    maskedEmail,
    expiresInSeconds: Math.round(CHALLENGE_TTL_MS / 1000),
    supabaseMode: ENV.isSupabaseConfigured,
    emailSent,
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

  const challenge = await loadChallenge(input.challengeId);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    await deleteChallenge(input.challengeId);
    throw new Error("OTP_EXPIRED");
  }

  if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
    await deleteChallenge(input.challengeId);
    throw new Error("OTP_LOCKED");
  }

  const cleanCode = input.code.replace(/\D/g, "");
  if (cleanCode.length !== 6) throw new Error("INVALID_CODE");

  const nextAttempts = challenge.attempts + 1;
  await updateChallengeAttempts(input.challengeId, nextAttempts);

  const candidateHash = hashOtp(cleanCode, challenge.otpSalt);
  if (!safeEqualHex(candidateHash, challenge.otpHash)) {
    if (nextAttempts >= MAX_OTP_ATTEMPTS) await deleteChallenge(input.challengeId);
    throw new Error("OTP_MISMATCH");
  }

  // One-time use: destroy challenge immediately
  await deleteChallenge(input.challengeId);

  return signAdminSessionToken(challenge.email, true);
}

export async function verifyAdminMfaToken(rawHeader: string | undefined): Promise<OtpSessionUser | null> {
  if (!rawHeader || !rawHeader.startsWith("Bearer ")) return null;
  const token = rawHeader.slice(7).trim();
  if (!token || token.length > 4096) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
    });
    const isAdminSession = payload.mfa === true || payload.adminSession === true;
    if (payload.role !== "admin" || !isAdminSession) return null;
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
