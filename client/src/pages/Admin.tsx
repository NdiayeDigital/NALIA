import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Ban,
  Bell,
  CalendarDays,
  Check,
  Clock3,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { computeSubscriptionState, formatSubscriptionDateFr } from "@shared/subscription";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Footer } from "@/components/Site";
import BackgroundRefreshButton, { NALIA_REFRESH_EVENT } from "@/components/BackgroundRefreshButton";
import { useAuthSession } from "@/contexts/AuthContext";
import { setAuthToken } from "@/lib/authToken";
import { formatDate, formatMoney, makeId, PLAN_DETAILS, useDemo, type Salon } from "@/lib/demoStore";
import { saveOnboardingChoice } from "@/lib/onboarding";
import { showBrowserNotification } from "@/lib/push";
import { trpcClient } from "@/lib/trpcClient";

type AdminTab = "dashboard" | "salons" | "bookings" | "payments" | "accounts" | "notifications";
type StatusFilter = "all" | Salon["status"];
type BookingStatusFilter = "all" | "confirmed" | "checked_in" | "cancelled";
type PaymentStatusFilter = "all" | "validated" | "pending" | "failed";
type AccountTypeFilter = "all" | "user" | "salon";
type AccountStatusFilter = "all" | "active" | "pending_approval" | "rejected" | "pin_reset";
type AuthPhase = "loading" | "setup" | "password" | "otp" | "choose" | "unlocked";

type AdminBookingRow = {
  id: number;
  reference: string;
  salonId: number;
  salonCode: string;
  salonName: string;
  serviceName: string;
  durationMinutes: number;
  priceXof: number;
  stylist: string;
  startsAt: string;
  endsAt: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  status: "confirmed" | "checked_in" | "cancelled";
  checkedInAt: string | null;
  createdAt: string;
};

type AdminSubscriptionPaymentRow = {
  id: string;
  salonId: number;
  salonCode: string;
  salonName: string;
  salonCity: string;
  salonPhone: string;
  plan: "monthly" | "annual";
  amountXof: number;
  salonStatus: "pending" | "approved" | "rejected" | "suspended";
  status: "validated" | "pending" | "failed";
  paidAt: string;
  submittedAt: string;
};

type AdminAccountRow = {
  id: number;
  openId: string;
  name: string;
  phone: string | null;
  email: string | null;
  accountType: "user" | "salon";
  status: "active" | "pending_approval" | "rejected";
  mustChangePin?: boolean;
  salonCode: string | null;
  createdAt: string;
  lastSignedIn: string;
  hasPin: boolean;
};

type LastResetShare = {
  openId: string;
  name: string;
  phone: string | null;
  pin: string;
  whatsappUrl: string | null;
};

