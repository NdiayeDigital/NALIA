import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  CalendarDays,
  Check,
  Clock3,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Send,
  ShieldAlert,
  ShieldCheck,
  Store,
  Users,
  X,
} from "lucide-react";
import { Footer } from "@/components/Site";
import { getAuthToken, setAuthToken } from "@/lib/authToken";
import { formatDate, formatMoney, PLAN_DETAILS, useDemo, type Salon } from "@/lib/demoStore";
import { showBrowserNotification } from "@/lib/push";
import { trpcClient } from "@/lib/trpcClient";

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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [notifTitle, setNotifTitle] = useState("");
  const [notifBody, setNotifBody] = useState("");
  const [notifAudience, setNotifAudience] = useState<"all" | "salons" | "clients" | "salon">("all");
  const [notifSalonCode, setNotifSalonCode] = useState(data.salons[0]?.code ?? "");
  const [sentNotice, setSentNotice] = useState("");
  const [sendError, setSendError] = useState("");

  const stats = useMemo(() => {
    const pending = data.salons.filter(s => s.status === "pending").length;
    const approved = data.salons.filter(s => s.status === "approved").length;
    const uniqueClients = new Set(data.bookings.map(b => b.clientPhone)).size;
    const mrr = data.salons
      .filter(s => s.status === "approved")
      .reduce((sum, s) => {
        if (s.plan === "monthly") return sum + PLAN_DETAILS.monthly.price;
        if (s.plan === "annual") return sum + Math.round(PLAN_DETAILS.annual.price / 12);
        return sum;
      }, 0);
    return {
      totalSalons: data.salons.length,
      pending,
      approved,
      totalBookings: data.bookings.length,
      uniqueClients,
      mrr,
    };
  }, [data.bookings, data.salons]);

  const filteredSalons = useMemo(() => {
    if (statusFilter === "all") return data.salons;
    return data.salons.filter(s => s.status === statusFilter);
  }, [data.salons, statusFilter]);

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

  const decide = (salonId: string, status: Salon["status"]) => {
    const target = data.salons.find(s => s.id === salonId);
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(s => (s.id === salonId ? { ...s, status } : s)),
    }));
    if (target) {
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
            : `Le statut de ${target.name} est passé à « ${status} ».`,
        audience: "salon",
        salonCode: target.code,
        kind: "system",
        targetUrl: "/gestion",
      });
    }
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
      flashNotice("Notification envoyée dans la plateforme !");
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
            <LogOut size={14} /> <span>Se déconnecter</span>
          </button>
          <button type="button" className="button button-primary button-small admin-exit-btn" onClick={onExit}>
            <Lock size={14} /> <span>Quitter</span>
          </button>
        </div>
      </header>

      <main className="admin-page">
        <div className="admin-topline">
          <span className="admin-mode">
            <ShieldCheck size={14} /> DOUBLE AUTHENTIFICATION ACTIVE (MOT DE PASSE + OTP)
          </span>
        </div>

        <section className="admin-heading">
          <span className="eyebrow">Vue complète de la plateforme</span>
          <h1>Supervision,<br /><em>salons &amp; rappels.</em></h1>
          <p>Gérez les inscriptions, suivez l’activité globale et envoyez des notifications ou rappels de réservation directement dans l’application.</p>
        </section>

        <div className="admin-stats admin-stats-wide">
          <div><span>Salons inscrits</span><b>{stats.totalSalons}</b><Store size={18} /></div>
          <div><span>En attente</span><b>{stats.pending}</b><Clock3 size={18} /></div>
          <div><span>Salons validés</span><b>{stats.approved}</b><BadgeCheck size={18} /></div>
          <div><span>Réservations</span><b>{stats.totalBookings}</b><CalendarDays size={18} /></div>
          <div><span>Clients uniques</span><b>{stats.uniqueClients}</b><Users size={18} /></div>
          <div><span>MRR estimé</span><b>{formatMoney(stats.mrr)}</b><ArrowRight size={18} /></div>
        </div>

        <div className="admin-list-heading">
          <h2>Salons de la plateforme</h2>
          <div className="public-gallery-filters" style={{ margin: 0 }}>
            {(["all", "pending", "approved", "suspended", "rejected"] as StatusFilter[]).map(st => (
              <button
                key={st}
                type="button"
                className={statusFilter === st ? "gallery-filter-active" : ""}
                onClick={() => setStatusFilter(st)}
              >
                {st === "all"
                  ? "Tous"
                  : st === "pending"
                    ? "En attente"
                    : st === "approved"
                      ? "Validés"
                      : st === "suspended"
                        ? "Suspendus"
                        : "Refusés"}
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
                  <span>
                    {PLAN_DETAILS[salon.plan].name} · {formatMoney(PLAN_DETAILS[salon.plan].price)}
                    {PLAN_DETAILS[salon.plan].period}
                  </span>
                </div>
                <div className="application-info">
                  <span className="application-monogram">{salon.name.slice(0, 1)}</span>
                  <div>
                    <h3>{salon.name}</h3>
                    <p><MapPin size={14} />{salon.address} · {salon.city}</p>
                    <small>{salon.phone}</small>
                  </div>
                </div>
                <div className="application-code">
                  <span>{salon.status.toUpperCase()}</span>
                  <b>{salon.code}</b>
                </div>
                <div className="application-actions">
                  {salon.status !== "approved" && (
                    <button className="approve-btn" onClick={() => decide(salon.id, "approved")}>
                      <Check size={15} /> Valider
                    </button>
                  )}
                  {salon.status === "approved" && (
                    <button className="reject-btn" onClick={() => decide(salon.id, "suspended")}>
                      <ShieldAlert size={14} /> Suspendre
                    </button>
                  )}
                  {salon.status === "pending" && (
                    <button className="reject-btn" onClick={() => decide(salon.id, "rejected")}>
                      <X size={15} /> Refuser
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="admin-empty"><p>Aucun salon dans ce filtre.</p></div>
        )}

        <section className="admin-comm-grid">
          <div className="panel data-panel">
            <div className="panel-heading">
              <div><span className="eyebrow">COMMUNICATION</span><h2>Envoyer une notification</h2></div>
              <Bell size={18} />
            </div>
            {sendError && (
              <div className="admin-mfa-alert admin-mfa-error" role="alert" style={{ marginTop: 12 }}>
                <ShieldAlert size={15} />
                <span>{sendError}</span>
              </div>
            )}
            <form className="stacked-form" onSubmit={broadcast} style={{ marginTop: 14 }}>
              <label>Audience
                <select value={notifAudience} onChange={e => setNotifAudience(e.target.value as typeof notifAudience)}>
                  <option value="all">Tous les utilisateurs (salons + clients)</option>
                  <option value="salons">Tous les salons</option>
                  <option value="clients">Tous les clients</option>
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
              <label>Titre<input required value={notifTitle} onChange={e => setNotifTitle(e.target.value)} placeholder="Ex. Nouveauté sur les créneaux" /></label>
              <label>Message<input required value={notifBody} onChange={e => setNotifBody(e.target.value)} placeholder="Votre message affiché aux utilisateurs…" /></label>
              <button className="button button-primary" type="submit"><Send size={15} /> Envoyer la notification</button>
            </form>
          </div>

          <div className="panel data-panel">
            <div className="panel-heading">
              <div><span className="eyebrow">SUIVI DES CLIENTS</span><h2>Rappels de réservations</h2></div>
              <CalendarDays size={18} />
            </div>
            <div className="reminder-list">
              {upcomingBookings.length === 0 ? (
                <p className="notif-empty">Aucun rendez-vous confirmé à rappeler.</p>
              ) : (
                upcomingBookings.slice(0, 8).map(b => {
                  const waUrl = getWhatsAppUrl(b);
                  return (
                    <div className="reminder-row" key={b.id}>
                      <div>
                        <b>{b.clientName} · {b.salonName}</b>
                        <small>{b.serviceName} · {formatDate(b.date)} à {b.time}</small>
                        {b.remindedAt && <small style={{ color: "#6c815f" }}>Rappel envoyé</small>}
                      </div>
                      <div className="reminder-actions">
                        <button type="button" className="button button-secondary button-small" onClick={() => sendBookingReminder(b.id)}>
                          <Bell size={13} /> Rappel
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
        </section>

        {sentNotice && <div className="copy-notice"><Check size={14} /> {sentNotice}</div>}
      </main>
      <Footer />
    </div>
  );
}
