import crypto from "node:crypto";

// Generate an ephemeral secret only when AUTH_SECRET is not configured yet.
// Production deployments should always set AUTH_SECRET in Vercel / server env.
const ephemeralAuthSecret = crypto.randomBytes(32).toString("base64url");

export const ENV = {
  get databaseUrl() {
    return process.env.DATABASE_URL ?? "";
  },
  get authSecret() {
    return process.env.AUTH_SECRET?.trim() || ephemeralAuthSecret;
  },
  get hasConfiguredAuthSecret() {
    return Boolean(process.env.AUTH_SECRET?.trim());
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
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
