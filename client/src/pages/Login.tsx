import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Lock, QrCode, Store } from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { sanitizeNextPath, useAuthSession } from "@/contexts/AuthContext";
import { readOnboardingChoice, saveOnboardingChoice } from "@/lib/onboarding";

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

  const searchParams = new URLSearchParams(window.location.search);
  const nextParam = searchParams.get("next");
  const isGuestAllowed = searchParams.get("guest") === "1" || searchParams.get("role") !== "salon";
  const isSalonFlow =
    searchParams.get("role") === "salon" ||
    nextParam === "/gestion" ||
    (readOnboardingChoice() === "salon" && searchParams.get("guest") !== "1");
  const nextPath = sanitizeNextPath(nextParam, isSalonFlow ? "/gestion" : "/");

  const [mode, setMode] = useState<AuthMode>(() => {
    const requested = searchParams.get("mode");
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
  const [showLoginPin, setShowLoginPin] = useState(false);
  const [showSignupPin, setShowSignupPin] = useState(false);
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
    if (cleanPin.length !== 4 && cleanPin.length !== 6) {
      setError("Saisissez votre code PIN à 4 ou 6 chiffres.");
      return;
    }
    setBusy(true);
    try {
      const loggedInUser = await loginWithPin(phone, cleanPin);
      saveOnboardingChoice(loggedInUser.accountType === "salon" ? "salon" : "client");
      if (loggedInUser.mustChangePin) {
        const dest = loggedInUser.accountType === "salon" ? "/gestion" : "/profil";
        navigate(nextPath === "/gestion" || nextPath === "/profil" ? nextPath : dest);
        return;
      }
      if (!nextParam) {
        navigate(loggedInUser.accountType === "salon" ? "/gestion" : "/");
        return;
      }
      navigate(nextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Numéro ou code PIN incorrect.");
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
    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      setError("Indiquez votre prénom et nom.");
      return;
    }
    const cleanNew = newPin.replace(/\D/g, "");
    if (cleanNew.length !== 6) {
      setError("Choisissez un code PIN de 6 chiffres exactement.");
      return;
    }
    setBusy(true);
    try {
      await registerPending({
        phone,
        pin: cleanNew,
        name: cleanName,
        accountType: "user",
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
      <main className="auth-page auth-page-single">
        <div className="auth-single-top">
          <Link href="/" className="back-link"><ArrowLeft size={15} /> Retour</Link>
        </div>

        <section className="auth-single-wrap" aria-label="Authentification NALIA">
          <div className="auth-card auth-card-single">
            {mode !== "reset" && (
              <div className="auth-channel-toggle" role="tablist" aria-label="Mode d’accès" style={{ marginBottom: 18 }}>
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
                {isSalonFlow
                  ? "ESPACE SALON"
                  : mode === "login"
                    ? "ACCÈS CLIENT"
                    : mode === "signup"
                      ? "INSCRIPTION"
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
                    : "Créer mon compte"}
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
                  Code PIN (4 chiffres client ou 6 chiffres)
                  <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                    <input
                      required
                      type={showLoginPin ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="current-password"
                      pattern="(?:\d{4}|\d{6})"
                      maxLength={6}
                      placeholder="••••••"
                      className="otp-digit-input"
                      style={{ width: "100%", paddingRight: 44 }}
                      value={loginPin}
                      onChange={e => setLoginPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPin(prev => !prev)}
                      aria-label={showLoginPin ? "Masquer le code PIN" : "Afficher le code PIN"}
                      style={{
                        position: "absolute",
                        right: 10,
                        background: "transparent",
                        border: 0,
                        cursor: "pointer",
                        padding: 4,
                        display: "inline-flex",
                        color: "inherit",
                        opacity: 0.7,
                      }}
                    >
                      {showLoginPin ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </label>

                {error && <p className="form-message" role="alert">{error}</p>}

                <button
                  type="submit"
                  className="button button-primary button-wide nalia-touch-btn"
                  disabled={busy || (loginPin.length !== 4 && loginPin.length !== 6)}
                >
                  {busy ? "Connexion…" : "Se connecter"} <ArrowRight size={16} />
                </button>

                <div className="auth-verify-footer">
                  <button type="button" className="text-link" onClick={() => switchMode("reset")}>
                    Code PIN oublié ?
                  </button>
                  <button type="button" className="text-link" onClick={() => switchMode("signup")}>
                    Créer un compte
                  </button>
                </div>

                {!isSalonFlow && isGuestAllowed && (
                  <button
                    type="button"
                    className="button button-secondary button-wide nalia-touch-btn auth-guest-btn"
                    onClick={() => {
                      saveOnboardingChoice("client");
                      navigate("/");
                    }}
                  >
                    <QrCode size={16} aria-hidden="true" />
                    <span>Continuer sans compte</span>
                  </button>
                )}

                {isSalonFlow && (
                  <Link href="/inscrire" className="button button-secondary button-wide nalia-touch-btn auth-guest-btn">
                    <Store size={16} aria-hidden="true" />
                    <span>Inscrire un nouveau salon</span>
                  </Link>
                )}
              </form>
            )}

            {mode === "signup" && pendingSubmitted && (
              <div className="stacked-form" style={{ textAlign: "center", padding: "12px 0" }}>
                <span className="confirmed-icon" style={{ margin: "0 auto" }}><CheckCircle2 size={24} /></span>
                <h3 style={{ margin: "8px 0 4px" }}>Compte créé !</h3>
                <p className="small-muted" style={{ margin: 0 }}>
                  Connectez-vous dès maintenant avec votre numéro et votre code PIN à 6 chiffres.
                  Votre salon est validé automatiquement avec <b>1 mois gratuit d’essai</b> : votre QR code est actif immédiatement.
                </p>
                <button type="button" className="button button-primary button-wide nalia-touch-btn" onClick={() => switchMode("login")}>
                  Me connecter <ArrowRight size={16} />
                </button>
              </div>
            )}

            {mode === "signup" && !pendingSubmitted && (
              <form className="stacked-form" onSubmit={handlePendingSignup}>
                <label>
                  Nom complet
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
                  Code PIN (6 chiffres)
                  <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                    <input
                      required
                      type={showSignupPin ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="new-password"
                      pattern="\d{6}"
                      maxLength={6}
                      placeholder="••••••"
                      className="otp-digit-input"
                      style={{ width: "100%", paddingRight: 44 }}
                      value={newPin}
                      onChange={e => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                    <button
                      type="button"
                      onClick={() => setShowSignupPin(prev => !prev)}
                      aria-label={showSignupPin ? "Masquer le code PIN" : "Afficher le code PIN"}
                      style={{
                        position: "absolute",
                        right: 10,
                        background: "transparent",
                        border: 0,
                        cursor: "pointer",
                        padding: 4,
                        display: "inline-flex",
                        color: "inherit",
                        opacity: 0.7,
                      }}
                    >
                      {showSignupPin ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </label>

                <p className="small-muted" style={{ margin: 0 }}>
                  {isSalonFlow
                    ? "Votre accès salon sera activé après validation du paiement par l’administrateur."
                    : "Votre compte sera activé dès validation par l’administrateur."}
                </p>

                {error && <p className="form-message" role="alert">{error}</p>}

                <button
                  type="submit"
                  className="button button-primary button-wide nalia-touch-btn"
                  disabled={busy || newPin.length !== 6 || fullName.trim().length < 2}
                >
                  {busy ? "Inscription…" : "Créer mon compte"} <ArrowRight size={16} />
                </button>

                <div className="auth-verify-footer">
                  <button type="button" className="text-link" onClick={() => switchMode("login")}>
                    ← Déjà un compte ? Connexion
                  </button>
                </div>

                {!isSalonFlow && isGuestAllowed && (
                  <button
                    type="button"
                    className="button button-secondary button-wide nalia-touch-btn auth-guest-btn"
                    onClick={() => {
                      saveOnboardingChoice("client");
                      navigate("/");
                    }}
                  >
                    <QrCode size={16} aria-hidden="true" />
                    <span>Continuer sans compte</span>
                  </button>
                )}

                {isSalonFlow && (
                  <Link href="/inscrire" className="button button-secondary button-wide nalia-touch-btn auth-guest-btn">
                    <Store size={16} aria-hidden="true" />
                    <span>Ouvrir la fiche d’inscription salon</span>
                  </Link>
                )}

                <p className="auth-legal-note">
                  En continuant, vous acceptez nos{" "}
                  <Link href="/cgu">CGU</Link> et notre{" "}
                  <Link href="/confidentialite">politique de confidentialité</Link>.
                </p>
              </form>
            )}

            {mode === "reset" && !pendingSubmitted && step === "phone" && (
              <form className="stacked-form" onSubmit={handleRequestOtp}>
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
                  Nous vous enverrons un code par SMS pour définir un nouveau code secret.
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

            {mode === "reset" && step === "otp" && (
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

            {mode === "reset" && step === "pin" && (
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
                  {busy ? "Enregistrement…" : "Enregistrer le nouveau code"}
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
