import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Mail, Phone, ShieldCheck } from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { sanitizeNextPath, useAuthSession, type AuthChannel } from "@/contexts/AuthContext";

export default function LoginPage() {
  const [, navigate] = useLocation();
  const { isAuthenticated, user, authConfig, requestOtp, verifyOtp } = useAuthSession();

  const nextParam = new URLSearchParams(window.location.search).get("next");
  const nextPath = sanitizeNextPath(nextParam, "/salon");

  const [channel, setChannel] = useState<AuthChannel>("email");
  const [identifier, setIdentifier] = useState("");
  const [fullName, setFullName] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [step, setStep] = useState<"identify" | "verify">("identify");
  const [maskedTarget, setMaskedTarget] = useState("");
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [supabaseMode, setSupabaseMode] = useState(authConfig.supabaseConfigured);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown(c => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  if (isAuthenticated && user) {
    return (
      <div className="page-frame">
        <Header />
        <main className="auth-page">
          <section className="auth-card auth-card-success">
            <span className="confirmed-icon"><CheckCircle2 size={24} /></span>
            <span className="eyebrow">COMPTE VÉRIFIÉ</span>
            <h1>Bienvenue, {user.name}.</h1>
            <p>Votre session est sécurisée par code OTP ({user.email || user.phone}).</p>
            <div className="auth-success-actions">
              <Link href={nextPath} className="button button-primary button-wide">
                Continuer <ArrowRight size={16} />
              </Link>
              <Link href="/gestion" className="button button-secondary button-wide">
                Ouvrir mon espace salon
              </Link>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    );
  }

  const handleRequestOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await requestOtp(channel, identifier);
      setMaskedTarget(res.maskedIdentifier);
      setPreviewCode(res.previewCode ?? null);
      setSupabaseMode(res.supabaseMode);
      setStep("verify");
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
      setError("Saisissez le code complet à 6 chiffres.");
      return;
    }
    setBusy(true);
    try {
      await verifyOtp(channel, identifier, cleaned, fullName);
      navigate(nextPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Code OTP invalide ou expiré.");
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
            <span className="eyebrow"><ShieldCheck size={14} /> Accès sécurisé par OTP</span>
            <h1>Votre compte,<br /><em>sans mot de passe.</em></h1>
            <p>
              L’inscription et la connexion sont obligatoires pour tous les salons et clients.
              Recevez un code unique à 6 chiffres par e-mail ou par téléphone pour accéder à NALIA.
            </p>
            <ul className="auth-security-list">
              <li><ShieldCheck size={16} /> Code unique à usage limité (10 minutes)</li>
              <li><ShieldCheck size={16} /> Protection anti-tentatives et chiffrement de session</li>
              <li><ShieldCheck size={16} /> Compatible Supabase Auth (e-mail & SMS)</li>
            </ul>
          </div>

          <div className="auth-card">
            <div className="auth-card-head">
              <span className="eyebrow">{step === "identify" ? "ÉTAPE 1 / 2" : "ÉTAPE 2 / 2"}</span>
              <h2>{step === "identify" ? "Connexion ou inscription" : "Vérifiez votre code"}</h2>
            </div>

            {step === "identify" ? (
              <form className="stacked-form" onSubmit={handleRequestOtp}>
                <div className="auth-channel-toggle" role="tablist" aria-label="Méthode de vérification">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={channel === "email"}
                    className={channel === "email" ? "auth-tab-active" : ""}
                    onClick={() => { setChannel("email"); setIdentifier(""); setError(""); }}
                  >
                    <Mail size={16} /> E-mail
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={channel === "phone"}
                    className={channel === "phone" ? "auth-tab-active" : ""}
                    onClick={() => { setChannel("phone"); setIdentifier(""); setError(""); }}
                  >
                    <Phone size={16} /> Téléphone
                  </button>
                </div>

                <label>
                  Votre prénom & nom <small>(recommandé pour une première inscription)</small>
                  <input
                    type="text"
                    autoComplete="name"
                    placeholder="Prénom et nom"
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    maxLength={120}
                  />
                </label>

                <label>
                  {channel === "email" ? "Adresse e-mail" : "Numéro de téléphone"}
                  <input
                    required
                    type={channel === "email" ? "email" : "tel"}
                    autoComplete={channel === "email" ? "email" : "tel"}
                    placeholder={channel === "email" ? "vous@exemple.com" : "+221 77 000 00 00"}
                    value={identifier}
                    onChange={e => setIdentifier(e.target.value)}
                    maxLength={channel === "email" ? 254 : 24}
                  />
                </label>

                {error && <p className="form-message" role="alert">{error}</p>}

                <button type="submit" className="button button-primary button-wide" disabled={busy}>
                  {busy ? "Envoi en cours…" : "Recevoir mon code OTP"} <ArrowRight size={16} />
                </button>

                <p className="auth-legal-note">
                  En continuant, vous acceptez nos{" "}
                  <Link href="/cgu">CGU</Link> et notre{" "}
                  <Link href="/confidentialite">politique de confidentialité</Link>.
                </p>
              </form>
            ) : (
              <form className="stacked-form" onSubmit={handleVerifyOtp}>
                <p className="auth-sent-info">
                  <KeyRound size={16} /> Un code à 6 chiffres a été envoyé à <b>{maskedTarget}</b>.
                </p>

                {!supabaseMode && (
                  <div className="auth-preview-notice" role="status">
                    {previewCode ? (
                      <>
                        <b>Code de vérification (environnement local) :</b>{" "}
                        <span className="auth-preview-code">{previewCode}</span>
                        <small>Connectez Supabase Auth sur Vercel pour envoyer les codes réels par e-mail et SMS.</small>
                      </>
                    ) : (
                      <small>Consultez votre messagerie ou vos SMS. Les codes sont envoyés via Supabase.</small>
                    )}
                  </div>
                )}

                <label>
                  Code OTP (6 chiffres)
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

                <button type="submit" className="button button-primary button-wide" disabled={busy || otpCode.length !== 6}>
                  {busy ? "Vérification…" : "Entrer dans NALIA"} <ArrowRight size={16} />
                </button>

                <div className="auth-verify-footer">
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => { setStep("identify"); setOtpCode(""); setError(""); setPreviewCode(null); }}
                  >
                    Changer d’adresse / numéro
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    disabled={cooldown > 0 || busy}
                    onClick={handleRequestOtp}
                  >
                    {cooldown > 0 ? `Renvoyer (${cooldown}s)` : "Renvoyer le code"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
