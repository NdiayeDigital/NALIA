import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  CalendarDays,
  Check,
  Clock3,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Store,
  Users,
  X,
} from "lucide-react";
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
import { getAuthToken, setAuthToken } from "@/lib/authToken";
import { formatDate, formatMoney, makeId, PLAN_DETAILS, useDemo, type Salon } from "@/lib/demoStore";
import { showBrowserNotification } from "@/lib/push";
import { trpcClient } from "@/lib/trpcClient";

type AdminTab = "dashboard" | "salons" | "notifications";
type StatusFilter = "all" | Salon["status"];
type AuthPhase = "loading" | "setup" | "password" | "otp" | "unlocked";

type AdminStatus = {
  envPasswordConfigured: boolean;
  ownerEmailConfigured: boolean;
  supabaseConfigured: boolean;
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
  const previousTokenRef = useRef<string | null>(null);
  const [phase, setPhase] = useState<AuthPhase>("loading");
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [adminUser, setAdminUser] = useState<AdminIdentity | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  const restorePreviousToken = useCallback(() => {
    setAuthToken(previousTokenRef.current);
  }, []);

  const lockConsole = useCallback(async (exitHash = false, fullLogout = false) => {
    if (fullLogout) {
      try {
        await trpcClient.auth.logout.mutate();
      } catch {
        // Ignore network errors on logout
      }
      setAuthToken(null);
      previousTokenRef.current = null;
    } else {
      restorePreviousToken();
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
  }, [restorePreviousToken, status?.setupRequired]);

  useEffect(() => {
    previousTokenRef.current = getAuthToken();
    let active = true;
    trpcClient.adminAuth.status
      .query()
      .then(res => {
        if (!active) return;
        setStatus(res);
        setPhase(res.setupRequired ? "setup" : "password");
      })
      .catch(() => {
        if (!active) return;
        setErrorMsg("Impossible de joindre le serveur d’authentification.");
        setPhase("password");
      });

    return () => {
      active = false;
      // Never leave an elevated admin MFA token active in memory after leaving /#admin
      setAuthToken(previousTokenRef.current);
    };
  }, []);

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
      // Keep the short-lived MFA Admin JWT in memory ONLY (never in localStorage).
      setAuthToken(res.token);
      setAdminUser({
        email: res.user.email || email.trim(),
        verifiedAt: res.user.verifiedAt,
      });
      setOtpCode("");
      setChallenge(null);
      setPhase("unlocked");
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
        onLock={() => { void lockConsole(false, true); }}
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
        </div>

        <section className="admin-mfa-card" aria-label="Authentification administrateur double facteur">
          <div className="admin-mfa-head">
            <span className="admin-mfa-icon">
              <ShieldCheck size={22} />
            </span>
            <div>
              <span className="eyebrow">ACCÈS RESTREINT</span>
              <h1>
                {phase === "setup"
                  ? "Initialiser le mot de passe"
                  : phase === "otp"
                    ? "Vérification par code OTP"
                    : "Connexion Administrateur"}
              </h1>
            </div>
          </div>

          <div className="admin-mfa-steps" aria-hidden="true">
            <span className={phase === "password" || phase === "setup" ? "admin-step-active" : "admin-step-done"}>
              1. Mot de passe
            </span>
            <span className={phase === "otp" ? "admin-step-active" : ""}>
              2. OTP e-mail
            </span>
          </div>

          {errorMsg && (
            <div className="admin-mfa-alert admin-mfa-error" role="alert">
              <ShieldAlert size={15} />
              <span>{errorMsg}</span>
            </div>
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

          {phase === "setup" && (
            <form className="stacked-form" onSubmit={handleSetupPassword}>
              <p className="admin-mfa-muted">
                La variable serveur <code>ADMIN_PASSWORD</code> n’est pas encore définie. Définissez un mot de passe administrateur temporaire (10 caractères minimum) pour cette session serveur.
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
                Étape 1/2 : saisissez l’adresse e-mail et le mot de passe administrateur (<code>ADMIN_PASSWORD</code>). Un code OTP à usage unique sera ensuite exigé.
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
                {busy ? "Vérification…" : "Continuer vers le code OTP"}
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
                  <span>Mode local sans SMTP/Supabase — code OTP de test : <strong>{challenge.previewCode}</strong></span>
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
            <span>Session admin : 30 min · mémoire uniquement</span>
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
  onLock,
  onExit,
}: {
  adminUser: AdminIdentity;
  onLock: () => void;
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

  const currentMonthKey = new Date().toISOString().slice(0, 7);

  // A1: Calculated strictly from validated payments
  const dashboardStats = useMemo(() => {
    const validatedPayments = data.payments.filter(p => p.status === "validated");
    const monthlyRevenue = validatedPayments
      .filter(p => p.paidAt.slice(0, 7) === currentMonthKey)
      .reduce((sum, p) => sum + p.amountXof, 0);
    const totalValidatedRevenue = validatedPayments.reduce((sum, p) => sum + p.amountXof, 0);
    const pendingSalons = data.salons.filter(s => s.status === "pending");
    const approvedSalons = data.salons.filter(s => s.status === "approved");
    const monthlyCount = approvedSalons.filter(s => s.plan === "monthly").length;
    const annualCount = approvedSalons.filter(s => s.plan === "annual").length;
    const freeCount = approvedSalons.filter(s => s.plan === "free").length;
    const uniqueClients = new Set(data.bookings.map(b => b.clientPhone)).size;

    const sixMonthSeries = getLastSixMonths().map(({ key, label }) => {
      const revenue = validatedPayments
        .filter(p => p.paidAt.slice(0, 7) === key)
        .reduce((sum, p) => sum + p.amountXof, 0);
      return { month: label, revenue };
    });

    return {
      monthlyRevenue,
      totalValidatedRevenue,
      validatedCount: validatedPayments.length,
      pendingCount: pendingSalons.length,
      pendingSalons,
      approvedCount: approvedSalons.length,
      totalSalons: data.salons.length,
      monthlyCount,
      annualCount,
      freeCount,
      uniqueClients,
      totalBookings: data.bookings.length,
      sixMonthSeries,
    };
  }, [currentMonthKey, data.bookings, data.payments, data.salons]);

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

  const upcomingBookings = useMemo(
    () =>
      [...data.bookings]
        .filter(b => b.status === "confirmed")
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    [data.bookings],
  );

  const flashNotice = (msg: string) => {
    setSentNotice(msg);
    window.setTimeout(() => setSentNotice(""), 2800);
  };

  // A2: Change status, publish salon, set expiration date, validate pending payment
  const decide = (salonId: string, status: Salon["status"]) => {
    const target = data.salons.find(s => s.id === salonId);
    if (!target) return;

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

    flashNotice(
      status === "approved"
        ? `${target.name} validé et publié.`
        : `Statut de ${target.name} mis à jour.`,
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

  const sendBookingReminder = (bookingId: string) => {
    const booking = data.bookings.find(b => b.id === bookingId);
    if (!booking) return;
    const nowIso = new Date().toISOString();
    setData(prev => ({
      ...prev,
      bookings: prev.bookings.map(b => (b.id === bookingId ? { ...b, remindedAt: nowIso } : b)),
    }));
    const msg = `Rappel : ${booking.clientName}, rendez-vous ${booking.serviceName} le ${formatDate(booking.date)} à ${booking.time} chez ${booking.salonName}.`;
    addNotification({
      title: `Rappel RDV · ${booking.salonName}`,
      body: msg,
      audience: "all",
      kind: "booking_reminder",
      targetUrl: `/ticket/${booking.id}`,
    });
    showBrowserNotification(`Rappel RDV · ${booking.salonName}`, msg);
    flashNotice(`Rappel envoyé pour ${booking.clientName}`);
  };

  const updateReminderSettings = (patch: Partial<typeof data.reminderSettings>) => {
    setData(prev => ({
      ...prev,
      reminderSettings: { ...prev.reminderSettings, ...patch },
    }));
    flashNotice("Réglages des rappels automatiques enregistrés.");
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

        <nav className="nalia-section-tabs" aria-label="Navigation administration">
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
            className={adminTab === "notifications" ? "nalia-tab-active" : ""}
            onClick={() => setAdminTab("notifications")}
          >
            <Bell size={17} aria-hidden="true" /> <span>Notifications</span>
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
                <span>Formule Mensuel</span>
                <b className="nalia-tabular">{dashboardStats.monthlyCount}</b>
                <Store size={18} aria-hidden="true" />
              </div>
              <div>
                <span>Formule Annuel</span>
                <b className="nalia-tabular">{dashboardStats.annualCount}</b>
                <CalendarDays size={18} aria-hidden="true" />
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
                    <span className="eyebrow">Paiements validés</span>
                    <h2>Courbe sur 6 mois</h2>
                  </div>
                  <span className="small-muted nalia-tabular">
                    {dashboardStats.validatedCount} paiement{dashboardStats.validatedCount > 1 ? "s" : ""}
                  </span>
                </div>
                <div style={{ width: "100%", height: 240, marginTop: 12 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dashboardStats.sixMonthSeries} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e9e1da" />
                      <XAxis dataKey="month" tick={{ fill: "#584e53", fontSize: 12 }} />
                      <YAxis tick={{ fill: "#584e53", fontSize: 11 }} tickFormatter={v => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                      <Tooltip formatter={val => [formatMoney(Number(Array.isArray(val) ? val[0] : (val ?? 0))), "Revenu validé"]} />
                      <Area type="monotone" dataKey="revenue" stroke="#3b2438" fill="#e9d8d0" strokeWidth={2.5} />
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
                          <small>{salon.city} · {PLAN_DETAILS[salon.plan].name} · {formatMoney(PLAN_DETAILS[salon.plan].price)}</small>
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

            <div className="panel data-panel" style={{ marginTop: 18 }}>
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
                  { label: "Gratuit", count: dashboardStats.freeCount },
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
                {filteredSalons.map(salon => (
                  <article className="application-card" key={salon.id}>
                    <div className="application-date">
                      {formatDate(salon.submittedAt)}
                      <span className="nalia-tabular">
                        {PLAN_DETAILS[salon.plan].name} · {formatMoney(PLAN_DETAILS[salon.plan].price)}
                        {PLAN_DETAILS[salon.plan].period}
                      </span>
                      {salon.subscriptionExpiresAt && (
                        <small className="nalia-meta-line" style={{ margin: "4px 0 0" }}>
                          Expire le {formatDate(salon.subscriptionExpiresAt)}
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
                      <span>{statusLabel(salon.status)}</span>
                      <b className="nalia-tabular">{salon.code}</b>
                    </div>
                    <div className="application-actions">
                      {salon.status !== "approved" && (
                        <button type="button" className="approve-btn" onClick={() => decide(salon.id, "approved")}>
                          <Check size={15} aria-hidden="true" /> Valider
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
                ))}
              </div>
            ) : (
              <div className="admin-empty"><p>Aucun salon ne correspond à ce filtre.</p></div>
            )}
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
                        value={data.reminderSettings.hoursBefore}
                        onChange={e => updateReminderSettings({ hoursBefore: Number(e.target.value) })}
                      >
                        <option value={1}>1 heure avant</option>
                        <option value={2}>2 heures avant</option>
                        <option value={6}>6 heures avant</option>
                        <option value={24}>24 heures avant</option>
                      </select>
                    </label>
                    <label>Canal
                      <select
                        value={data.reminderSettings.channel}
                        onChange={e => updateReminderSettings({ channel: e.target.value as "push" | "whatsapp" | "both" })}
                      >
                        <option value="both">Push &amp; WhatsApp</option>
                        <option value="push">Push uniquement</option>
                        <option value="whatsapp">WhatsApp uniquement</option>
                      </select>
                    </label>
                  </div>
                </div>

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
                            <button type="button" className="button button-secondary button-small" onClick={() => sendBookingReminder(b.id)}>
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

        {sentNotice && <div className="copy-notice" role="status"><Check size={14} aria-hidden="true" /> {sentNotice}</div>}
      </main>
      <Footer />
    </div>
  );
}
