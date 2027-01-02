import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { resolveAdminOwnerId, verifyAdminMfaToken } from "../adminAuth";
import { verifyBearerToken } from "../otpAuth";

export type AuthenticatedUser = User;

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: AuthenticatedUser | null;
  isAdminMfa: boolean;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  const authHeader = opts.req.headers.authorization;
  const now = new Date();

  // Admin endpoints strictly require a dedicated verified admin JWT (password + optional email OTP).
  const adminUser = await verifyAdminMfaToken(authHeader);
  if (adminUser) {
    const resolvedOwner = adminUser.email
      ? await resolveAdminOwnerId(adminUser.email).catch(() => ({
          id: adminUser.id,
          openId: adminUser.openId,
        }))
      : { id: adminUser.id, openId: adminUser.openId };
    return {
      req: opts.req,
      res: opts.res,
      isAdminMfa: true,
      user: {
        id: resolvedOwner.id,
        openId: resolvedOwner.openId,
        name: adminUser.name,
        email: adminUser.email,
        phone: adminUser.phone,
        pinSalt: null,
        pinHash: null,
        accountType: "salon",
        accountStatus: "active",
        loginMethod: adminUser.loginMethod,
        teamRole: null,
        role: "admin",
        createdAt: now,
        updatedAt: now,
        lastSignedIn: now,
      },
    };
  }

  // Standard user OTP sessions NEVER grant admin role directly.
  const verified = await verifyBearerToken(authHeader);
  const user: AuthenticatedUser | null = verified
    ? {
        id: verified.id,
        openId: verified.openId,
        name: verified.name,
        email: verified.email,
        phone: verified.phone,
        pinSalt: null,
        pinHash: null,
        accountType: verified.accountType ?? "user",
        accountStatus: "active",
        loginMethod: verified.loginMethod,
        teamRole: verified.mustChangePin ? "pin_reset_required" : null,
        role: "user",
        createdAt: now,
        updatedAt: now,
        lastSignedIn: now,
      }
    : null;

  return {
    req: opts.req,
    res: opts.res,
    isAdminMfa: false,
    user,
  };
}
