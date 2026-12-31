import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Lock, Phone, ShieldCheck } from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { sanitizeNextPath, useAuthSession } from "@/contexts/AuthContext";

type AuthMode = "login" | "signup" | "reset";
type SignupStep = "phone" | "otp" | "pin";

export default function LoginPage() {
  const [, navigate] = useLocation();
  const {
    isAuthenticated,
    user,
    authConfig,
    requestSignupOtp,
    verifyPhoneOtp,
    setSecretPin,
    loginWithPin,
    registerPending,
  } = useAuthSession();

  const nextParam = new URLSearchParams(window.location.search).get("next");
  const nextPath = sanitizeNextPath(nextParam, "/salon");

  const [mode, setMode] = useState<AuthMode>(() => {
    const requested = new URLSearchParams(window.location.search).get("mode");
    return requested === "signup" ? "signup" : "login";
  });
  const [step, setStep] = useState<SignupStep>("phone");

  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [loginPin, setLoginPin] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");

  const [maskedTarget, setMaskedTarget] = useState("");
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [supabaseMode, setSupabaseMode] = useState(authConfig.supabaseConfigured);
  const [accountType, setAccountType] = useState<"user" | "salon">("user");
  const [salonName, setSalonName] = useState("");
  const [city, setCity] = useState("Dakar");
  const [pendingSubmitted, setPendingSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown(c => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setStep("phone");
    setError("");
    setOtpCode("");
    setLoginPin("");
    setNewPin("");
    setConfirmPin("");
    setSetupToken("");
    setPreviewCode(null);
    setPendingSubmitted(false);
  };

  if (isAuthenticated && user) {
    return (
      <div className="page-frame">
        <Header />
        <main className="auth-page">
          <section className="auth-card auth-card-success">
            <span className="confirmed-icon"><CheckCircle2 size={24} /></span>
            <span className="eyebrow">COMPTE CONNECTÉ</span>
            <h1>Bienvenue, {user.name}.</h1>
            <p>Vous êtes connecté avec {user.phone || user.email}.</p>
            <div className="auth-success-actions">
              <Link href={nextPath} className="button button-primary button-wide nalia-touch-btn">
                Continuer <ArrowRight size={16} />
              </Link>
              <Link href="/gestion" className="button button-secondary button-wide nalia-touch-btn">
                Ouvrir mon espace salon
              </Link>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    );
  }

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const cleanPin = loginPin.replace(/\D/g, "");
    if (cleanPin.length !== 6) {
      setError("Saisissez votre code secret à 6 chiffres.");
      return;
    }
    setBusy(true);
    try {
      await loginWithPin(phone, cleanPin);
      navigate(nextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Numéro ou code secret incorrect.");
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async (event?: React.FormEvent) => {
    if (event) event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const purpose = mode === "reset" ? "reset" : "signup";
      const res = await requestSignupOtp(phone, purpose);
      setMaskedTarget(res.maskedIdentifier);
      setPreviewCode(res.previewCode ?? null);
      setSupabaseMode(res.supabaseMode);
      setStep("otp");
      setCooldown(30);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d’envoyer le code OTP.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const cleaned = otpCode.replace(/\D/g, "");
    if (cleaned.length !== 6) {
      setError("Saisissez le code OTP complet à 6 chiffres.");
      return;
    }
    setBusy(true);
    try {
      const purpose = mode === "reset" ? "reset" : "signup";
      const res = await verifyPhoneOtp(phone, cleaned, purpose);
      setSetupToken(res.setupToken);
      setStep("pin");
      setPreviewCode(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Code OTP invalide ou expiré.");
    } finally {
      setBusy(false);
    }
  };

  const handleSavePin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const cleanNew = newPin.replace(/\D/g, "");
    const cleanConfirm = confirmPin.replace(/\D/g, "");
    if (cleanNew.length !== 6) {
      setError("Choisissez un code secret de 6 chiffres exactement.");
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setError("Les deux codes secrets ne correspondent pas. Saisissez le même code.");
      return;
    }
    setBusy(true);
    try {
      await setSecretPin(setupToken, cleanNew, mode === "signup" ? fullName : undefined);
      navigate(nextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d’enregistrer votre code secret.");
    } finally {
      setBusy(false);
    }
  };

  const handlePendingSignup = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const cleanNew = newPin.replace(/\D/g, "");
    const cleanConfirm = confirmPin.replace(/\D/g, "");
    if (cleanNew.length !== 6) {
      setError("Choisissez un code secret de 6 chiffres exactement.");
      return;
    }
    if (cleanNew !== cleanConfirm) {
      setError("Les deux codes secrets ne correspondent pas. Saisissez le même code.");
      return;
    }
    setBusy(true);
    try {
      await registerPending({
        phone,
        pin: cleanNew,
        name: fullName,
        accountType,
        salonName: accountType === "salon" ? (salonName.trim() || fullName.trim()) : undefined,
        city: accountType === "salon" ? city.trim() || "Dakar" : undefined,
      });
      setPendingSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d’enregistrer votre demande.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-frame">
      <Header />
      <main className="auth-page">
        <Link href="/" className="back-link"><ArrowLeft size={15} /> Retour à l’accueil</Link>

        <section className="auth-layout">
          <div className="auth-intro">
            <span className="eyebrow">Espace NALIA</span>
            <h1>Heureux de vous<br /><em>retrouver.</em></h1>
            <p>
              Accédez à vos rendez-vous, vos clientes et votre salon en quelques secondes.
            </p>
            <ul className="auth-security-list">
              <li><Phone size={16} /> Vos rendez-vous et tickets réunis au même endroit</li>
              <li><ShieldCheck size={16} /> Un espace clair pour gérer votre salon au quotidien</li>
              <li><Lock size={16} /> Réservation rapide possible même sans compte</li>
            </ul>
          </div>

          <div className="auth-card">
            {mode !== "reset" && (
              <div className="auth-channel-toggle" role="tablist" aria-label="Mode d’accès" style={{ marginBottom: 16 }}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "login"}
                  className={mode === "login" ? "auth-tab-active" : ""}
                  onClick={() => switchMode("login")}
                >
                  <Lock size={16} /> Connexion
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "signup"}
                  className={mode === "signup" ? "auth-tab-active" : ""}
                  onClick={() => switchMode("signup")}
                >
                  <KeyRound size={16} /> Créer un compte
                </button>
              </div>
            )}

            <div className="auth-card-head">
              <span className="eyebrow">
                {mode === "login"
                  ? "ACCÈS RAPIDE"
                  : `ÉTAPE ${step === "phone" ? "1" : step === "otp" ? "2" : "3"} / 3`}
              </span>
              <h2>
                {mode === "login"
                  ? "Se connecter"
                  : mode === "reset"
                    ? step === "phone"
                      ? "Code secret oublié"
                      : step === "otp"
                        ? "Vérifiez votre numéro"
                        : "Nouveau code secret"
                    : step === "phone"
                      ? "Créer mon compte"
                      : step === "otp"
                        ? "Vérifiez votre numéro"
                        : "Définir mon code secret"}
              </h2>
            </div>

            {mode === "login" && (
              <form className="stacked-form" onSubmit={handleLogin}>
                <label>
                  Numéro de téléphone
                  <input
                    required
                    type="tel"
                    autoComplete="tel"
                    placeholder="+221 77 000 00 00"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    maxLength={24}
                  />
                </label>

                <label>
                  Code secret (6 chiffres)
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    pattern="\d{6}"
                    maxLength={6}
                    placeholder="••••••"
                    className="otp-digit-input"
                    value={loginPin}
                    onChange={e => setLoginPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  />
                </label>

                {error && <p className="form-message" role="alert">{error}</p>}

                <button type="submit" className="button button-primary button-wide nalia-touch-btn" disabled={busy || loginPin.length !== 6}>
                  {busy ? "Connexion…" : "Se connecter"} <ArrowRight size={16} />
                </button>

                <div className="auth-verify-footer">
                  <button type="button" className="text-link" onClick={() => switchMode("reset")}>
                    Code secret oublié ?
                  </button>
                  <button type="button" className="text-link" onClick={() => switchMode("signup")}>
                    Créer un compte
                  </button>
                </div>

                <p className="auth-legal-note">
                  Pour réserver sans compte,{" "}
                  <Link href="/salon">choisissez directement un salon</Link>.
                </p>
              </form>
            )}

            {mode === "signup" && pendingSubmitted && (
              <div className="stacked-form" style={{ textAlign: "center", padding: "12px 0" }}>
                <span className="confirmed-icon" style={{ margin: "0 auto" }}><CheckCircle2 size={24} /></span>
                <h3 style={{ margin: "8px 0 4px" }}>Demande envoyée</h3>
                <p className="small-muted" style={{ margin: 0 }}>
                  Votre compte est en attente de validation du paiement par l’administrateur. Une fois validé,
                  vous pourrez vous connecter avec votre numéro et votre code secret à 6 chiffres.
                </p>
                <button type="button" className="button button-primary button-wide nalia-touch-btn" onClick={() => switchMode("login")}>
                  Retour à la connexion <ArrowRight size={16} />
                </button>
              </div>
            )}

            {mode === "signup" && !pendingSubmitted && !authConfig.supabaseConfigured && (
              <form className="stacked-form" onSubmit={handlePendingSignup}>
                <div className="auth-channel-toggle" role="tablist" aria-label="Type de compte">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={accountType === "user"}
                    className={accountType === "user" ? "auth-tab-active" : ""}
                    onClick={() => setAccountType("user")}
                  >
                    Cliente / Utilisateur
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={accountType === "salon"}
                    className={accountType === "salon" ? "auth-tab-active" : ""}
                    onClick={() => setAccountType("salon")}
                  >
                    Salon
                  </button>
                </div>

                <label>
                  {accountType === "salon" ? "Nom de la gérante" : "Prénom & nom"}
                  <input
                    required
                    type="text"
                    autoComplete="name"
                    placeholder="Ex. Aminata Diop"
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    maxLength={120}
                  />
                </label>

                {accountType === "salon" && (
                  <div className="form-row">
                    <label>
                      Nom du salon
                      <input
                        required
                        type="text"
                        placeholder="Ex. Maison Éclat"
                        value={salonName}
                        onChange={e => setSalonName(e.target.value)}
                        maxLength={160}
                      />
                    </label>
                    <label>
                      Ville
                      <input
                        required
                        type="text"
                        placeholder="Dakar"
                        value={city}
                        onChange={e => setCity(e.target.value)}
                        maxLength={100}
                      />
                    </label>
                  </div>
                )}

                <label>
                  Numéro de téléphone
                  <input
                    required
                    type="tel"
                    autoComplete="tel"
                    placeholder="+221 77 000 00 00"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    maxLength={24}
                  />
                </label>

                <div className="form-row">
                  <label>
                    Code secret (6 chiffres)
                    <input
                      required
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      pattern="\d{6}"
                      maxLength={6}
                      placeholder="••••••"
                      className="otp-digit-input"
                      value={newPin}
                      onChange={e => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                  </label>
                  <label>
                    Confirmer le code
                    <input
                      required
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      pattern="\d{6}"
                      maxLength={6}
                      placeholder="••••••"
                      className="otp-digit-input"
                      value={confirmPin}
                      onChange={e => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                  </label>
                </div>

                <p className="small-muted" style={{ margin: 0 }}>
                  Votre demande sera validée par l’administrateur avant votre première connexion.
                </p>

                {error && <p className="form-message" role="alert">{error}</p>}

                <button
                  type="submit"
                  className="button button-primary button-wide nalia-touch-btn"
                  disabled={busy || newPin.length !== 6 || confirmPin.length !== 6}
                >
                  {busy ? "Envoi en cours…" : "Envoyer ma demande"} <ArrowRight size={16} />
                </button>

                <div className="auth-verify-footer">
                  <button type="button" className="text-link" onClick={() => switchMode("login")}>
                    ← Retour à la connexion
                  </button>
                </div>

                <p className="auth-legal-note">
                  En continuant, vous acceptez nos{" "}
                  <Link href="/cgu">CGU</Link> et notre{" "}
                  <Link href="/confidentialite">politique de confidentialité</Link>.
                </p>
              </form>
            )}

            {(mode === "reset" || (mode === "signup" && authConfig.supabaseConfigured)) && !pendingSubmitted && step === "phone" && (
              <form className="stacked-form" onSubmit={handleRequestOtp}>
                {mode === "signup" && (
                  <label>
                    Prénom & nom
                    <input
                      required
                      type="text"
                      autoComplete="name"
                      placeholder="Ex. Aminata Diop"
                      value={fullName}
                      onChange={e => setFullName(e.target.value)}
                      maxLength={120}
                    />
                  </label>
                )}

                <label>
                  Numéro de téléphone
                  <input
                    required
                    type="tel"
                    autoComplete="tel"
                    placeholder="+221 77 000 00 00"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    maxLength={24}
                  />
                </label>

                <p className="small-muted" style={{ margin: 0 }}>
                  {mode === "signup"
                    ? "Nous vous enverrons un code de vérification par SMS."
                    : "Nous vous enverrons un code par SMS pour définir un nouveau code secret."}
                </p>

                {error && <p className="form-message" role="alert">{error}</p>}

                <button type="submit" className="button button-primary button-wide nalia-touch-btn" disabled={busy}>
                  {busy ? "Envoi en cours…" : "Recevoir le code"} <ArrowRight size={16} />
                </button>

                <div className="auth-verify-footer">
                  <button type="button" className="text-link" onClick={() => switchMode("login")}>
                    ← Retour à la connexion
                  </button>
                </div>

                <p className="auth-legal-note">
                  En continuant, vous acceptez nos{" "}
                  <Link href="/cgu">CGU</Link> et notre{" "}
                  <Link href="/confidentialite">politique de confidentialité</Link>.
                </p>
              </form>
            )}

            {mode !== "login" && step === "otp" && (
              <form className="stacked-form" onSubmit={handleVerifyOtp}>
                <p className="auth-sent-info">
                  <KeyRound size={16} /> Un code OTP à 6 chiffres a été envoyé au <b>{maskedTarget}</b>.
                </p>

                {!supabaseMode && previewCode && (
                  <div className="auth-preview-notice" role="status">
                    <b>Code de test (local) :</b>{" "}
                    <span className="auth-preview-code">{previewCode}</span>
                  </div>
                )}

                <label>
                  Code OTP reçu par SMS (6 chiffres)
                  <input
                    required
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    placeholder="000000"
                    className="otp-digit-input"
                    value={otpCode}
                    onChange={e => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  />
                </label>

                {error && <p className="form-message" role="alert">{error}</p>}

                <button type="submit" className="button button-primary button-wide nalia-touch-btn" disabled={busy || otpCode.length !== 6}>
                  {busy ? "Vérification…" : "Vérifier le code"} <ArrowRight size={16} />
                </button>

                <div className="auth-verify-footer">
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => { setStep("phone"); setOtpCode(""); setError(""); setPreviewCode(null); }}
                  >
                    Changer de numéro
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    disabled={cooldown > 0 || busy}
                    onClick={() => handleRequestOtp()}
                  >
                    {cooldown > 0 ? `Renvoyer (${cooldown}s)` : "Renvoyer le code"}
                  </button>
                </div>
              </form>
            )}

            {mode !== "login" && step === "pin" && (
              <form className="stacked-form" onSubmit={handleSavePin}>
                <p className="auth-sent-info">
                  <Lock size={16} /> Numéro vérifié. Choisissez un code secret à 6 chiffres pour vos prochaines visites.
                </p>

                <label>
                  Nouveau code secret (6 chiffres)
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    pattern="\d{6}"
                    maxLength={6}
                    placeholder="••••••"
                    className="otp-digit-input"
                    value={newPin}
                    onChange={e => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  />
                </label>

                <label>
                  Confirmer le code secret
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    pattern="\d{6}"
                    maxLength={6}
                    placeholder="••••••"
                    className="otp-digit-input"
                    value={confirmPin}
                    onChange={e => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  />
                </label>

                {error && <p className="form-message" role="alert">{error}</p>}

                <button
                  type="submit"
                  className="button button-primary button-wide nalia-touch-btn"
                  disabled={busy || newPin.length !== 6 || confirmPin.length !== 6}
                >
                  {busy
                    ? "Enregistrement…"
                    : mode === "reset"
                      ? "Enregistrer le nouveau code"
                      : "Créer mon compte"}
                  <ArrowRight size={16} />
                </button>
              </form>
            )}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