function buildResetPinWhatsAppUrl(name: string, phone: string | null, pin: string): string | null {
  if (!phone) return null;
  const rawDigits = phone.replace(/\D/g, "");
  if (rawDigits.length < 8) return null;
  const digits = rawDigits.length === 9 && rawDigits.startsWith("7") ? `221${rawDigits}` : rawDigits;
  const origin = typeof window !== "undefined" ? window.location.origin : "https://nalia.sn";
  const text = `Bonjour ${name}, votre code PIN NALIA a été réinitialisé par l’administrateur.\n\nNouveau code PIN temporaire : ${pin}\n\nConnectez-vous sur ${origin}/connexion puis modifiez votre code PIN dès votre arrivée dans votre espace.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function isAdminForbiddenError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return (
    msg.includes("Accès réservé à l’administrateur") ||
    msg.includes("Accès réservé") ||
    msg.includes("FORBIDDEN")
  );
}

type AdminStatus = {
  envPasswordConfigured: boolean;
  ownerEmailConfigured: boolean;
  supabaseConfigured: boolean;
  emailOtpConfigured?: boolean;
  setupRequired: boolean;
};

type OtpChallenge = {
  challengeId: string;
  maskedEmail: string;
  expiresInSeconds: number;
  supabaseMode: boolean;
  previewCode?: string;
};

type AdminIdentity = {
  email: string;
  verifiedAt: string;
};

function extractTrpcMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return fallback;
}

export default function AdminPage() {
  const { user: authUser, token: authToken, setAdminSession, logout } = useAuthSession();
  const { setData } = useDemo();
  const [phase, setPhase] = useState<AuthPhase>(() =>
    authUser?.role === "admin" && authToken ? "unlocked" : "loading",
  );
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [email, setEmail] = useState(() => authUser?.email || "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [adminUser, setAdminUser] = useState<AdminIdentity | null>(() =>
    authUser?.role === "admin" && authToken
      ? { email: authUser.email || "", verifiedAt: new Date().toISOString() }
      : null,
  );
  const [busy, setBusy] = useState(false);
  const [openingSalon, setOpeningSalon] = useState(false);
  const [statusError, setStatusError] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  const lockConsole = useCallback(async (exitHash = false, fullLogout = false) => {
    if (fullLogout) {
      await logout();
      setAuthToken(null);
    }
    setAdminUser(null);
    setChallenge(null);
    setPassword("");
    setConfirmPassword("");
    setOtpCode("");
    setErrorMsg("");
    setInfoMsg(
      fullLogout && !exitHash
        ? "Session administrateur déconnectée. Reconnectez-vous quand vous le souhaitez."
        : "",
    );
    setPhase(status?.setupRequired ? "setup" : "password");
    if (exitHash && typeof window !== "undefined") {
      window.history.replaceState(null, "", "/");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    }
  }, [logout, status?.setupRequired]);

  const checkAdminStatus = useCallback(async (isActiveRef?: { current: boolean }) => {
    setPhase("loading");
    setStatusError(false);
    setErrorMsg("");
    try {
      const res = await trpcClient.adminAuth.status.query();
      if (isActiveRef && !isActiveRef.current) return;
      setStatus(res);
      setPhase(res.setupRequired ? "setup" : "password");
    } catch (error) {
      if (isActiveRef && !isActiveRef.current) return;
      setStatusError(true);
      setErrorMsg(extractTrpcMessage(error, "Impossible de joindre le serveur d’authentification."));
      setPhase("password");
    }
  }, []);

  useEffect(() => {
    if (authUser?.role === "admin" && authToken) {
      setAdminUser(prev => prev ?? { email: authUser.email || "", verifiedAt: new Date().toISOString() });
      setPhase(prev => (prev === "choose" ? "choose" : "unlocked"));
      return;
    }
    const activeRef = { current: true };
    void checkAdminStatus(activeRef);
    return () => {
      activeRef.current = false;
    };
  }, [authToken, authUser?.email, authUser?.role, checkAdminStatus]);

  const handleOpenAdminSalon = useCallback(async () => {
    setErrorMsg("");
    setOpeningSalon(true);
    try {
      const ensured = await trpcClient.adminAuth.ensureSalon.mutate();
      const s = ensured.salon;
      const upperCode = s.code.toUpperCase();
      setData(prev => {
        const existing = prev.salons.find(item => item.code.toUpperCase() === upperCode);
        const mergedSalon: Salon = {
          id: existing?.id ?? `salon-${s.id}`,
          dbId: Number.isFinite(Number(s.id)) ? Number(s.id) : existing?.dbId,
          name: s.name,
          code: s.code,
          city: s.city,
          address: s.address,
          phone: s.phone,
          ownerOpenId: ensured.openId,
          status: s.status,
          submittedAt: s.submittedAt,
          subscriptionExpiresAt: s.subscriptionExpiresAt ?? existing?.subscriptionExpiresAt,
          description: s.description || existing?.description || "",
          plan: s.plan,
          requestedPlan: s.requestedPlan,
          subscriptionExpired: false,
          canAcceptBookings: true,
          canAdminChangePlan: false,
          services: existing?.services ?? [],
          portfolioCategories: existing?.portfolioCategories ?? [],
          portfolioPhotos: existing?.portfolioPhotos ?? [],
          logoUrl: existing?.logoUrl,
        };
        const others = prev.salons.filter(item => item.code.toUpperCase() !== upperCode);
        return {
          ...prev,
          activeSalonCode: s.code,
          salons: [mergedSalon, ...others],
        };
      });
      saveOnboardingChoice("salon");
      if (typeof window !== "undefined") {
        window.history.pushState(null, "", "/gestion");
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
    } catch (error) {
      setErrorMsg(extractTrpcMessage(error, "Impossible d’ouvrir votre espace salon pour le moment."));
      setPhase("choose");
    } finally {
      setOpeningSalon(false);
    }
  }, [setData]);

  const handleSetupPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg("");
    setInfoMsg("");
    if (password.length < 10) {
      setErrorMsg("Le mot de passe administrateur doit contenir au moins 10 caractères.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg("Les deux mots de passe ne correspondent pas.");
      return;
    }
    setBusy(true);
    try {
      await trpcClient.adminAuth.setupPassword.mutate({
        email: email.trim(),
        password,
      });
      setStatus(prev => (prev ? { ...prev, setupRequired: false } : prev));
      setConfirmPassword("");
      setInfoMsg("Mot de passe administrateur initialisé. Connectez-vous pour recevoir votre code OTP.");
      setPhase("password");
    } catch (error) {
      setErrorMsg(extractTrpcMessage(error, "Configuration impossible."));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMsg("");
    setInfoMsg("");
    setBusy(true);
    try {
      const res = await trpcClient.adminAuth.verifyPassword.mutate({
        email: email.trim(),
        password,
      });
      if (!res.otpRequired) {
        // Direct server-verified admin session (memory-only JWT shared across Admin & Salon)
        setAdminSession(res.token, {
          id: res.user.id,
          openId: res.user.openId,
          name: res.user.name,
          email: res.user.email || email.trim(),
          phone: null,
          role: "admin",
          accountType: "salon",
          loginMethod: "email",
        });
        setAdminUser({
          email: res.user.email || email.trim(),
          verifiedAt: res.user.verifiedAt,
        });
        setPassword("");
        setChallenge(null);
        setPhase("choose");
        return;
      }
      setChallenge(res);
      setPassword("");
      setOtpCode("");
      setPhase("otp");
    } catch (error) {
      setErrorMsg(extractTrpcMessage(error, "Identifiants administrateur invalides."));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!challenge) return;
    setErrorMsg("");
    const cleanCode = otpCode.replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      setErrorMsg("Saisissez le code à 6 chiffres reçu par e-mail.");
      return;
    }
    setBusy(true);
    try {
      const res = await trpcClient.adminAuth.verifyOtp.mutate({
        challengeId: challenge.challengeId,
        code: cleanCode,
      });
      // Keep the short-lived Admin JWT in memory ONLY (shared across Admin & Salon, never in localStorage).
      setAdminSession(res.token, {
        id: res.user.id,
        openId: res.user.openId,
        name: res.user.name,
        email: res.user.email || email.trim(),
        phone: null,
        role: "admin",
        accountType: "salon",
        loginMethod: "email",
      });
      setAdminUser({
        email: res.user.email || email.trim(),
        verifiedAt: res.user.verifiedAt,
      });
      setOtpCode("");
      setChallenge(null);
      setPhase("choose");
    } catch (error) {
      setErrorMsg(extractTrpcMessage(error, "Code OTP administrateur invalide."));
    } finally {
      setBusy(false);
    }
  };

  if (phase === "unlocked" && adminUser) {
    return (
      <AdminConsole
        adminUser={adminUser}
        openingSalon={openingSalon}
        onOpenSalon={() => { void handleOpenAdminSalon(); }}
        onLock={() => { void lockConsole(false, true); }}
        onSessionExpired={() => {
          void logout();
          setAuthToken(null);
          setAdminUser(null);
          setChallenge(null);
          setPassword("");
          setOtpCode("");
          setErrorMsg("Votre session administrateur a expiré. Reconnectez-vous pour continuer.");
          setPhase(status?.setupRequired ? "setup" : "password");
        }}
        onExit={() => { void lockConsole(true, true); }}
      />
    );
  }

  return (
    <div className="admin-mfa-page">
      <div className="admin-mfa-shell">
        <div className="admin-mfa-brand">
          <img src="/brand/nalia-app-icon.png" alt="NALIA" />
          <div>
            <strong>NALIA</strong>
            <span>Console protégée</span>
          </div>
          <div style={{ marginLeft: "auto" }}>
            <BackgroundRefreshButton />
          </div>
        </div>

        <section className="admin-mfa-card" aria-label="Authentification administrateur double facteur">
          <div className="admin-mfa-head">
            <span className="admin-mfa-icon">
              <ShieldCheck size={22} />
            </span>
            <div>
              <span className="eyebrow">{phase === "choose" ? "SESSION VÉRIFIÉE" : "ACCÈS RESTREINT"}</span>
              <h1>
                {phase === "setup"
                  ? "Initialiser le mot de passe"
                  : phase === "otp"
                    ? "Vérification par code OTP"
                    : phase === "choose"
                      ? "Choisir votre espace"
                      : "Connexion Administrateur"}
              </h1>
            </div>
          </div>

          {phase !== "choose" && status?.emailOtpConfigured !== false ? (
            <div className="admin-mfa-steps" aria-hidden="true">
              <span className={phase === "password" || phase === "setup" ? "admin-step-active" : "admin-step-done"}>
                1. Mot de passe
              </span>
              <span className={phase === "otp" ? "admin-step-active" : ""}>
                2. OTP e-mail
              </span>
            </div>
          ) : null}

          {errorMsg && (
            <div className="admin-mfa-alert admin-mfa-error" role="alert">
              <ShieldAlert size={15} />
              <span>{errorMsg}</span>
            </div>
          )}

          {statusError && phase !== "loading" && (
            <button
              type="button"
              className="button button-secondary w-full justify-center"
              onClick={() => void checkAdminStatus()}
            >
              Réessayer la connexion au serveur
            </button>
          )}

          {infoMsg && (
            <div className="admin-mfa-alert admin-mfa-info">
              <Check size={15} />
              <span>{infoMsg}</span>
            </div>
          )}

          {phase === "loading" && (
            <p className="admin-mfa-muted">Vérification de la configuration serveur…</p>
          )}

          {phase === "choose" && adminUser && (
            <div className="admin-choice-block">
              <p className="admin-mfa-muted">
                Connecté en tant que <b>{adminUser.email}</b>. Vous pourrez basculer entre vos deux espaces à tout moment.
              </p>
              <div className="admin-choice-grid">
                <button
                  type="button"
                  className="admin-choice-btn admin-choice-btn-primary"
                  onClick={() => setPhase("unlocked")}
                  disabled={openingSalon}
                >
                  <span className="admin-choice-icon" aria-hidden="true">
                    <ShieldCheck size={20} />
                  </span>
                  <span className="admin-choice-copy">
                    <b>Ouvrir l’espace Admin</b>
                    <small>Salons, comptes, packs et annonces</small>
                  </span>
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="admin-choice-btn"
                  onClick={() => { void handleOpenAdminSalon(); }}
                  disabled={openingSalon}
                >
                  <span className="admin-choice-icon" aria-hidden="true">
                    <Store size={20} />
                  </span>
                  <span className="admin-choice-copy">
                    <b>{openingSalon ? "Ouverture du salon…" : "Ouvrir mon espace Salon"}</b>
                    <small>Dashboard, planning, offres et carte QR</small>
                  </span>
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                className="button button-secondary w-full justify-center"
                onClick={() => { void lockConsole(false, true); }}
                disabled={openingSalon}
              >
                <LogOut size={14} aria-hidden="true" /> Se déconnecter
              </button>
            </div>
          )}

          {phase === "setup" && (
            <form className="stacked-form" onSubmit={handleSetupPassword}>
              <p className="admin-mfa-muted">
                Définissez un mot de passe administrateur (10 caractères minimum) pour activer votre accès.
              </p>
              <label>
                E-mail administrateur
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="admin@domaine.com"
                />
              </label>
              <label>
                Mot de passe administrateur
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Minimum 10 caractères"
                />
              </label>
              <label>
                Confirmer le mot de passe
                <input
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  placeholder="Répétez le mot de passe"
                />
              </label>
              <button className="button button-primary" type="submit" disabled={busy}>
                <KeyRound size={15} />
                {busy ? "Enregistrement…" : "Initialiser l’accès admin"}
              </button>
            </form>
          )}

          {phase === "password" && (
            <form className="stacked-form" onSubmit={handleVerifyPassword}>
              <p className="admin-mfa-muted">
                Saisissez vos identifiants administrateur pour continuer.
              </p>
              <label>
                E-mail administrateur
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="admin@domaine.com"
                />
              </label>
              <label>
                Mot de passe administrateur
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Mot de passe admin"
                />
              </label>
              <button className="button button-primary" type="submit" disabled={busy}>
                <Lock size={15} />
                {busy
                  ? "Vérification…"
                  : status?.emailOtpConfigured === false
                    ? "Accéder à la console"
                    : "Continuer vers le code OTP"}
              </button>
            </form>
          )}

          {phase === "otp" && challenge && (
            <form className="stacked-form" onSubmit={handleVerifyOtp}>
              <p className="admin-mfa-muted">
                <Mail size={14} className="inline-icon" /> Étape 2/2 : un code de vérification à 6 chiffres a été généré pour <b>{challenge.maskedEmail}</b> (expire dans {Math.round(challenge.expiresInSeconds / 60)} min).
              </p>
              {challenge.previewCode && (
                <div className="admin-mfa-alert admin-mfa-dev">
                  <span>Code de test (local) : <strong>{challenge.previewCode}</strong></span>
                </div>
              )}
              <label>
                Code OTP à 6 chiffres
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={e => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  className="admin-otp-input"
                />
              </label>
              <div className="admin-mfa-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => {
                    setChallenge(null);
                    setOtpCode("");
                    setErrorMsg("");
                    setPhase("password");
                  }}
                >
                  Retour
                </button>
                <button className="button button-primary" type="submit" disabled={busy}>
                  <ShieldCheck size={15} />
                  {busy ? "Validation…" : "Déverrouiller"}
                </button>
              </div>
            </form>
          )}

          <div className="admin-mfa-foot">
            <button type="button" className="admin-exit-link" onClick={() => lockConsole(true)}>
              Quitter et revenir à NALIA
            </button>
            <span>Accès réservé aux administrateurs</span>
          </div>
        </section>
      </div>
    </div>
  );
}

function addMonthsIso(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

function getLastSixMonths(): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  const fmt = new Intl.DateTimeFormat("fr-FR", { month: "short" });
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    out.push({ key, label: fmt.format(d).replace(".", "") });
  }
  return out;
}

function AdminConsole({
  adminUser,
  openingSalon,
  onOpenSalon,
  onLock,
  onSessionExpired,
  onExit,
}: {
  adminUser: AdminIdentity;
  openingSalon: boolean;
  onOpenSalon: () => void;
  onLock: () => void;
  onSessionExpired: () => void;
  onExit: () => void;
}) {
  const { data, setData, addNotification } = useDemo();
  const [adminTab, setAdminTab] = useState<AdminTab>("dashboard");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [salonQuery, setSalonQuery] = useState("");
  const [notifTitle, setNotifTitle] = useState("");
  const [notifBody, setNotifBody] = useState("");
  const [notifAudience, setNotifAudience] = useState<"all" | "salons" | "clients" | "salon">("all");
  const [notifSalonCode, setNotifSalonCode] = useState(data.salons[0]?.code ?? "");
  const [sentNotice, setSentNotice] = useState("");
  const [sendError, setSendError] = useState("");
  const [scheduledReminders, setScheduledReminders] = useState<
    Array<{
      reference: string;
      salonCode: string;
      salonName: string;
      serviceName: string;
      clientName: string;
      clientPhone: string;
      startsAt: string;
      minutesBefore: number;
      status: string;
      whatsappUrl: string | null;
    }>
  >([]);

  // Real Supabase-backed bookings & subscription payments
  const [serverBookings, setServerBookings] = useState<AdminBookingRow[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [bookingsError, setBookingsError] = useState("");
  const [bookingQuery, setBookingQuery] = useState("");
  const [bookingStatusFilter, setBookingStatusFilter] = useState<BookingStatusFilter>("all");
  const [bookingSalonFilter, setBookingSalonFilter] = useState("all");

  const [serverPayments, setServerPayments] = useState<AdminSubscriptionPaymentRow[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentsError, setPaymentsError] = useState("");
  const [paymentQuery, setPaymentQuery] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<PaymentStatusFilter>("all");

  // Super Admin account creation & filtering state
  const [accounts, setAccounts] = useState<AdminAccountRow[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsError, setAccountsError] = useState("");
  const [accountQuery, setAccountQuery] = useState("");
  const [accountTypeFilter, setAccountTypeFilter] = useState<AccountTypeFilter>("all");
  const [accountStatusFilter, setAccountStatusFilter] = useState<AccountStatusFilter>("all");
  const [accType, setAccType] = useState<"user" | "salon">("user");
  const [accName, setAccName] = useState("");
  const [accSalonName, setAccSalonName] = useState("");
  const [accCity, setAccCity] = useState("Dakar");
  const [accPlan, setAccPlan] = useState<"free" | "monthly" | "annual">("monthly");
  const [accPhone, setAccPhone] = useState("");
  const [accPin, setAccPin] = useState("");
  const [accPinConfirm, setAccPinConfirm] = useState("");
  const [accBusy, setAccBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState<string | null>(null);
  const [resetPinValue, setResetPinValue] = useState("");
  const [lastResetShare, setLastResetShare] = useState<LastResetShare | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const loadBookings = useCallback(async () => {
    setBookingsLoading(true);
    setBookingsError("");
    try {
      const list = await trpcClient.admin.listBookings.query();
      setServerBookings(list);
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
        return;
      }
      setBookingsError(extractTrpcMessage(error, "Impossible de charger les réservations."));
    } finally {
      setBookingsLoading(false);
    }
  }, [onSessionExpired]);

  const loadPayments = useCallback(async () => {
    setPaymentsLoading(true);
    setPaymentsError("");
    try {
      const list = await trpcClient.admin.listPayments.query();
      setServerPayments(list);
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
        return;
      }
      setPaymentsError(extractTrpcMessage(error, "Impossible de charger les paiements."));
    } finally {
      setPaymentsLoading(false);
    }
  }, [onSessionExpired]);

  const loadAccounts = useCallback(async () => {
    setAccountsLoading(true);
    setAccountsError("");
    try {
      const list = await trpcClient.admin.listAccounts.query();
      setAccounts(list);
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
        return;
      }
      setAccountsError(extractTrpcMessage(error, "Impossible de charger les comptes."));
    } finally {
      setAccountsLoading(false);
    }
  }, [onSessionExpired]);

  const loadNotifMeta = useCallback(async () => {
    try {
      const list = await trpcClient.notifications.listReminders.query();
      setScheduledReminders(list);
    } catch {
      // Keep local data if offline
    }
  }, []);

  const loadSalons = useCallback(async () => {
    try {
      const remote = await trpcClient.admin.listSalons.query();
      if (!Array.isArray(remote)) return;
      setData(prev => {
        const localByCode = new Map(prev.salons.map(s => [s.code.toUpperCase(), s]));
        const remoteCodes = new Set(remote.map(s => s.code.toUpperCase()));
        const mergedRemote: Salon[] = remote.map(r => {
          const existing = localByCode.get(r.code.toUpperCase());
          return {
            id: existing?.id ?? `salon-${r.id}`,
            dbId: r.id,
            name: r.name,
            code: r.code,
            city: r.city,
            address: r.address,
            phone: r.phone,
            ownerOpenId: existing?.ownerOpenId,
            status: r.status,
            submittedAt: r.submittedAt,
            subscriptionExpiresAt: r.subscriptionExpiresAt ?? existing?.subscriptionExpiresAt,
            description: r.description || existing?.description || "",
            plan: r.plan,
            requestedPlan: r.requestedPlan ?? existing?.requestedPlan ?? r.plan,
            trialEndsAt: r.trialEndsAt ?? existing?.trialEndsAt,
            trialActive: r.trialActive ?? existing?.trialActive,
            trialDaysRemaining: r.trialDaysRemaining ?? existing?.trialDaysRemaining,
            subscriptionExpired: r.subscriptionExpired,
            canAcceptBookings: r.canAcceptBookings,
            canAdminChangePlan: r.canAdminChangePlan,
            portfolioCategories: existing?.portfolioCategories ?? [],
            portfolioPhotos: existing?.portfolioPhotos ?? [],
            services: r.services.map(srv => ({
              id: String(srv.id),
              name: srv.name,
              description: srv.description || "Prestation réalisée sur rendez-vous.",
              duration: srv.duration,
              price: srv.price,
              category: srv.category,
              active: srv.active,
            })),
          };
        });
        const keptLocal = prev.salons.filter(s => !remoteCodes.has(s.code.toUpperCase()));
        return { ...prev, salons: [...mergedRemote, ...keptLocal] };
      });
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
      }
    }
  }, [onSessionExpired, setData]);

  useEffect(() => {
    if (adminTab === "accounts") {
      void loadAccounts();
    } else if (adminTab === "bookings") {
      void loadBookings();
      void loadSalons();
    } else if (adminTab === "payments") {
      void loadPayments();
      void loadSalons();
    } else if (adminTab === "salons") {
      void loadSalons();
    } else if (adminTab === "dashboard") {
      void loadSalons();
      void loadBookings();
      void loadPayments();
    } else if (adminTab === "notifications") {
      void loadNotifMeta();
      void loadBookings();
    }
  }, [adminTab, loadAccounts, loadBookings, loadNotifMeta, loadPayments, loadSalons]);

  useEffect(() => {
    const onRefresh = () => {
      void loadSalons();
      void loadBookings();
      void loadPayments();
      void loadAccounts();
      if (adminTab === "notifications") {
        void loadNotifMeta();
      }
    };
    window.addEventListener(NALIA_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(NALIA_REFRESH_EVENT, onRefresh);
  }, [adminTab, loadAccounts, loadBookings, loadNotifMeta, loadPayments, loadSalons]);

  const handleCreateAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    setAccountsError("");
    const cleanPin = accPin.replace(/\D/g, "");
    const cleanConfirm = accPinConfirm.replace(/\D/g, "");
    if (cleanPin.length !== 6) {
      setAccountsError("Le code PIN doit contenir exactement 6 chiffres.");
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setAccountsError("Les deux codes PIN ne correspondent pas.");
      return;
    }
    setAccBusy(true);
    try {
      const created = await trpcClient.admin.createAccount.mutate({
        phone: accPhone,
        pin: cleanPin,
        name: accName,
        accountType: accType,
        salonName: accType === "salon" ? (accSalonName.trim() || accName.trim()) : undefined,
        city: accType === "salon" ? accCity.trim() || "Dakar" : undefined,
        plan: accType === "salon" ? accPlan : undefined,
      });
      setAccounts(prev => [created, ...prev.filter(item => item.openId !== created.openId)]);
      if (created.accountType === "salon" && created.salonCode) {
        const salonCode = created.salonCode;
        setData(prev => {
          if (prev.salons.some(s => s.code === salonCode)) return prev;
          const nextSalon: Salon = {
            id: `salon-${makeId()}`,
            name: accSalonName.trim() || accName.trim(),
            code: salonCode,
            city: accCity.trim() || "Dakar",
            address: `${accCity.trim() || "Dakar"}`,
            phone: created.phone || accPhone,
            status: "approved",
            submittedAt: new Date().toISOString().slice(0, 10),
            description: "Salon créé depuis l’espace d’administration NALIA.",
            plan: accPlan,
            ownerOpenId: created.openId,
            services: [],
            portfolioCategories: [],
            portfolioPhotos: [],
            subscriptionExpiresAt: accPlan === "free" ? undefined : addMonthsIso(accPlan === "annual" ? 12 : 1),
          };
          return { ...prev, salons: [nextSalon, ...prev.salons] };
        });
      }
      setAccName("");
      setAccSalonName("");
      setAccPhone("");
      setAccPin("");
      setAccPinConfirm("");
      setSentNotice(`Compte ${created.accountType === "salon" ? "salon" : "utilisateur"} créé pour ${created.name}.`);
    } catch (error) {
      setAccountsError(extractTrpcMessage(error, "Impossible de créer le compte."));
    } finally {
      setAccBusy(false);
    }
  };

  const handleResetPin = async (openId: string) => {
    setAccountsError("");
    const cleanPin = resetPinValue.replace(/\D/g, "");
    if (cleanPin.length !== 6) {
      setAccountsError("Le nouveau code PIN doit contenir exactement 6 chiffres.");
      return;
    }
    setAccBusy(true);
    try {
      const updated = await trpcClient.admin.resetAccountPin.mutate({ openId, pin: cleanPin });
      setAccounts(prev => prev.map(item => (item.openId === openId ? updated : item)));
      setResetTarget(null);
      setResetPinValue("");
      setLastResetShare({
        openId: updated.openId,
        name: updated.name,
        phone: updated.phone,
        pin: cleanPin,
        whatsappUrl: buildResetPinWhatsAppUrl(updated.name, updated.phone, cleanPin),
      });
      setSentNotice(`Code PIN réinitialisé pour ${updated.name}. Envoyez-le maintenant via WhatsApp.`);
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
        return;
      }
      setAccountsError(extractTrpcMessage(error, "Impossible de modifier le code PIN."));
    } finally {
      setAccBusy(false);
    }
  };

  const handleSetAccountStatus = async (openId: string, status: "active" | "rejected", previousStatus?: AdminAccountRow["status"]) => {
    setAccountsError("");
    setAccBusy(true);
    try {
      const updated = await trpcClient.admin.setAccountStatus.mutate({ openId, status });
      setAccounts(prev => prev.map(item => (item.openId === openId ? updated : item)));
      setSentNotice(
        status === "active"
          ? previousStatus === "rejected"
            ? `Compte réactivé pour ${updated.name}.`
            : `Paiement et accès validés pour ${updated.name}.`
          : previousStatus === "active"
            ? `Compte bloqué pour ${updated.name}. Ses sessions actives sont révoquées.`
            : `Demande refusée pour ${updated.name}.`,
      );
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
        return;
      }
      setAccountsError(extractTrpcMessage(error, "Impossible de mettre à jour le statut."));
    } finally {
      setAccBusy(false);
    }
  };

  const handleUpdateBookingStatus = async (
    reference: string,
    status: "confirmed" | "checked_in" | "cancelled",
  ) => {
    setBookingsError("");
    try {
      await trpcClient.admin.updateBookingStatus.mutate({ reference, status });
      setServerBookings(prev =>
        prev.map(b =>
          b.reference === reference
            ? {
                ...b,
                status,
                checkedInAt: status === "checked_in" ? new Date().toISOString() : null,
              }
            : b,
        ),
      );
      flashNotice(
        status === "checked_in"
          ? `Rendez-vous ${reference} marqué comme pointé.`
          : status === "cancelled"
            ? `Rendez-vous ${reference} annulé.`
            : `Rendez-vous ${reference} rétabli en confirmé.`,
      );
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
        return;
      }
      setBookingsError(extractTrpcMessage(error, "Impossible de modifier cette réservation."));
    }
  };

  const handleDeleteAccount = async (openId: string) => {
    setAccountsError("");
    setAccBusy(true);
    try {
      await trpcClient.admin.deleteAccount.mutate({ openId });
      setAccounts(prev => prev.filter(item => item.openId !== openId));
      setDeleteTarget(null);
      setSentNotice("Compte supprimé.");
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
        return;
      }
      setAccountsError(extractTrpcMessage(error, "Impossible de supprimer le compte."));
    } finally {
      setAccBusy(false);
    }
  };

  const pendingAccountsCount = accounts.filter(a => a.status === "pending_approval").length;
  const pendingPaymentsCount = serverPayments.filter(p => p.status === "pending").length;
  const confirmedBookingsCount = serverBookings.filter(b => b.status === "confirmed").length;

  useEffect(() => {
    void loadAccounts();
    void loadBookings();
    void loadPayments();
  }, [loadAccounts, loadBookings, loadPayments]);

  const currentMonthKey = new Date().toISOString().slice(0, 7);

  // Calculated strictly from real server-side validated subscription payments & bookings
  const dashboardStats = useMemo(() => {
    const validatedPayments = serverPayments.filter(p => p.status === "validated");
    const pendingPayments = serverPayments.filter(p => p.status === "pending");
    const failedPayments = serverPayments.filter(p => p.status === "failed");
    const monthlyRevenue = validatedPayments
      .filter(p => p.paidAt.slice(0, 7) === currentMonthKey)
      .reduce((sum, p) => sum + p.amountXof, 0);
    const totalValidatedRevenue = validatedPayments.reduce((sum, p) => sum + p.amountXof, 0);
    const pendingRevenue = pendingPayments.reduce((sum, p) => sum + p.amountXof, 0);
    const failedRevenue = failedPayments.reduce((sum, p) => sum + p.amountXof, 0);
    const pendingSalons = data.salons.filter(s => s.status === "pending");
    const approvedSalons = data.salons.filter(s => s.status === "approved");
    const monthlyCount = approvedSalons.filter(s => s.plan === "monthly").length;
    const annualCount = approvedSalons.filter(s => s.plan === "annual").length;
    const freeCount = approvedSalons.filter(s => s.plan === "free").length;
    const uniqueClients = new Set(
      serverBookings.map(b => b.clientPhone.replace(/\D/g, "")).filter(Boolean),
    ).size;
    const checkedInCount = serverBookings.filter(b => b.status === "checked_in").length;
    const cancelledCount = serverBookings.filter(b => b.status === "cancelled").length;
    const activeBookingTotal = serverBookings.length - cancelledCount;
    const attendanceRate = activeBookingTotal > 0 ? Math.round((checkedInCount / activeBookingTotal) * 100) : 0;

    const topSalonMap = new Map<string, { code: string; name: string; bookings: number; revenueXof: number }>();
    for (const b of serverBookings) {
      if (b.status === "cancelled") continue;
      const prev = topSalonMap.get(b.salonCode) ?? {
        code: b.salonCode,
        name: b.salonName,
        bookings: 0,
        revenueXof: 0,
      };
      prev.bookings += 1;
      prev.revenueXof += b.priceXof;
      topSalonMap.set(b.salonCode, prev);
    }
    const topSalons = [...topSalonMap.values()]
      .sort((a, b) => b.bookings - a.bookings || b.revenueXof - a.revenueXof)
      .slice(0, 5);

    const sixMonthSeries = getLastSixMonths().map(({ key, label }) => {
      const revenue = validatedPayments
        .filter(p => p.paidAt.slice(0, 7) === key)
        .reduce((sum, p) => sum + p.amountXof, 0);
      return { month: label, revenue };
    });

    return {
      monthlyRevenue,
      totalValidatedRevenue,
      pendingRevenue,
      failedRevenue,
      validatedCount: validatedPayments.length,
      pendingPaymentsCount: pendingPayments.length,
      failedPaymentsCount: failedPayments.length,
      pendingCount: pendingSalons.length,
      pendingSalons,
      approvedCount: approvedSalons.length,
      totalSalons: data.salons.length,
      monthlyCount,
      annualCount,
      freeCount,
      uniqueClients,
      totalBookings: serverBookings.length,
      checkedInCount,
      cancelledCount,
      attendanceRate,
      topSalons,
      sixMonthSeries,
    };
  }, [currentMonthKey, data.salons, serverBookings, serverPayments]);

  const filteredSalons = useMemo(() => {
    const q = salonQuery.trim().toLocaleLowerCase("fr");
    return data.salons.filter(s => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.name.toLocaleLowerCase("fr").includes(q) ||
        s.code.toLocaleLowerCase("fr").includes(q) ||
        s.city.toLocaleLowerCase("fr").includes(q) ||
        s.phone.toLocaleLowerCase("fr").includes(q)
      );
    });
  }, [data.salons, salonQuery, statusFilter]);

  const filteredBookings = useMemo(() => {
    const q = bookingQuery.trim().toLocaleLowerCase("fr");
    return serverBookings.filter(b => {
      if (bookingStatusFilter !== "all" && b.status !== bookingStatusFilter) return false;
      if (bookingSalonFilter !== "all" && b.salonCode !== bookingSalonFilter) return false;
      if (!q) return true;
      return (
        b.reference.toLocaleLowerCase("fr").includes(q) ||
        b.clientName.toLocaleLowerCase("fr").includes(q) ||
        b.clientPhone.toLocaleLowerCase("fr").includes(q) ||
        b.salonName.toLocaleLowerCase("fr").includes(q) ||
        b.salonCode.toLocaleLowerCase("fr").includes(q) ||
        b.serviceName.toLocaleLowerCase("fr").includes(q)
      );
    });
  }, [bookingQuery, bookingSalonFilter, bookingStatusFilter, serverBookings]);

  const filteredBookingsTotalXof = useMemo(
    () =>
      filteredBookings
        .filter(b => b.status !== "cancelled")
        .reduce((sum, b) => sum + b.priceXof, 0),
    [filteredBookings],
  );

  const filteredPayments = useMemo(() => {
    const q = paymentQuery.trim().toLocaleLowerCase("fr");
    return serverPayments.filter(p => {
      if (paymentStatusFilter !== "all" && p.status !== paymentStatusFilter) return false;
      if (!q) return true;
      return (
        p.salonName.toLocaleLowerCase("fr").includes(q) ||
        p.salonCode.toLocaleLowerCase("fr").includes(q) ||
        p.salonCity.toLocaleLowerCase("fr").includes(q) ||
        p.salonPhone.toLocaleLowerCase("fr").includes(q)
      );
    });
  }, [paymentQuery, paymentStatusFilter, serverPayments]);

  const filteredAccounts = useMemo(() => {
    const q = accountQuery.trim().toLocaleLowerCase("fr");
    return accounts.filter(acc => {
      if (accountTypeFilter !== "all" && acc.accountType !== accountTypeFilter) return false;
      if (accountStatusFilter === "pin_reset") {
        if (!acc.mustChangePin) return false;
      } else if (accountStatusFilter !== "all" && acc.status !== accountStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        acc.name.toLocaleLowerCase("fr").includes(q) ||
        (acc.phone ?? "").toLocaleLowerCase("fr").includes(q) ||
        (acc.email ?? "").toLocaleLowerCase("fr").includes(q) ||
        (acc.salonCode ?? "").toLocaleLowerCase("fr").includes(q)
      );
    });
  }, [accountQuery, accountStatusFilter, accountTypeFilter, accounts]);

  const bookingSalonOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of data.salons) map.set(s.code, s.name);
    for (const b of serverBookings) map.set(b.salonCode, b.salonName);
    return [...map.entries()].map(([code, name]) => ({ code, name }));
  }, [data.salons, serverBookings]);

  const upcomingBookings = useMemo(
    () =>
      serverBookings
        .filter(b => b.status === "confirmed")
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
        .map(b => ({
          id: b.reference,
          clientName: b.clientName,
          clientPhone: b.clientPhone,
          salonName: b.salonName,
          salonCode: b.salonCode,
          serviceName: b.serviceName,
          date: b.date,
          time: b.time,
          remindedAt: undefined as string | undefined,
        })),
    [serverBookings],
  );

  const flashNotice = (msg: string) => {
    setSentNotice(msg);
    window.setTimeout(() => setSentNotice(""), 2800);
  };

  // A2: Change status, publish salon, set expiration date, validate pending payment
  const decide = async (salonId: string, status: Salon["status"]) => {
    const target = data.salons.find(s => s.id === salonId);
    if (!target) return;

    if (target.dbId && (status === "approved" || status === "rejected" || status === "suspended")) {
      try {
        await trpcClient.admin.decideSalon.mutate({ id: target.dbId, status });
      } catch (error) {
        setSendError(extractTrpcMessage(error, "Impossible de mettre à jour ce salon sur le serveur."));
        return;
      }
    }

    const nextExpiresAt =
      status === "approved"
        ? target.subscriptionExpiresAt ?? addMonthsIso(target.plan === "annual" ? 12 : 1)
        : target.subscriptionExpiresAt;

    setData(prev => {
      const nextSalons = prev.salons.map(s =>
        s.id === salonId ? { ...s, status, subscriptionExpiresAt: nextExpiresAt } : s,
      );

      let nextPayments = prev.payments;
      if (status === "approved" && PLAN_DETAILS[target.plan].price > 0) {
        const hasPending = prev.payments.some(
          p => p.salonCode === target.code && p.status === "pending",
        );
        if (hasPending) {
          nextPayments = prev.payments.map(p =>
            p.salonCode === target.code && p.status === "pending"
              ? { ...p, status: "validated" as const, paidAt: new Date().toISOString() }
              : p,
          );
        } else if (!prev.payments.some(p => p.salonCode === target.code && p.status === "validated")) {
          nextPayments = [
            {
              id: `pay-${makeId().toLowerCase()}`,
              salonCode: target.code,
              salonName: target.name,
              plan: target.plan,
              amountXof: PLAN_DETAILS[target.plan].price,
              status: "validated" as const,
              method: "Wave" as const,
              paidAt: new Date().toISOString(),
            },
            ...prev.payments,
          ];
        }
      }

      return { ...prev, salons: nextSalons, payments: nextPayments };
    });

    addNotification({
      title:
        status === "approved"
          ? "Salon validé !"
          : status === "rejected"
            ? "Demande refusée"
            : "Statut salon mis à jour",
      body:
        status === "approved"
          ? `${target.name} (${target.code}) est maintenant visible et ouvert aux réservations.`
          : `Le statut de ${target.name} est passé à « ${status === "rejected" ? "refusé" : "suspendu"} ».`,
      audience: "salon",
      salonCode: target.code,
      kind: "system",
      targetUrl: "/gestion",
    });

    void loadPayments();
    void loadAccounts();

    flashNotice(
      status === "approved"
        ? `${target.name} validé et publié.`
        : `Statut de ${target.name} mis à jour.`,
    );
  };

  const decideBySalonDbId = async (salonId: number, salonName: string, status: "approved" | "rejected" | "suspended") => {
    const matched = data.salons.find(s => s.dbId === salonId);
    if (matched) {
      await decide(matched.id, status);
      return;
    }
    try {
      await trpcClient.admin.decideSalon.mutate({ id: salonId, status });
      await Promise.all([loadSalons(), loadPayments(), loadAccounts()]);
      flashNotice(
        status === "approved"
          ? `${salonName} validé et publié.`
          : `Statut de ${salonName} mis à jour.`,
      );
    } catch (error) {
      if (isAdminForbiddenError(error)) {
        onSessionExpired();
        return;
      }
      setPaymentsError(extractTrpcMessage(error, "Impossible de mettre à jour ce paiement."));
    }
  };

  const activateSalonPlan = async (
    salonId: string,
    salonDbId: number | undefined,
    salonName: string,
    plan: "free" | "monthly" | "annual",
  ) => {
    setPaymentsError("");
    setSendError("");
    if (salonDbId) {
      try {
        const result = await trpcClient.admin.updateSalonPlan.mutate({ id: salonDbId, plan });
        setData(prev => ({
          ...prev,
          salons: prev.salons.map(s =>
            s.id === salonId || s.dbId === salonDbId
              ? {
                  ...s,
                  plan: result.plan,
                  requestedPlan: result.requestedPlan ?? result.plan,
                  status: result.status,
                  subscriptionExpiresAt: result.subscriptionExpiresAt ?? undefined,
                  trialEndsAt: result.trialEndsAt,
                  trialActive: result.trialActive,
                  trialDaysRemaining: result.trialDaysRemaining,
                  subscriptionExpired: result.subscriptionExpired,
                  canAcceptBookings: result.canAcceptBookings,
                  canAdminChangePlan: result.canAdminChangePlan,
                }
              : s,
          ),
        }));
        await Promise.all([loadSalons(), loadPayments()]);
        flashNotice(
          plan === "free"
            ? `${salonName} repassé en essai 1 mois gratuit.`
            : `Pack ${PLAN_DETAILS[plan].name} activé pour ${salonName}.`,
        );
        return;
      } catch (error) {
        if (isAdminForbiddenError(error)) {
          onSessionExpired();
          return;
        }
        const msg = extractTrpcMessage(error, "Impossible d’activer ce pack pour le moment.");
        setPaymentsError(msg);
        setSendError(msg);
        return;
      }
    }
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(s => (s.id === salonId ? { ...s, plan, status: "approved" } : s)),
    }));
    flashNotice(
      plan === "free"
        ? `${salonName} repassé en essai 1 mois gratuit.`
        : `Pack ${PLAN_DETAILS[plan].name} activé pour ${salonName}.`,
    );
  };

  const broadcast = async (event: React.FormEvent) => {
    event.preventDefault();
    setSendError("");
    const title = notifTitle.trim();
    const body = notifBody.trim();
    if (!title || !body) return;

    try {
      await trpcClient.notifications.send.mutate({
        title,
        body,
        audience: notifAudience,
        salonCode: notifAudience === "salon" ? notifSalonCode : undefined,
        kind: "announcement",
      });
      addNotification({
        title,
        body,
        audience: notifAudience,
        salonCode: notifAudience === "salon" ? notifSalonCode : undefined,
        kind: "announcement",
      });
      showBrowserNotification(title, body);
      setNotifTitle("");
      setNotifBody("");
      flashNotice("Notification envoyée !");
    } catch (error) {
      const msg = extractTrpcMessage(error, "Envoi refusé.");
      setSendError(msg);
      if (msg.toLowerCase().includes("administrateur") || msg.toLowerCase().includes("autoris")) {
        onLock();
      }
    }
  };

  const sendBookingReminder = async (bookingId: string) => {
    const booking = upcomingBookings.find(b => b.id === bookingId);
    if (!booking) return;
    const msg = `Rappel : ${booking.clientName}, rendez-vous ${booking.serviceName} le ${formatDate(booking.date)} à ${booking.time} chez ${booking.salonName}.`;
    try {
      await trpcClient.notifications.send.mutate({
        title: `Rappel RDV · ${booking.salonName}`,
        body: msg,
        audience: "clients",
        salonCode: booking.salonCode,
        kind: "booking_reminder",
        targetUrl: `/ticket/${encodeURIComponent(booking.id)}`,
      });
      showBrowserNotification(`Rappel RDV · ${booking.salonName}`, msg, `/ticket/${encodeURIComponent(booking.id)}`);
      flashNotice(`Rappel diffusé en temps réel pour ${booking.clientName}.`);
    } catch (error) {
      setSendError(extractTrpcMessage(error, "Impossible d’envoyer le rappel."));
    }
  };

  const sendScheduledReminderNow = async (reference: string) => {
    setSendError("");
    try {
      const updated = await trpcClient.notifications.sendReminderNow.mutate({ reference });
      setScheduledReminders(prev =>
        prev.map(item => (item.reference === reference ? { ...item, status: updated.status } : item)),
      );
      flashNotice(
        updated.status === "sent_whatsapp" || updated.status === "sent_both"
          ? `Rappel automatique envoyé (WhatsApp) pour ${reference}.`
          : updated.status === "pending_manual"
            ? `Alerte temps réel envoyée — utilisez le bouton WhatsApp 1 clic pour ${reference}.`
            : `Rappel traité pour ${reference}.`,
      );
    } catch (error) {
      setSendError(extractTrpcMessage(error, "Impossible de déclencher ce rappel."));
    }
  };

  const updateReminderSettings = (patch: Partial<typeof data.reminderSettings>) => {
    const currentMinutes =
      data.reminderSettings.minutesBefore ?? Math.max(15, Math.round((data.reminderSettings.hoursBefore || 0.5) * 60));
    const nextMinutes =
      typeof patch.minutesBefore === "number"
        ? patch.minutesBefore
        : typeof patch.hoursBefore === "number"
          ? Math.max(15, Math.round(patch.hoursBefore * 60))
          : currentMinutes;
    const nextAutoEnabled = patch.autoEnabled ?? data.reminderSettings.autoEnabled;
    const nextChannel = patch.channel ?? data.reminderSettings.channel;

    setData(prev => ({
      ...prev,
      reminderSettings: {
        autoEnabled: nextAutoEnabled,
        minutesBefore: nextMinutes,
        hoursBefore: nextMinutes / 60,
        channel: nextChannel,
      },
    }));

    void trpcClient.notifications.updatePolicy
      .mutate({
        autoEnabled: nextAutoEnabled,
        minutesBefore: nextMinutes,
        channel: nextChannel,
      })
      .then(() => {
        flashNotice("Réglages des rappels automatiques enregistrés.");
      })
      .catch(error => {
        setSendError(extractTrpcMessage(error, "Impossible d’enregistrer la politique serveur."));
      });
  };

  const getWhatsAppUrl = (booking: {
    clientName: string;
    clientPhone: string;
    salonName: string;
    serviceName: string;
    date: string;
    time: string;
    id: string;
  }) => {
    const cleanPhone = booking.clientPhone.replace(/[^\d]/g, "");
    if (cleanPhone.length < 8) return null;
    const text = encodeURIComponent(
      `Bonjour ${booking.clientName}, rappel de votre rendez-vous chez ${booking.salonName} (${booking.serviceName}) le ${formatDate(booking.date)} à ${booking.time}. Référence : ${booking.id}.`,
    );
    return `https://wa.me/${cleanPhone}?text=${text}`;
  };

  const statusLabel = (st: Salon["status"]) =>
    st === "approved"
      ? "Validé"
      : st === "pending"
        ? "En attente"
        : st === "rejected"
          ? "Refusé"
          : "Suspendu";

  return (
    <div className="page-frame">
      <header className="admin-console-bar">
        <div className="admin-console-brand">
          <img src="/brand/nalia-app-icon.png" alt="NALIA" />
          <div>
            <strong>NALIA · Admin</strong>
            <span>{adminUser.email}</span>
          </div>
        </div>
        <div className="admin-console-actions">
          <BackgroundRefreshButton />
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={onOpenSalon}
            disabled={openingSalon}
          >
            <Store size={14} aria-hidden="true" /> <span>{openingSalon ? "Ouverture…" : "Mon salon"}</span>
          </button>
          <button type="button" className="button button-secondary button-small" onClick={onLock}>
            <LogOut size={14} aria-hidden="true" /> <span>Se déconnecter</span>
          </button>
          <button type="button" className="button button-primary button-small admin-exit-btn" onClick={onExit}>
            <Lock size={14} aria-hidden="true" /> <span>Quitter</span>
          </button>
        </div>
      </header>

      <main className="admin-page nalia-mobile-main">
        <div className="admin-topline">
          <span className="admin-mode">
            <ShieldCheck size={14} aria-hidden="true" /> Double authentification active
          </span>
        </div>

        <nav className="nalia-section-tabs nalia-section-tabs-6" aria-label="Navigation administration">
          <button
            type="button"
            className={adminTab === "dashboard" ? "nalia-tab-active" : ""}
            onClick={() => setAdminTab("dashboard")}
          >
            <LayoutDashboard size={17} aria-hidden="true" /> <span>Dashboard</span>
          </button>
          <button
            type="button"
            className={adminTab === "salons" ? "nalia-tab-active" : ""}
            onClick={() => setAdminTab("salons")}
          >
            <Store size={17} aria-hidden="true" /> <span>Salons</span>
            {dashboardStats.pendingCount > 0 && (
              <span className="nalia-tab-count nalia-tabular">{dashboardStats.pendingCount}</span>
            )}
          </button>
          <button
            type="button"
            className={adminTab === "bookings" ? "nalia-tab-active" : ""}
            onClick={() => setAdminTab("bookings")}
          >
            <CalendarDays size={17} aria-hidden="true" /> <span>Réservations</span>
            {confirmedBookingsCount > 0 && (
              <span className="nalia-tab-count nalia-tabular">{confirmedBookingsCount}</span>
            )}
          </button>
          <button
            type="button"
            className={adminTab === "payments" ? "nalia-tab-active" : ""}
            onClick={() => setAdminTab("payments")}
          >
            <CreditCard size={17} aria-hidden="true" /> <span>Paiements</span>
            {pendingPaymentsCount > 0 && (
              <span className="nalia-tab-count nalia-tabular">{pendingPaymentsCount}</span>
            )}
          </button>
          <button
            type="button"
            className={adminTab === "accounts" ? "nalia-tab-active" : ""}
            onClick={() => setAdminTab("accounts")}
          >
            <UserPlus size={17} aria-hidden="true" /> <span>Comptes</span>
            {pendingAccountsCount > 0 && (
              <span className="nalia-tab-count nalia-tabular">{pendingAccountsCount}</span>
            )}
          </button>
          <button
            type="button"
            className={adminTab === "notifications" ? "nalia-tab-active" : ""}
            onClick={() => setAdminTab("notifications")}
          >
            <Bell size={17} aria-hidden="true" /> <span>Alertes</span>
          </button>
        </nav>

        {/* A1. Dashboard */}
        {adminTab === "dashboard" && (
          <section aria-label="Tableau de bord administrateur">
            <div className="admin-heading" style={{ marginTop: 20 }}>
              <span className="eyebrow">A1 · Revenus &amp; demandes</span>
              <h1>Vue d’ensemble <em>de la plateforme.</em></h1>
              <p>Tous les chiffres financiers sont calculés à partir des paiements validés.</p>
            </div>

            <div className="admin-stats admin-stats-wide">
              <div>
                <span>Revenu du mois</span>
                <b className="nalia-tabular">{formatMoney(dashboardStats.monthlyRevenue)}</b>
                <ArrowRight size={18} aria-hidden="true" />
              </div>
              <div>
                <span>Demandes à valider</span>
                <b className="nalia-tabular">{dashboardStats.pendingCount}</b>
                <Clock3 size={18} aria-hidden="true" />
              </div>
              <div>
                <span>Salons validés</span>
                <b className="nalia-tabular">{dashboardStats.approvedCount}</b>
                <BadgeCheck size={18} aria-hidden="true" />
              </div>
              <div>
                <span>Réservations totales</span>
                <b className="nalia-tabular">{dashboardStats.totalBookings}</b>
                <CalendarDays size={18} aria-hidden="true" />
              </div>
              <div>
                <span>Taux de présence</span>
                <b className="nalia-tabular">{dashboardStats.attendanceRate} %</b>
                <Check size={18} aria-hidden="true" />
              </div>
              <div>
                <span>Clientes uniques</span>
                <b className="nalia-tabular">{dashboardStats.uniqueClients}</b>
                <Users size={18} aria-hidden="true" />
              </div>
            </div>

            <div className="admin-comm-grid">
              <div className="panel data-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">Abonnements validés (serveur)</span>
                    <h2>Courbe sur 6 mois</h2>
                  </div>
                  <span className="small-muted nalia-tabular">
                    {dashboardStats.validatedCount} paiement{dashboardStats.validatedCount > 1 ? "s" : ""}
                  </span>
                </div>
                <div style={{ width: "100%", height: 240, marginTop: 12 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dashboardStats.sixMonthSeries} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EADDD6" />
                      <XAxis dataKey="month" tick={{ fill: "#6F5A52", fontSize: 12 }} />
                      <YAxis tick={{ fill: "#6F5A52", fontSize: 11 }} tickFormatter={v => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                      <Tooltip formatter={val => [formatMoney(Number(Array.isArray(val) ? val[0] : (val ?? 0))), "Revenu validé"]} />
                      <Area type="monotone" dataKey="revenue" stroke="#2B2220" fill="#F3DCD3" strokeWidth={2.5} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="panel data-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">À traiter</span>
                    <h2>Demandes à valider</h2>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary button-small nalia-touch-btn"
                    onClick={() => {
                      setStatusFilter("pending");
                      setAdminTab("salons");
                    }}
                  >
                    Tout voir
                  </button>
                </div>
                {dashboardStats.pendingSalons.length === 0 ? (
                  <p className="notif-empty">Aucune demande en attente de validation.</p>
                ) : (
                  <div className="reminder-list">
                    {dashboardStats.pendingSalons.slice(0, 5).map(salon => (
                      <div className="reminder-row" key={salon.id}>
                        <div>
                          <b>{salon.name} ({salon.code})</b>
                          <small>
                            {salon.city} · Essai 1 mois gratuit · Demandé : {PLAN_DETAILS[salon.plan].name} ({formatMoney(PLAN_DETAILS[salon.plan].price)})
                          </small>
                        </div>
                        <div className="reminder-actions">
                          <button type="button" className="approve-btn" onClick={() => decide(salon.id, "approved")}>
                            <Check size={14} aria-hidden="true" /> Valider
                          </button>
                          <button type="button" className="reject-btn" onClick={() => decide(salon.id, "rejected")}>
                            <X size={14} aria-hidden="true" /> Refuser
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="admin-comm-grid" style={{ marginTop: 18 }}>
              <div className="panel data-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">Répartition</span>
                    <h2>Salons par formule</h2>
                  </div>
                  <span className="small-muted nalia-tabular">Total validé : {formatMoney(dashboardStats.totalValidatedRevenue)}</span>
                </div>
                <div className="nalia-plan-bars">
                  {[
                    { label: "Mensuel (5 gérantes)", count: dashboardStats.monthlyCount },
                    { label: "Annuel (10 gérantes)", count: dashboardStats.annualCount },
                    { label: "Essai 1 mois gratuit", count: dashboardStats.freeCount },
                  ].map(item => {
                    const total = Math.max(1, dashboardStats.approvedCount);
                    const pct = Math.round((item.count / total) * 100);
                    return (
                      <div key={item.label} className="nalia-plan-bar-row">
                        <div className="nalia-plan-bar-head">
                          <span>{item.label}</span>
                          <b className="nalia-tabular">{item.count} ({pct} %)</b>
                        </div>
                        <div className="nalia-plan-bar-track">
                          <div className="nalia-plan-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel data-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">Activité réelle</span>
                    <h2>Top salons</h2>
                  </div>
                  <button
                    type="button"
                    className="button button-secondary button-small nalia-touch-btn"
                    onClick={() => setAdminTab("bookings")}
                  >
                    Voir les RDV
                  </button>
                </div>
                {dashboardStats.topSalons.length === 0 ? (
                  <p className="notif-empty">Aucune réservation enregistrée sur le serveur pour le moment.</p>
                ) : (
                  <div>
                    {dashboardStats.topSalons.map(item => (
                      <div className="admin-top-salon-row" key={item.code}>
                        <div>
                          <b>{item.name}</b>
                          <small style={{ display: "block", color: "#6b5e63" }}>
                            {item.code} · {item.bookings} RDV actif{item.bookings > 1 ? "s" : ""}
                          </small>
                        </div>
                        <strong className="nalia-tabular" style={{ color: "var(--plum)" }}>
                          {formatMoney(item.revenueXof)}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {/* A2. Salons et abonnements */}
        {adminTab === "salons" && (
          <section aria-label="Salons et abonnements">
            <div className="admin-heading" style={{ marginTop: 20 }}>
              <span className="eyebrow">A2 · Salons et abonnements</span>
              <h1>Validation &amp; <em>échéances.</em></h1>
              <p>Publiez les salons validés et suivez la date d’expiration de chaque abonnement.</p>
            </div>

            <div className="panel data-panel" style={{ marginBottom: 16 }}>
              <div className="smart-search-input">
                <Search size={18} aria-hidden="true" />
                <input
                  aria-label="Rechercher un salon"
                  placeholder="Nom, ville, code ou téléphone"
                  value={salonQuery}
                  onChange={e => setSalonQuery(e.target.value)}
                />
              </div>
              <div className="public-gallery-filters" style={{ marginTop: 12, marginBottom: 0 }}>
                {(["all", "pending", "approved", "suspended", "rejected"] as StatusFilter[]).map(st => (
                  <button
                    key={st}
                    type="button"
                    className={statusFilter === st ? "gallery-filter-active" : ""}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st === "all" ? "Tous" : statusLabel(st)}
                  </button>
                ))}
              </div>
            </div>

            {filteredSalons.length ? (
              <div className="application-list">
                {filteredSalons.map(salon => {
                  const subState = computeSubscriptionState({
                    plan: salon.plan,
                    createdAt: salon.submittedAt,
                    subscriptionExpiresAt: salon.subscriptionExpiresAt,
                  });
                  const isPlanLocked =
                    salon.plan !== "free" &&
                    (salon.canAdminChangePlan === false || !subState.canAdminChangePlan);
                  const isExpired =
                    salon.subscriptionExpired === true || subState.subscriptionExpired;
                  const pendingRequested =
                    salon.plan === "free" &&
                    salon.requestedPlan &&
                    salon.requestedPlan !== "free"
                      ? salon.requestedPlan
                      : null;

                  return (
                  <article className="application-card" key={salon.id}>
                    <div className="application-date">
                      {formatDate(salon.submittedAt)}
                      <span className="nalia-tabular">
                        {salon.plan === "free"
                          ? `Essai 1 mois gratuit${typeof salon.trialDaysRemaining === "number" ? ` · ${salon.trialDaysRemaining} j restants` : ""}`
                          : `${PLAN_DETAILS[salon.plan].name} · ${formatMoney(PLAN_DETAILS[salon.plan].price)}${PLAN_DETAILS[salon.plan].period}`}
                      </span>
                      {pendingRequested && (
                        <small className="admin-lock-note" style={{ color: "#7f5539", borderColor: "rgba(181,132,99,0.45)", background: "rgba(255,247,238,0.9)" }}>
                          Pack demandé : {PLAN_DETAILS[pendingRequested].name}
                        </small>
                      )}
                      {salon.plan === "free" && salon.trialEndsAt && (
                        <small className="nalia-meta-line" style={{ margin: "4px 0 0" }}>
                          {isExpired ? "Essai expiré le" : "Fin essai :"} {formatDate(salon.trialEndsAt)}
                        </small>
                      )}
                      {salon.plan !== "free" && (salon.subscriptionExpiresAt || subState.subscriptionExpiresAt) && (
                        <small className="nalia-meta-line" style={{ margin: "4px 0 0" }}>
                          {isExpired ? "Expiré le" : "Expire le"} {formatSubscriptionDateFr(salon.subscriptionExpiresAt || subState.subscriptionExpiresAt)}
                        </small>
                      )}
                    </div>
                    <div className="application-info">
                      <span className="application-monogram" aria-hidden="true">{salon.name.slice(0, 1)}</span>
                      <div>
                        <h3>{salon.name}</h3>
                        <p><MapPin size={14} aria-hidden="true" /> {salon.address} · {salon.city}</p>
                        <small className="nalia-tabular">{salon.phone}</small>
                      </div>
                    </div>
                    <div className="application-code">
                      <span>{isExpired ? "Expiré" : statusLabel(salon.status)}</span>
                      <b className="nalia-tabular">{salon.code}</b>
                    </div>
                    <div className="application-actions" style={{ flexWrap: "wrap" }}>
                      {isPlanLocked ? (
                        <span className="admin-lock-note">
                          <Lock size={13} aria-hidden="true" />
                          Pack actif jusqu’au {formatSubscriptionDateFr(salon.subscriptionExpiresAt || subState.subscriptionExpiresAt)} — changement verrouillé
                        </span>
                      ) : (
                        <>
                          {(salon.plan !== "monthly" || isExpired) && (
                            <button
                              type="button"
                              className="approve-btn"
                              onClick={() => void activateSalonPlan(salon.id, salon.dbId, salon.name, "monthly")}
                            >
                              <Check size={14} aria-hidden="true" /> {salon.plan === "monthly" && isExpired ? "Renouveler Mensuel" : "Activer Mensuel"}
                            </button>
                          )}
                          {(salon.plan !== "annual" || isExpired) && (
                            <button
                              type="button"
                              className="approve-btn"
                              onClick={() => void activateSalonPlan(salon.id, salon.dbId, salon.name, "annual")}
                            >
                              <Check size={14} aria-hidden="true" /> {salon.plan === "annual" && isExpired ? "Renouveler Annuel" : "Activer Annuel"}
                            </button>
                          )}
                          {salon.plan !== "free" && isExpired && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              onClick={() => void activateSalonPlan(salon.id, salon.dbId, salon.name, "free")}
                            >
                              Essai 1 mois
                            </button>
                          )}
                        </>
                      )}
                      {salon.status !== "approved" && (
                        <button type="button" className="approve-btn" onClick={() => decide(salon.id, "approved")}>
                          <Check size={15} aria-hidden="true" /> Réactiver
                        </button>
                      )}
                      {salon.status === "approved" && (
                        <button type="button" className="reject-btn" onClick={() => decide(salon.id, "suspended")}>
                          <ShieldAlert size={14} aria-hidden="true" /> Suspendre
                        </button>
                      )}
                      {salon.status === "pending" && (
                        <button type="button" className="reject-btn" onClick={() => decide(salon.id, "rejected")}>
                          <X size={15} aria-hidden="true" /> Refuser
                        </button>
                      )}
                    </div>
                  </article>
                  );
                })}
              </div>
            ) : (
              <div className="admin-empty"><p>Aucun salon ne correspond à ce filtre.</p></div>
            )}
          </section>
        )}

        {/* Réservations globales (Supabase) */}
        {adminTab === "bookings" && (
          <section aria-label="Toutes les réservations de la plateforme">
            <div className="admin-heading" style={{ marginTop: 20 }}>
              <span className="eyebrow">Supervision · Réservations</span>
              <h1>Tous les <em>rendez-vous.</em></h1>
              <p>Vue en temps réel de toutes les réservations enregistrées sur Supabase.</p>
            </div>

            <div className="admin-kpi-strip-3">
              <div className="admin-kpi-mini">
                <span>Total filtré</span>
                <b className="nalia-tabular">{filteredBookings.length} RDV</b>
                <small>Sur {serverBookings.length} au total</small>
              </div>
              <div className="admin-kpi-mini">
                <span>Pointés (présents)</span>
                <b className="nalia-tabular">{dashboardStats.checkedInCount}</b>
                <small>Taux de présence : {dashboardStats.attendanceRate} %</small>
              </div>
              <div className="admin-kpi-mini">
                <span>Volume prestations filtré</span>
                <b className="nalia-tabular">{formatMoney(filteredBookingsTotalXof)}</b>
                <small>Hors rendez-vous annulés</small>
              </div>
            </div>

            {bookingsError && (
              <div className="admin-mfa-alert admin-mfa-error" role="alert" style={{ marginBottom: 16 }}>
                <ShieldAlert size={15} aria-hidden="true" />
                <span>{bookingsError}</span>
              </div>
            )}

            <div className="panel data-panel" style={{ marginBottom: 16 }}>
              <div className="smart-search-input">
                <Search size={18} aria-hidden="true" />
                <input
                  aria-label="Rechercher une réservation"
                  placeholder="Référence, cliente, téléphone, salon ou prestation"
                  value={bookingQuery}
                  onChange={e => setBookingQuery(e.target.value)}
                />
              </div>
              <div className="admin-filter-controls">
                <div className="public-gallery-filters" style={{ margin: 0 }}>
                  {(
                    [
                      ["all", "Tous"],
                      ["confirmed", "Confirmés"],
                      ["checked_in", "Pointés"],
                      ["cancelled", "Annulés"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={bookingStatusFilter === val ? "gallery-filter-active" : ""}
                      onClick={() => setBookingStatusFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Filtrer par salon"
                  value={bookingSalonFilter}
                  onChange={e => setBookingSalonFilter(e.target.value)}
                >
                  <option value="all">Tous les salons</option>
                  {bookingSalonOptions.map(s => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="panel data-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">Base serveur</span>
                  <h2>Liste des réservations</h2>
                </div>
                <span className="small-muted nalia-tabular">{filteredBookings.length}</span>
              </div>
              {bookingsLoading ? (
                <p className="notif-empty">Chargement des réservations…</p>
              ) : filteredBookings.length === 0 ? (
                <p className="notif-empty">Aucune réservation ne correspond à vos filtres.</p>
              ) : (
                <div className="reminder-list">
                  {filteredBookings.map(b => {
                    const waUrl = getWhatsAppUrl({
                      clientName: b.clientName,
                      clientPhone: b.clientPhone,
                      salonName: b.salonName,
                      serviceName: b.serviceName,
                      date: b.date,
                      time: b.time,
                      id: b.reference,
                    });
                    const badgeClass =
                      b.status === "checked_in"
                        ? "badge-checked"
                        : b.status === "cancelled"
                          ? "badge-cancelled"
                          : "badge-confirmed";
                    const badgeLabel =
                      b.status === "checked_in"
                        ? "Pointé"
                        : b.status === "cancelled"
                          ? "Annulé"
                          : "Confirmé";
                    return (
                      <div className="reminder-row" key={b.reference}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <b>{b.clientName}</b>
                            <span className={`admin-account-badge ${badgeClass}`}>{badgeLabel}</span>
                            <span className="small-muted nalia-tabular">{b.reference}</span>
                          </div>
                          <small>
                            {b.salonName} ({b.salonCode}) · {b.serviceName} · <b className="nalia-tabular">{formatMoney(b.priceXof)}</b>
                          </small>
                          <small className="small-muted">
                            {formatDate(b.date)} à {b.time} · {b.clientPhone || "—"}
                          </small>
                        </div>
                        <div className="reminder-actions">
                          {waUrl && (
                            <a
                              className="button button-whatsapp button-small"
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              WhatsApp
                            </a>
                          )}
                          {b.status === "confirmed" && (
                            <>
                              <button
                                type="button"
                                className="approve-btn"
                                onClick={() => void handleUpdateBookingStatus(b.reference, "checked_in")}
                              >
                                <Check size={14} aria-hidden="true" /> Pointer
                              </button>
                              <button
                                type="button"
                                className="reject-btn"
                                onClick={() => void handleUpdateBookingStatus(b.reference, "cancelled")}
                              >
                                <X size={14} aria-hidden="true" /> Annuler
                              </button>
                            </>
                          )}
                          {b.status !== "confirmed" && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              onClick={() => void handleUpdateBookingStatus(b.reference, "confirmed")}
                            >
                              <RotateCcw size={13} aria-hidden="true" /> Rétablir
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Paiements abonnements (Supabase) */}
        {adminTab === "payments" && (
          <section aria-label="Suivi des paiements abonnements">
            <div className="admin-heading" style={{ marginTop: 20 }}>
              <span className="eyebrow">Supervision · Paiements</span>
              <h1>Abonnements &amp; <em>validations.</em></h1>
              <p>Historique serveur des souscriptions payantes (Mensuel et Annuel) issu de Supabase.</p>
            </div>

            <div className="admin-kpi-strip-3">
              <div className="admin-kpi-mini">
                <span>Total validé</span>
                <b className="nalia-tabular">{formatMoney(dashboardStats.totalValidatedRevenue)}</b>
                <small>{dashboardStats.validatedCount} abonnement{dashboardStats.validatedCount > 1 ? "s" : ""} actif{dashboardStats.validatedCount > 1 ? "s" : ""}</small>
              </div>
              <div className="admin-kpi-mini">
                <span>En attente de validation</span>
                <b className="nalia-tabular">{formatMoney(dashboardStats.pendingRevenue)}</b>
                <small>{dashboardStats.pendingPaymentsCount} demande{dashboardStats.pendingPaymentsCount > 1 ? "s" : ""} (essai 1 mois gratuit)</small>
              </div>
              <div className="admin-kpi-mini">
                <span>Refusés / suspendus</span>
                <b className="nalia-tabular">{formatMoney(dashboardStats.failedRevenue)}</b>
                <small>{dashboardStats.failedPaymentsCount} dossier{dashboardStats.failedPaymentsCount > 1 ? "s" : ""}</small>
              </div>
            </div>

            {paymentsError && (
              <div className="admin-mfa-alert admin-mfa-error" role="alert" style={{ marginBottom: 16 }}>
                <ShieldAlert size={15} aria-hidden="true" />
                <span>{paymentsError}</span>
              </div>
            )}

            <div className="panel data-panel" style={{ marginBottom: 16 }}>
              <div className="smart-search-input">
                <Search size={18} aria-hidden="true" />
                <input
                  aria-label="Rechercher un paiement"
                  placeholder="Nom du salon, code, ville ou téléphone"
                  value={paymentQuery}
                  onChange={e => setPaymentQuery(e.target.value)}
                />
              </div>
              <div className="public-gallery-filters" style={{ marginTop: 12, marginBottom: 0 }}>
                {(
                  [
                    ["all", "Tous"],
                    ["validated", "Validés"],
                    ["pending", "En attente"],
                    ["failed", "Refusés / suspendus"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    className={paymentStatusFilter === val ? "gallery-filter-active" : ""}
                    onClick={() => setPaymentStatusFilter(val)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="panel data-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">Base serveur</span>
                  <h2>Abonnements payants</h2>
                </div>
                <span className="small-muted nalia-tabular">{filteredPayments.length}</span>
              </div>
              {paymentsLoading ? (
                <p className="notif-empty">Chargement des paiements…</p>
              ) : filteredPayments.length === 0 ? (
                <p className="notif-empty">Aucun abonnement payant ne correspond à ce filtre.</p>
              ) : (
                <div className="reminder-list">
                  {filteredPayments.map(p => {
                    const badgeClass =
                      p.status === "validated"
                        ? "badge-active"
                        : p.status === "pending"
                          ? "badge-pending"
                          : "badge-rejected";
                    const badgeLabel =
                      p.status === "validated"
                        ? "Paiement validé"
                        : p.status === "pending"
                          ? "En attente (essai 1 mois)"
                          : p.salonStatus === "suspended"
                            ? "Suspendu"
                            : "Refusé";
                    return (
                      <div className="reminder-row" key={p.id}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <b>{p.salonName}</b>
                            <span className={`admin-account-badge ${badgeClass}`}>{badgeLabel}</span>
                            <span className="small-muted nalia-tabular">{p.salonCode}</span>
                          </div>
                          <small>
                            Forfait {PLAN_DETAILS[p.plan].name} · <b className="nalia-tabular">{formatMoney(p.amountXof)}</b>{PLAN_DETAILS[p.plan].period}
                          </small>
                          <small className="small-muted">
                            {p.salonCity} · {p.salonPhone || "—"} · {p.status === "validated" ? `Validé le ${formatDate(p.paidAt)}` : `Demandé le ${formatDate(p.submittedAt)}`}
                          </small>
                        </div>
                        <div className="reminder-actions" style={{ flexWrap: "wrap" }}>
                          {p.salonStatus !== "approved" && (
                            <button
                              type="button"
                              className="approve-btn"
                              onClick={() => void decideBySalonDbId(p.salonId, p.salonName, "approved")}
                            >
                              <Check size={14} aria-hidden="true" /> Valider le paiement
                            </button>
                          )}
                          {(() => {
                            const matchedSalon = data.salons.find(
                              s => s.dbId === p.salonId || s.code.toUpperCase() === p.salonCode.toUpperCase(),
                            );
                            const locked =
                              matchedSalon != null &&
                              matchedSalon.plan !== "free" &&
                              matchedSalon.canAdminChangePlan === false;
                            if (locked) {
                              return (
                                <span className="admin-lock-note">
                                  <Lock size={13} aria-hidden="true" />
                                  Pack actif jusqu’au {formatSubscriptionDateFr(matchedSalon.subscriptionExpiresAt)}
                                </span>
                              );
                            }
                            return (
                              <>
                                {p.plan !== "annual" && (
                                  <button
                                    type="button"
                                    className="button button-secondary button-small"
                                    onClick={() => void activateSalonPlan(`salon-${p.salonId}`, p.salonId, p.salonName, "annual")}
                                  >
                                    Passer Annuel
                                  </button>
                                )}
                                {p.plan !== "monthly" && (
                                  <button
                                    type="button"
                                    className="button button-secondary button-small"
                                    onClick={() => void activateSalonPlan(`salon-${p.salonId}`, p.salonId, p.salonName, "monthly")}
                                  >
                                    Passer Mensuel
                                  </button>
                                )}
                              </>
                            );
                          })()}
                          {p.salonStatus === "approved" && (
                            <button
                              type="button"
                              className="reject-btn"
                              onClick={() => void decideBySalonDbId(p.salonId, p.salonName, "suspended")}
                            >
                              <Ban size={14} aria-hidden="true" /> Suspendre
                            </button>
                          )}
                          {p.salonStatus === "pending" && (
                            <button
                              type="button"
                              className="reject-btn"
                              onClick={() => void decideBySalonDbId(p.salonId, p.salonName, "rejected")}
                            >
                              <X size={14} aria-hidden="true" /> Refuser
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="panel data-panel" style={{ marginTop: 18 }}>
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">Activer un pack vendeur</span>
                  <h2>Salons en essai (1 mois gratuit)</h2>
                </div>
                <span className="small-muted nalia-tabular">
                  {data.salons.filter(s => s.plan === "free" && s.status === "approved").length}
                </span>
              </div>
              {data.salons.filter(s => s.plan === "free" && s.status === "approved").length === 0 ? (
                <p className="notif-empty">Aucun salon en essai 1 mois gratuit actuellement.</p>
              ) : (
                <div className="reminder-list">
                  {data.salons
                    .filter(s => s.plan === "free" && s.status === "approved")
                    .map(s => (
                      <div className="reminder-row" key={s.id}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <b>{s.name}</b>
                            <span className="admin-account-badge badge-pending">Essai 1 mois gratuit</span>
                            <span className="small-muted nalia-tabular">{s.code}</span>
                          </div>
                          <small className="small-muted">
                            {s.city} · {s.phone || "—"}
                            {typeof s.trialDaysRemaining === "number" ? ` · ${s.trialDaysRemaining} j restants` : ""}
                            {s.trialEndsAt ? ` · Fin le ${formatDate(s.trialEndsAt)}` : ""}
                          </small>
                        </div>
                        <div className="reminder-actions" style={{ flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="approve-btn"
                            onClick={() => void activateSalonPlan(s.id, s.dbId, s.name, "monthly")}
                          >
                            <Check size={14} aria-hidden="true" /> Activer Mensuel (4 900)
                          </button>
                          <button
                            type="button"
                            className="approve-btn"
                            onClick={() => void activateSalonPlan(s.id, s.dbId, s.name, "annual")}
                          >
                            <Check size={14} aria-hidden="true" /> Activer Annuel (39 900)
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* A3. Push et rappels */}
        {adminTab === "notifications" && (
          <section aria-label="Notifications push et rappels">
            <div className="admin-heading" style={{ marginTop: 20 }}>
              <span className="eyebrow">A3 · Push et rappels</span>
              <h1>Messages &amp; <em>rappels automatiques.</em></h1>
              <p>Prévisualisez votre alerte, envoyez-la à la bonne cible et réglez les rappels avant RDV.</p>
            </div>

            <div className="admin-comm-grid">
              <div className="panel data-panel">
                <div className="panel-heading">
                  <div><span className="eyebrow">Nouveau message</span><h2>Envoyer une notification</h2></div>
                  <Bell size={18} aria-hidden="true" />
                </div>
                {sendError && (
                  <div className="admin-mfa-alert admin-mfa-error" role="alert" style={{ marginTop: 12 }}>
                    <ShieldAlert size={15} aria-hidden="true" />
                    <span>{sendError}</span>
                  </div>
                )}
                <div className="stacked-form" style={{ marginTop: 12 }}>
                  <span className="eyebrow">Modèles rapides (1 clic)</span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      onClick={() => {
                        setNotifAudience("salons");
                        setNotifTitle("Rappel : abonnement NALIA");
                        setNotifBody("Pensez à renouveler votre abonnement (4 900 FCFA/mois ou 39 900 FCFA/an) pour garder vos réservations ouvertes. Lien de paiement disponible dans votre espace salon.");
                      }}
                    >
                      Paiement abonnement
                    </button>
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      onClick={() => {
                        setNotifAudience("all");
                        setNotifTitle("Nouveauté sur NALIA");
                        setNotifBody("Découvrez nos dernières améliorations pour réserver encore plus vite et suivre vos rendez-vous depuis votre téléphone.");
                      }}
                    >
                      Annonce plateforme
                    </button>
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      onClick={() => {
                        setNotifAudience("clients");
                        setNotifTitle("Vos prochains rendez-vous");
                        setNotifBody("Pensez à consulter votre ticket QR dans l’onglet Mon ticket avant votre passage au salon.");
                      }}
                    >
                      Message clientes
                    </button>
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      onClick={() => {
                        setNotifAudience("salons");
                        setNotifTitle("Votre salon est validé !");
                        setNotifBody("Félicitations, votre salon est désormais visible sur NALIA. Partagez votre QR code avec vos clientes dès aujourd’hui.");
                      }}
                    >
                      Validation salon
                    </button>
                  </div>
                </div>
                <form className="stacked-form" onSubmit={broadcast} style={{ marginTop: 14 }}>
                  <label>Cible
                    <select value={notifAudience} onChange={e => setNotifAudience(e.target.value as typeof notifAudience)}>
                      <option value="all">Tous (salons et clientes)</option>
                      <option value="salons">Toutes les gérantes</option>
                      <option value="clients">Toutes les clientes</option>
                      <option value="salon">Un salon précis</option>
                    </select>
                  </label>
                  {notifAudience === "salon" && (
                    <label>Salon cible
                      <select value={notifSalonCode} onChange={e => setNotifSalonCode(e.target.value)}>
                        {data.salons.map(s => <option key={s.id} value={s.code}>{s.name} ({s.code})</option>)}
                      </select>
                    </label>
                  )}
                  <label>Titre<input required value={notifTitle} onChange={e => setNotifTitle(e.target.value)} placeholder="Ex. Nouveaux créneaux disponibles" /></label>
                  <label>Message<textarea required rows={3} value={notifBody} onChange={e => setNotifBody(e.target.value)} placeholder="Rédigez un message clair et court…" /></label>

                  <div className="nalia-push-preview" aria-label="Aperçu sur téléphone">
                    <span className="eyebrow">Aperçu</span>
                    <div className="nalia-push-preview-card">
                      <img src="/brand/nalia-app-icon.png" alt="" />
                      <div>
                        <b>{notifTitle.trim() || "Titre de la notification"}</b>
                        <p>{notifBody.trim() || "Votre message s’affichera ainsi sur l’écran du téléphone."}</p>
                      </div>
                    </div>
                  </div>

                  <button className="button button-primary nalia-touch-btn" type="submit">
                    <Send size={16} aria-hidden="true" /> Envoyer
                  </button>
                </form>
              </div>

              <div className="panel data-panel">
                <div className="panel-heading">
                  <div><span className="eyebrow">Automatisation</span><h2>Rappels automatiques</h2></div>
                  <Clock3 size={18} aria-hidden="true" />
                </div>
                <div className="stacked-form" style={{ marginTop: 12 }}>
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={data.reminderSettings.autoEnabled}
                      onChange={e => updateReminderSettings({ autoEnabled: e.target.checked })}
                    />
                    <span>Activer les rappels automatiques avant chaque RDV</span>
                  </label>
                  <div className="form-row">
                    <label>Délai d’envoi
                      <select
                        value={
                          data.reminderSettings.minutesBefore ??
                          Math.max(15, Math.round((data.reminderSettings.hoursBefore || 0.5) * 60))
                        }
                        onChange={e => {
                          const mins = Number(e.target.value);
                          updateReminderSettings({ minutesBefore: mins, hoursBefore: mins / 60 });
                        }}
                      >
                        <option value={15}>15 minutes avant</option>
                        <option value={30}>30 minutes avant (recommandé)</option>
                        <option value={60}>1 heure avant</option>
                        <option value={120}>2 heures avant</option>
                        <option value={360}>6 heures avant</option>
                        <option value={1440}>24 heures avant</option>
                      </select>
                    </label>
                    <label>Canal
                      <select
                        value={data.reminderSettings.channel}
                        onChange={e => updateReminderSettings({ channel: e.target.value as "push" | "whatsapp" | "both" })}
                      >
                        <option value="both">Push &amp; WhatsApp</option>
                        <option value="push">Push temps réel uniquement</option>
                        <option value="whatsapp">WhatsApp uniquement</option>
                      </select>
                    </label>
                  </div>

                  <div className="nalia-reminder-mode-banner is-auto" role="status">
                    <ShieldCheck size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      Rappels temps réel automatiques sur l’application et l’appareil selon le délai choisi. Pour WhatsApp, aucune API n’est nécessaire : le salon envoie le message prérempli en 1 clic avec le bouton <b>WhatsApp</b>.
                    </span>
                  </div>
                </div>

                {scheduledReminders.length > 0 && (
                  <>
                    <h3 style={{ margin: "20px 0 10px", fontSize: 16, color: "var(--plum)" }}>File des rappels programmés (serveur)</h3>
                    <div className="reminder-list">
                      {scheduledReminders.slice(0, 8).map(item => {
                        const chipClass =
                          item.status === "sent_both" || item.status === "sent_whatsapp" || item.status === "sent_push"
                            ? "is-sent"
                            : item.status === "pending_manual"
                              ? "is-manual"
                              : item.status === "failed"
                                ? "is-failed"
                                : "is-scheduled";
                        const chipLabel =
                          item.status === "sent_both"
                            ? "Push & WhatsApp envoyé"
                            : item.status === "sent_whatsapp"
                              ? "WhatsApp envoyé"
                              : item.status === "sent_push"
                                ? "Push envoyé"
                                : item.status === "pending_manual"
                                  ? "Bouton WhatsApp prêt"
                                  : item.status === "failed"
                                    ? "Échec envoi"
                                    : item.status === "cancelled"
                                      ? "Annulé"
                                      : `Programmé (${item.minutesBefore} min avant)`;
                        return (
                          <div className="reminder-row" key={item.reference}>
                            <div>
                              <b>{item.clientName} · {item.salonName}</b>
                              <small>{item.serviceName} · réf. {item.reference}</small>
                              <span className={`nalia-reminder-chip ${chipClass}`}>{chipLabel}</span>
                            </div>
                            <div className="reminder-actions">
                              {item.status !== "cancelled" && (
                                <button
                                  type="button"
                                  className="button button-secondary button-small"
                                  onClick={() => void sendScheduledReminderNow(item.reference)}
                                >
                                  <Bell size={13} aria-hidden="true" /> Envoyer
                                </button>
                              )}
                              {item.whatsappUrl && (
                                <a
                                  className="button button-whatsapp button-small"
                                  href={item.whatsappUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  WhatsApp
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                <h3 style={{ margin: "20px 0 10px", fontSize: 16, color: "var(--plum)" }}>RDV à rappeler</h3>
                <div className="reminder-list">
                  {upcomingBookings.length === 0 ? (
                    <p className="notif-empty">Aucun rendez-vous confirmé à rappeler.</p>
                  ) : (
                    upcomingBookings.slice(0, 6).map(b => {
                      const waUrl = getWhatsAppUrl(b);
                      return (
                        <div className="reminder-row" key={b.id}>
                          <div>
                            <b>{b.clientName} · {b.salonName}</b>
                            <small>{b.serviceName} · {formatDate(b.date)} à {b.time}</small>
                            {b.remindedAt && <small className="nalia-status-text" style={{ marginTop: 4 }}>Rappel envoyé</small>}
                          </div>
                          <div className="reminder-actions">
                            <button type="button" className="button button-secondary button-small" onClick={() => void sendBookingReminder(b.id)}>
                              <Bell size={13} aria-hidden="true" /> Rappel
                            </button>
                            {waUrl && (
                              <a
                                className="button button-whatsapp button-small"
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                WhatsApp
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="panel data-panel" style={{ marginTop: 18 }}>
              <div className="panel-heading">
                <div><span className="eyebrow">Journal</span><h2>Historique des notifications</h2></div>
                <span className="small-muted nalia-tabular">{data.notifications.length}</span>
              </div>
              {data.notifications.length === 0 ? (
                <p className="notif-empty">Aucune notification envoyée pour le moment.</p>
              ) : (
                <div className="reminder-list">
                  {data.notifications.slice(0, 15).map(n => (
                    <div className="reminder-row" key={n.id}>
                      <div>
                        <b>{n.title}</b>
                        <small>{n.body}</small>
                        <small className="small-muted">
                          Cible : {n.audience === "all" ? "Tous" : n.audience === "salons" ? "Salons" : n.audience === "clients" ? "Clientes" : n.salonCode || "Salon"} · {formatDate(n.createdAt)}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Comptes utilisateurs & salons (Super Admin) */}
        {adminTab === "accounts" && (
          <section aria-label="Gestion des comptes utilisateurs et salons">
            <div className="admin-heading" style={{ marginTop: 20 }}>
              <span className="eyebrow">Super Admin · Comptes</span>
              <h1>Créer &amp; gérer <em>les comptes.</em></h1>
              <p>Créez directement des comptes cliente ou salon avec leur code PIN à 6 chiffres.</p>
            </div>

            {accountsError && (
              <div className="admin-mfa-alert admin-mfa-error" role="alert" style={{ marginBottom: 16 }}>
                <ShieldAlert size={15} aria-hidden="true" />
                <span>{accountsError}</span>
              </div>
            )}

            {lastResetShare && (
              <div
                role="status"
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "14px 18px",
                  marginBottom: 16,
                  borderRadius: 14,
                  background: "rgba(37, 211, 102, 0.1)",
                  border: "1.5px solid rgba(37, 211, 102, 0.35)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: "block", fontSize: 14.5 }}>
                    Nouveau PIN temporaire prêt pour {lastResetShare.name}
                  </strong>
                  <small style={{ fontSize: 13, opacity: 0.85 }}>
                    Code PIN : <b className="nalia-tabular" style={{ letterSpacing: 2 }}>{lastResetShare.pin}</b>
                    {lastResetShare.phone ? ` · ${lastResetShare.phone}` : ""} · L’utilisateur devra le changer à sa connexion.
                  </small>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {lastResetShare.whatsappUrl && (
                    <a
                      href={lastResetShare.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="button button-primary button-small"
                      style={{ background: "#1e9e52", borderColor: "#1e9e52" }}
                    >
                      <MessageCircle size={15} aria-hidden="true" /> Envoyer sur WhatsApp
                    </a>
                  )}
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => setLastResetShare(null)}
                  >
                    Fermer
                  </button>
                </div>
              </div>
            )}

            <div className="admin-two-col">
              <div className="panel data-panel">
                <div className="panel-heading">
                  <div><span className="eyebrow">Nouveau compte</span><h2>Ajouter un compte</h2></div>
                  <UserPlus size={18} aria-hidden="true" />
                </div>

                <form className="stacked-form" onSubmit={handleCreateAccount}>
                  <div className="auth-channel-toggle" role="tablist" aria-label="Type de compte">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={accType === "user"}
                      className={accType === "user" ? "auth-tab-active" : ""}
                      onClick={() => setAccType("user")}
                    >
                      <Users size={15} aria-hidden="true" /> Utilisateur
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={accType === "salon"}
                      className={accType === "salon" ? "auth-tab-active" : ""}
                      onClick={() => setAccType("salon")}
                    >
                      <Store size={15} aria-hidden="true" /> Salon
                    </button>
                  </div>

                  <label>
                    {accType === "salon" ? "Nom de la gérante / propriétaire" : "Nom complet"}
                    <input
                      required
                      minLength={2}
                      maxLength={120}
                      placeholder={accType === "salon" ? "Ex. Fatou Ndiaye" : "Ex. Awa Diop"}
                      value={accName}
                      onChange={e => setAccName(e.target.value)}
                    />
                  </label>

                  {accType === "salon" && (
                    <>
                      <label>
                        Nom du salon
                        <input
                          required
                          minLength={2}
                          maxLength={160}
                          placeholder="Ex. Maison Beauté Plateau"
                          value={accSalonName}
                          onChange={e => setAccSalonName(e.target.value)}
                        />
                      </label>
                      <div className="form-row">
                        <label>
                          Ville
                          <input
                            required
                            maxLength={100}
                            placeholder="Dakar"
                            value={accCity}
                            onChange={e => setAccCity(e.target.value)}
                          />
                        </label>
                        <label>
                          Formule
                          <select
                            value={accPlan}
                            onChange={e => setAccPlan(e.target.value as "free" | "monthly" | "annual")}
                          >
                            <option value="free">1 mois gratuit (essai)</option>
                            <option value="monthly">Mensuel (4 900 FCFA)</option>
                            <option value="annual">Annuel (39 900 FCFA)</option>
                          </select>
                        </label>
                      </div>
                    </>
                  )}

                  <label>
                    Numéro de téléphone
                    <input
                      required
                      type="tel"
                      placeholder="+221 77 000 00 00"
                      maxLength={24}
                      value={accPhone}
                      onChange={e => setAccPhone(e.target.value)}
                    />
                  </label>

                  <div className="form-row">
                    <label>
                      Code PIN (6 chiffres)
                      <input
                        required
                        type="password"
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        autoComplete="new-password"
                        placeholder="••••••"
                        className="otp-digit-input"
                        value={accPin}
                        onChange={e => setAccPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      />
                    </label>
                    <label>
                      Confirmer le PIN
                      <input
                        required
                        type="password"
                        inputMode="numeric"
                        pattern="\d{6}"
                        maxLength={6}
                        autoComplete="new-password"
                        placeholder="••••••"
                        className="otp-digit-input"
                        value={accPinConfirm}
                        onChange={e => setAccPinConfirm(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    className="button button-primary button-wide nalia-touch-btn"
                    disabled={accBusy || accPin.length !== 6 || accPinConfirm.length !== 6}
                  >
                    <UserPlus size={16} aria-hidden="true" />{" "}
                    {accBusy ? "Création…" : `Créer le compte ${accType === "salon" ? "salon" : "utilisateur"}`}
                  </button>
                </form>
              </div>

              <div className="panel data-panel">
                <div className="panel-heading">
                  <div><span className="eyebrow">Comptes enregistrés</span><h2>Liste des accès</h2></div>
                  <span className="small-muted nalia-tabular">{filteredAccounts.length} / {accounts.length}</span>
                </div>

                <div className="smart-search-input" style={{ marginBottom: 10 }}>
                  <Search size={17} aria-hidden="true" />
                  <input
                    aria-label="Rechercher un compte"
                    placeholder="Nom, téléphone, e-mail ou code salon"
                    value={accountQuery}
                    onChange={e => setAccountQuery(e.target.value)}
                  />
                </div>
                <div className="public-gallery-filters" style={{ marginBottom: 8 }}>
                  {(
                    [
                      ["all", "Tous types"],
                      ["salon", "Salons"],
                      ["user", "Utilisateurs"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={accountTypeFilter === val ? "gallery-filter-active" : ""}
                      onClick={() => setAccountTypeFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="public-gallery-filters" style={{ marginBottom: 14 }}>
                  {(
                    [
                      ["all", "Tous statuts"],
                      ["active", "Actifs"],
                      ["pending_approval", "En attente"],
                      ["rejected", "Bloqués / refusés"],
                      ["pin_reset", "PIN à changer"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={accountStatusFilter === val ? "gallery-filter-active" : ""}
                      onClick={() => setAccountStatusFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {accountsLoading ? (
                  <p className="notif-empty">Chargement des comptes…</p>
                ) : filteredAccounts.length === 0 ? (
                  <p className="notif-empty">
                    {accounts.length === 0
                      ? "Aucun compte enregistré pour le moment."
                      : "Aucun compte ne correspond à votre recherche."}
                  </p>
                ) : (
                  <div className="reminder-list">
                    {filteredAccounts.map(acc => (
                      <div className="reminder-row admin-account-row" key={acc.openId}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <b>{acc.name}</b>
                            <span className={`admin-account-badge ${acc.accountType === "salon" ? "badge-salon" : "badge-user"}`}>
                              {acc.accountType === "salon" ? "Salon" : "Utilisateur"}
                            </span>
                            <span className={`admin-account-badge ${acc.status === "pending_approval" ? "badge-pending" : acc.status === "rejected" ? "badge-rejected" : "badge-active"}`}>
                              {acc.status === "pending_approval" ? "En attente" : acc.status === "rejected" ? "Bloqué / refusé" : "Actif"}
                            </span>
                            {acc.mustChangePin && (
                              <span className="admin-account-badge badge-pending">
                                PIN à changer
                              </span>
                            )}
                          </div>
                          <small>{acc.phone || acc.email || "—"}</small>
                          {acc.salonCode && <small className="small-muted">Code salon : {acc.salonCode}</small>}
                          <small className="small-muted">Créé le {formatDate(acc.createdAt)}</small>

                          {acc.status === "pending_approval" && (
                            <div className="admin-inline-pin-form">
                              <button
                                type="button"
                                className="approve-btn"
                                disabled={accBusy}
                                onClick={() => handleSetAccountStatus(acc.openId, "active", acc.status)}
                              >
                                <Check size={14} aria-hidden="true" /> Valider le compte
                              </button>
                              <button
                                type="button"
                                className="reject-btn"
                                disabled={accBusy}
                                onClick={() => handleSetAccountStatus(acc.openId, "rejected", acc.status)}
                              >
                                <X size={14} aria-hidden="true" /> Refuser
                              </button>
                            </div>
                          )}

                          {resetTarget === acc.openId && (
                            <div className="admin-inline-pin-form">
                              <input
                                type="password"
                                inputMode="numeric"
                                maxLength={6}
                                placeholder="Nouveau PIN (6 chiffres)"
                                value={resetPinValue}
                                onChange={e => setResetPinValue(e.target.value.replace(/\D/g, "").slice(0, 6))}
                              />
                              <button
                                type="button"
                                className="button button-primary button-small"
                                disabled={accBusy || resetPinValue.length !== 6}
                                onClick={() => handleResetPin(acc.openId)}
                              >
                                Valider
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                onClick={() => { setResetTarget(null); setResetPinValue(""); }}
                              >
                                Annuler
                              </button>
                            </div>
                          )}

                          {deleteTarget === acc.openId && (
                            <div className="admin-inline-pin-form">
                              <small>Confirmer la suppression ?</small>
                              <button
                                type="button"
                                className="button nalia-danger-btn button-small"
                                disabled={accBusy}
                                onClick={() => handleDeleteAccount(acc.openId)}
                              >
                                Supprimer
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                onClick={() => setDeleteTarget(null)}
                              >
                                Annuler
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="reminder-actions">
                          {acc.status === "active" && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              disabled={accBusy}
                              onClick={() => handleSetAccountStatus(acc.openId, "rejected", acc.status)}
                              title="Bloquer ce compte"
                            >
                              <Ban size={13} aria-hidden="true" /> Bloquer
                            </button>
                          )}
                          {acc.status === "rejected" && (
                            <button
                              type="button"
                              className="approve-btn"
                              disabled={accBusy}
                              onClick={() => handleSetAccountStatus(acc.openId, "active", acc.status)}
                              title="Réactiver ce compte"
                            >
                              <RotateCcw size={13} aria-hidden="true" /> Réactiver
                            </button>
                          )}
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => { setResetTarget(acc.openId); setDeleteTarget(null); setResetPinValue(""); }}
                            title="Réinitialiser le code PIN"
                          >
                            <KeyRound size={13} aria-hidden="true" /> PIN
                          </button>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => { setDeleteTarget(acc.openId); setResetTarget(null); }}
                            title="Supprimer ce compte"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}

        {sentNotice && <div className="copy-notice" role="status"><Check size={14} aria-hidden="true" /> {sentNotice}</div>}
      </main>
      <Footer />
    </div>
  );
}
