import crypto from "node:crypto";

// Generate an ephemeral secret only when AUTH_SECRET is not configured yet.
// Store on globalThis so dev module reloads don't invalidate active sessions.
// Production deployments should always set AUTH_SECRET in Vercel / server env.
const globalForSecret = globalThis as typeof globalThis & { __naliaEphemeralAuthSecret?: string };
if (!globalForSecret.__naliaEphemeralAuthSecret) {
  globalForSecret.__naliaEphemeralAuthSecret = crypto.randomBytes(32).toString("base64url");
}
const ephemeralAuthSecret = globalForSecret.__naliaEphemeralAuthSecret;

export const ENV = {
  get databaseUrl() {
    return process.env.DATABASE_URL ?? "";
  },
  get authSecret() {
    return process.env.AUTH_SECRET?.trim() || process.env.JWT_SECRET?.trim() || ephemeralAuthSecret;
  },
  get hasConfiguredAuthSecret() {
    return Boolean(process.env.AUTH_SECRET?.trim() || process.env.JWT_SECRET?.trim());
  },
  get ownerEmail() {
    return (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
  },
  get adminPassword() {
    return process.env.ADMIN_PASSWORD ?? "";
  },
  get appUrl() {
    return (process.env.APP_URL ?? "").trim();
  },
  get supabaseUrl() {
    return (
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      ""
    ).trim();
  },
  get supabaseAnonKey() {
    return (
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ""
    ).trim();
  },
  get isSupabaseConfigured() {
    return Boolean(this.supabaseUrl && this.supabaseAnonKey);
  },
  get whatsappAccessToken() {
    return (process.env.WHATSAPP_ACCESS_TOKEN ?? "").trim();
  },
  get whatsappPhoneNumberId() {
    return (process.env.WHATSAPP_PHONE_NUMBER_ID ?? "").trim();
  },
  get whatsappApiVersion() {
    return (process.env.WHATSAPP_API_VERSION ?? "v21.0").trim() || "v21.0";
  },
  get whatsappTemplateName() {
    return (process.env.WHATSAPP_TEMPLATE_NAME ?? "").trim();
  },
  get isWhatsappConfigured() {
    return Boolean(this.whatsappAccessToken && this.whatsappPhoneNumberId);
  },
  get resendApiKey() {
    return (process.env.RESEND_API_KEY ?? "").trim();
  },
  get emailFrom() {
    return (process.env.EMAIL_FROM ?? "NALIA <onboarding@resend.dev>").trim() || "NALIA <onboarding@resend.dev>";
  },
  get isEmailOtpConfigured() {
    return Boolean(this.resendApiKey);
  },
  get vapidPublicKey() {
    return (process.env.VAPID_PUBLIC_KEY ?? "").trim();
  },
  get vapidPrivateKey() {
    return (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  },
  get vapidSubject() {
    const raw = (process.env.VAPID_SUBJECT ?? "").trim();
    if (raw && (raw.startsWith("mailto:") || raw.startsWith("https://"))) return raw;
    if (this.ownerEmail) return `mailto:${this.ownerEmail}`;
    return "mailto:support@nalia.sn";
  },
  get isWebPushConfigured() {
    return Boolean(this.vapidPublicKey && this.vapidPrivateKey);
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
