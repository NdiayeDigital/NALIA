import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getAuthToken, setAuthToken } from "@/lib/authToken";
import { trpcClient } from "@/lib/trpcClient";

export type AuthChannel = "email" | "phone";

export type AuthUser = {
  id: number;
  openId: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: "user" | "admin";
  accountType?: "user" | "salon";
  mustChangePin?: boolean;
  loginMethod: AuthChannel | "supabase";
};

type AuthConfig = {
  supabaseConfigured: boolean;
};

type RequestOtpResult = {
  ok: true;
  channel: AuthChannel;
  maskedIdentifier: string;
  expiresInSeconds: number;
  supabaseMode: boolean;
  previewCode?: string;
};

type AuthContextValue = {
  user: AuthUser | null;
  token: string | null;
  authConfig: AuthConfig;
  isAuthenticated: boolean;
  requestOtp: (channel: AuthChannel, identifier: string) => Promise<RequestOtpResult>;
  verifyOtp: (channel: AuthChannel, identifier: string, code: string, name?: string) => Promise<AuthUser>;
  requestSignupOtp: (phone: string, purpose?: "signup" | "reset") => Promise<RequestOtpResult>;
  verifyPhoneOtp: (phone: string, code: string, purpose?: "signup" | "reset") => Promise<{ setupToken: string; phone: string }>;
  setSecretPin: (setupToken: string, pin: string, name?: string) => Promise<AuthUser>;
  setupClientPinFromTicket: (reference: string, token: string, pin: string) => Promise<AuthUser>;
  loginWithPin: (phone: string, pin: string) => Promise<AuthUser>;
  registerPending: (input: {
    phone: string;
    pin: string;
    name: string;
    accountType: "user" | "salon";
    salonName?: string;
    city?: string;
    plan?: "free" | "monthly" | "annual";
  }) => Promise<{ ok: true; status: "active" | "pending_approval" }>;
  changeOwnPin: (newPin: string, currentPin?: string) => Promise<{ ok: true; mustChangePin: false }>;
  setAdminSession: (token: string, adminUser: AuthUser) => void;
  claimAdmin: () => Promise<AuthUser>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/+$/, "") || "";
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || "";
const HAS_CLIENT_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

function maskIdentifier(channel: AuthChannel, raw: string) {
  const value = raw.trim();
  if (channel === "email") return value.replace(/(^.).+(@.*$)/, "$1***$2");
  return value.replace(/^(\+?\d{3})\d+(\d{2})$/, "$1 •••• $2");
}

function normalizePhone(raw: string) {
  const cleaned = raw.trim().replace(/[^\d+]/g, "").replace(/^00/, "+");
  if (cleaned.startsWith("+")) return cleaned;
  if (/^\d{9}$/.test(cleaned)) return `+221${cleaned}`;
  return `+${cleaned}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setTokenState] = useState<string | null>(() => getAuthToken());
  const [authConfig, setAuthConfig] = useState<AuthConfig>({
    supabaseConfigured: HAS_CLIENT_SUPABASE,
  });

  useEffect(() => {
    trpcClient.auth.config
      .query()
      .then(cfg =>
        setAuthConfig({
          supabaseConfigured: cfg.supabaseConfigured || HAS_CLIENT_SUPABASE,
        }),
      )
      .catch(() => {
        // Fallback silently when running static build without API
      });
  }, []);

  const persistMemorySession = useCallback((nextToken: string | null, nextUser: AuthUser | null) => {
    setAuthToken(nextToken);
    setTokenState(nextToken);
    setUser(nextUser);
  }, []);

  const requestOtp = useCallback(async (channel: AuthChannel, identifier: string): Promise<RequestOtpResult> => {
    const cleanId = channel === "email" ? identifier.trim().toLowerCase() : normalizePhone(identifier);

    // If Supabase client keys are configured on Vercel, send OTP directly via Supabase Auth (Email/SMS)
    if (HAS_CLIENT_SUPABASE) {
      const payload =
        channel === "email"
          ? { email: cleanId, create_user: true }
          : { phone: cleanId, create_user: true };
      const res = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { msg?: string; error_description?: string };
        throw new Error(err.error_description || err.msg || "Impossible d’envoyer le code OTP via Supabase.");
      }
      return {
        ok: true,
        channel,
        maskedIdentifier: maskIdentifier(channel, cleanId),
        expiresInSeconds: 600,
        supabaseMode: true,
      };
    }

    // Fallback to NALIA server-side OTP endpoint (hashed + rate-limited)
    return trpcClient.auth.requestOtp.mutate({ channel, identifier: cleanId });
  }, []);

  const verifyOtp = useCallback(async (
    channel: AuthChannel,
    identifier: string,
    code: string,
    name?: string,
  ): Promise<AuthUser> => {
    const cleanId = channel === "email" ? identifier.trim().toLowerCase() : normalizePhone(identifier);
    const cleanCode = code.replace(/\D/g, "");

    if (HAS_CLIENT_SUPABASE) {
      const payload =
        channel === "email"
          ? { email: cleanId, token: cleanCode, type: "email" }
          : { phone: cleanId, token: cleanCode, type: "sms" };
      const res = await fetch(`${SUPABASE_URL}/auth/v1/verify`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { msg?: string; error_description?: string };
        throw new Error(err.error_description || err.msg || "Code OTP invalide ou expiré.");
      }
      const rawData = await res.text().catch(() => "");
      if (!rawData.trim()) {
        throw new Error("Réponse vide de Supabase Auth. Veuillez réessayer.");
      }
      let data: {
        access_token: string;
        user: { id: string; email?: string | null; phone?: string | null; user_metadata?: { name?: string } };
      };
      try {
        data = JSON.parse(rawData) as typeof data;
      } catch {
        throw new Error("Réponse invalide de Supabase Auth. Veuillez réessayer.");
      }
      setAuthToken(data.access_token);
      // Verify server-side role/claims via tRPC
      const serverUser = await trpcClient.auth.me.query().catch(() => null);
      const authedUser: AuthUser = {
        id: serverUser?.id ?? 1,
        openId: serverUser?.openId ?? `supabase:${data.user.id}`,
        name: name?.trim() || serverUser?.name || data.user.user_metadata?.name || data.user.email?.split("@")[0] || cleanId,
        email: data.user.email ?? null,
        phone: data.user.phone ?? (channel === "phone" ? cleanId : null),
        role: serverUser?.role === "admin" ? "admin" : "user",
        loginMethod: "supabase",
      };
      persistMemorySession(data.access_token, authedUser);
      return authedUser;
    }

    const result = await trpcClient.auth.verifyOtp.mutate({
      channel,
      identifier: cleanId,
      code: cleanCode,
      name: name?.trim() || undefined,
    });
    persistMemorySession(result.token, result.user);
    return result.user;
  }, [persistMemorySession]);

  const requestSignupOtp = useCallback(async (
    phone: string,
    purpose: "signup" | "reset" = "signup",
  ): Promise<RequestOtpResult> => {
    const cleanPhone = normalizePhone(phone);
    return trpcClient.auth.requestSignupOtp.mutate({ phone: cleanPhone, purpose });
  }, []);

  const verifyPhoneOtp = useCallback(async (
    phone: string,
    code: string,
    purpose: "signup" | "reset" = "signup",
  ): Promise<{ setupToken: string; phone: string }> => {
    const cleanPhone = normalizePhone(phone);
    const cleanCode = code.replace(/\D/g, "");
    return trpcClient.auth.verifyPhoneOtp.mutate({ phone: cleanPhone, code: cleanCode, purpose });
  }, []);

  const setSecretPin = useCallback(async (
    setupToken: string,
    pin: string,
    name?: string,
  ): Promise<AuthUser> => {
    const cleanPin = pin.replace(/\D/g, "");
    const result = await trpcClient.auth.setSecretPin.mutate({
      setupToken,
      pin: cleanPin,
      name: name?.trim() || undefined,
    });
    persistMemorySession(result.token, result.user);
    return result.user;
  }, [persistMemorySession]);

  const setupClientPinFromTicket = useCallback(async (
    reference: string,
    ticketToken: string,
    pin: string,
  ): Promise<AuthUser> => {
    const cleanPin = pin.replace(/\D/g, "");
    const result = await trpcClient.auth.setupClientPinFromTicket.mutate({
      reference: reference.trim().toUpperCase(),
      token: ticketToken,
      pin: cleanPin,
    });
    persistMemorySession(result.token, result.user);
    return result.user;
  }, [persistMemorySession]);

  const loginWithPin = useCallback(async (
    phone: string,
    pin: string,
  ): Promise<AuthUser> => {
    const cleanPhone = normalizePhone(phone);
    const cleanPin = pin.replace(/\D/g, "");
    const result = await trpcClient.auth.loginWithPin.mutate({
      phone: cleanPhone,
      pin: cleanPin,
    });
    persistMemorySession(result.token, result.user);
    return result.user;
  }, [persistMemorySession]);

  const registerPending = useCallback(async (input: {
    phone: string;
    pin: string;
    name: string;
    accountType: "user" | "salon";
    salonName?: string;
    city?: string;
    plan?: "free" | "monthly" | "annual";
  }): Promise<{ ok: true; status: "active" | "pending_approval" }> => {
    const cleanPhone = normalizePhone(input.phone);
    const cleanPin = input.pin.replace(/\D/g, "");
    return trpcClient.auth.registerPending.mutate({
      ...input,
      phone: cleanPhone,
      pin: cleanPin,
    });
  }, []);

  const changeOwnPin = useCallback(async (
    newPin: string,
    currentPin?: string,
  ): Promise<{ ok: true; mustChangePin: false }> => {
    const cleanNew = newPin.replace(/\D/g, "");
    const cleanCurrent = currentPin ? currentPin.replace(/\D/g, "") : undefined;
    const res = await trpcClient.auth.changeOwnPin.mutate({
      newPin: cleanNew,
      currentPin: cleanCurrent || undefined,
    });
    setUser(prev => (prev ? { ...prev, mustChangePin: false } : prev));
    return res;
  }, []);

  const setAdminSession = useCallback((adminToken: string, adminUser: AuthUser) => {
    persistMemorySession(adminToken, adminUser);
  }, [persistMemorySession]);

  const claimAdmin = useCallback(async (): Promise<AuthUser> => {
    await trpcClient.auth.claimAdmin.mutate();
    throw new Error("L’accès administrateur exige la double authentification via /#admin.");
  }, []);

  const logout = useCallback(async () => {
    try {
      await trpcClient.auth.logout.mutate();
    } catch {
      // Ignore network errors on logout
    }
    persistMemorySession(null, null);
  }, [persistMemorySession]);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    token,
    authConfig,
    isAuthenticated: Boolean(user && token),
    requestOtp,
    verifyOtp,
    requestSignupOtp,
    verifyPhoneOtp,
    setSecretPin,
    setupClientPinFromTicket,
    loginWithPin,
    registerPending,
    changeOwnPin,
    setAdminSession,
    claimAdmin,
    logout,
  }), [
    authConfig,
    changeOwnPin,
    claimAdmin,
    loginWithPin,
    logout,
    registerPending,
    requestOtp,
    requestSignupOtp,
    setAdminSession,
    setSecretPin,
    setupClientPinFromTicket,
    token,
    user,
    verifyOtp,
    verifyPhoneOtp,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthSession() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuthSession doit être utilisé dans AuthProvider");
  return ctx;
}

export function sanitizeNextPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  // Only allow safe internal relative paths
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return fallback;
  return trimmed;
}
