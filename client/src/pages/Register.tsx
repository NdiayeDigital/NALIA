import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CreditCard,
  ExternalLink,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Header } from "@/components/Site";
import { useAuthSession } from "@/contexts/AuthContext";
import { hashPin, validateStrictSixDigitPin } from "@/lib/pinSecurity";
import {
  DEFAULT_SLOTS,
  formatClientLimit,
  formatMoney,
  makeId,
  PLAN_DETAILS,
  useDemo,
  type SalonPlan,
} from "@/lib/demoStore";
import { trpcClient } from "@/lib/trpcClient";

type RegisterStep = "info" | "plan" | "payment";
const PAID_PLANS: Array<"monthly" | "annual"> = ["monthly", "annual"];

export default function Register() {
  const { setData, addNotification } = useDemo();
  const { isAuthenticated, user } = useAuthSession();
  const [, navigate] = useLocation();

  const [step, setStep] = useState<RegisterStep>("info");
  const [selectedPlan, setSelectedPlan] = useState<"monthly" | "annual">(() => {
    if (typeof window === "undefined") return "monthly";
    const q = new URLSearchParams(window.location.search).get("plan");
    return q === "annual" ? "annual" : "monthly";
  });

  const [name, setName] = useState("");
  const [ownerName, setOwnerName] = useState(user?.name ?? "");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [principalPin, setPrincipalPin] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [formError, setFormError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [paymentOpened, setPaymentOpened] = useState(false);

  useEffect(() => {
    if (user?.name && !ownerName) setOwnerName(user.name);
    if (user?.phone && !phone) setPhone(user.phone);
  }, [ownerName, phone, user?.name, user?.phone]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  const handleInfoSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isAuthenticated || !user) {
      navigate(`/connexion?role=salon&next=${encodeURIComponent("/inscrire")}`);
      return;
    }
    const cleanName = name.trim();
    const cleanCity = city.trim();
    const cleanOwner = ownerName.trim();
    const cleanPhone = phone.replace(/\D/g, "");

    if (cleanName.length < 2) {
      setFormError("Indiquez le nom de votre salon (2 caractères minimum).");
      return;
    }
    if (cleanOwner.length < 2) {
      setFormError("Indiquez le prénom et nom de la gérante principale.");
      return;
    }
    if (cleanCity.length < 2) {
      setFormError("Indiquez la ville du salon.");
      return;
    }
    if (cleanPhone.length < 8) {
      setFormError("Indiquez un numéro de téléphone valide (8 chiffres minimum).");
      return;
    }
    const pinCheck = validateStrictSixDigitPin(principalPin);
    if (!pinCheck.ok) {
      setFormError(pinCheck.error || "Définissez un code PIN de 6 chiffres pour protéger le profil Principale.");
      return;
    }
    if (!acceptedTerms) {
      setFormError("Veuillez accepter les CGU pour continuer.");
      return;
    }

    setFormError("");
    setSubmitError("");
    setStep("plan");
  };

  const completeRegistration = async (requestedPlan: SalonPlan) => {
    if (!isAuthenticated || !user) {
      navigate(`/connexion?role=salon&next=${encodeURIComponent("/inscrire")}`);
      return;
    }

    const pinCheck = validateStrictSixDigitPin(principalPin);
    if (!pinCheck.ok) {
      setStep("info");
      setFormError(pinCheck.error || "Définissez un code PIN de 6 chiffres pour protéger le profil Principale.");
      return;
    }
    const cleanPin = pinCheck.clean;

    setSubmitError("");
    setSubmitting(true);
    const pinHash = await hashPin(cleanPin);

    let salonCode = "";
    let dbId: number | undefined;
    let trialEndsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    let trialDaysRemaining = 30;
    let initialServices: Array<{
      id: string;
      name: string;
      description: string;
      duration: number;
      price: number;
      category: "coiffure" | "maquillage";
    }> = [];
    const managerId = `m-${makeId().toLowerCase()}`;
    const cleanName = name.trim();
    const cleanOwner = ownerName.trim() || user.name || "Responsable salon";

    try {
      const created = await trpcClient.publicSalon.register.mutate({
        name: cleanName,
        city: city.trim(),
        address: address.trim(),
        phone: phone.trim(),
        plan: requestedPlan,
      });
      dbId = created.id;
      salonCode = created.code;
      if (created.trialEndsAt) trialEndsAt = created.trialEndsAt;
      if (typeof created.trialDaysRemaining === "number") {
        trialDaysRemaining = created.trialDaysRemaining;
      }
      initialServices = created.services.map(s => ({
        id: String(s.id),
        name: s.name,
        description: s.description || "Prestation personnalisée.",
        duration: s.duration,
        price: s.price,
        category: s.category === "maquillage" ? ("maquillage" as const) : ("coiffure" as const),
      }));
    } catch (err) {
      setSubmitting(false);
      setSubmitError(
        err instanceof Error && err.message
          ? err.message
          : "Impossible d’enregistrer votre salon pour le moment. Vérifiez votre connexion et réessayez.",
      );
      return;
    }

    setSubmitting(false);

    const salon = {
      id: dbId ? `salon-${dbId}` : `salon-${makeId().toLowerCase()}`,
      dbId,
      name: cleanName,
      code: salonCode,
      city: city.trim(),
      address: address.trim(),
      phone: phone.trim(),
      ownerOpenId: user.openId,
      status: "approved" as const,
      submittedAt: new Date().toISOString().slice(0, 10),
      description: "Votre prochain rendez-vous, dans un espace pensé pour vous.",
      services: initialServices,
      plan: "free" as SalonPlan,
      requestedPlan,
      trialEndsAt,
      trialActive: true,
      trialDaysRemaining,
      subscriptionExpired: false,
      canAcceptBookings: true,
      canAdminChangePlan: true,
      portfolioCategories: ["Tresses", "Maquillage"],
      portfolioPhotos: [],
    };

    const principalManager = {
      id: managerId,
      salonCode,
      name: cleanOwner,
      email: user.email ?? "",
      phone: user.phone ?? phone.trim(),
      role: "Principale" as const,
      pinHash,
      availableDays: [1, 2, 3, 4, 5, 6],
      availableSlots: DEFAULT_SLOTS.slice(0, 6),
    };

    const newPayments =
      requestedPlan !== "free"
        ? [
            {
              id: `pay-${makeId().toLowerCase()}`,
              salonCode,
              salonName: cleanName,
              plan: requestedPlan,
              amountXof: PLAN_DETAILS[requestedPlan].price,
              status: "pending" as const,
              method: "Wave" as const,
              paidAt: new Date().toISOString(),
            },
          ]
        : [];

    setData(prev => ({
      ...prev,
      salons: [salon, ...prev.salons],
      managers: [...prev.managers, principalManager],
      payments: [...newPayments, ...prev.payments],
      activeSalonCode: salonCode,
      activeManagerId: managerId,
    }));

    addNotification({
      title:
        requestedPlan !== "free"
          ? "Espace ouvert en mode gratuit"
          : "Salon activé · 1 mois gratuit offert",
      body:
        requestedPlan !== "free"
          ? `${cleanName} (${salonCode}) est accessible en mode gratuit en attendant la validation du pack ${PLAN_DETAILS[requestedPlan].name} par l’administrateur.`
          : `${cleanName} (${salonCode}) est actif avec 1 mois gratuit d’essai. Votre QR code fonctionne déjà sur tous les téléphones.`,
      audience: "salon",
      salonCode,
      kind: "system",
      targetUrl: "/gestion",
    });

    navigate("/gestion?registered=1");
  };

  const stepIndex = step === "info" ? 1 : step === "plan" ? 2 : 3;
  const activePlan = PLAN_DETAILS[selectedPlan];

  return (
    <div className="page-frame">
      <Header active="register" />
      <main className="auth-page auth-page-single register-single-page">
        <section className="auth-card auth-card-single register-single-card" aria-live="polite">
          <div className="register-single-top">
            {step === "info" ? (
              <Link href="/bienvenue" className="register-back-link">
                <ArrowLeft size={15} /> Retour
              </Link>
            ) : (
              <button
                type="button"
                className="register-back-link"
                onClick={() => {
                  setSubmitError("");
                  setStep(step === "payment" ? "plan" : "info");
                }}
                disabled={submitting}
              >
                <ArrowLeft size={15} />
                {step === "payment" ? "Changer de pack" : "Modifier les infos"}
              </button>
            )}

            {isAuthenticated && (
              <div className="register-step-dots" aria-label={`Étape ${stepIndex} sur 3`}>
                <span className={stepIndex >= 1 ? "dot-active" : ""} />
                <span className={stepIndex >= 2 ? "dot-active" : ""} />
                <span className={stepIndex >= 3 ? "dot-active" : ""} />
              </div>
            )}
          </div>

          {!isAuthenticated ? (
            <div className="register-gate-block">
              <span className="eyebrow">Espace salon</span>
              <h1>Inscrire mon salon</h1>
              <p className="panel-subtitle">
                Connectez-vous ou créez votre compte salon avec votre numéro de téléphone avant de renseigner votre établissement.
              </p>
              <div className="inline-otp-gate">
                <ShieldCheck size={20} aria-hidden="true" />
                <div>
                  <b>Compte salon requis</b>
                  <p>Une fois connecté·e, vous configurez votre salon et choisissez votre pack en 2 étapes simples.</p>
                </div>
                <Link href="/connexion?role=salon&next=%2Finscrire" className="button button-primary button-wide">
                  Me connecter / m’inscrire <ArrowRight size={16} />
                </Link>
              </div>
              <p className="register-single-footnote">
                Déjà inscrit·e ? <Link href="/gestion">Ouvrir mon espace salon</Link>
              </p>
            </div>
          ) : step === "info" ? (
            <>
              <span className="eyebrow">Étape 1 / 2 · Informations du salon</span>
              <h1>Présentez votre <em>salon.</em></h1>
              <p className="panel-subtitle">
                Renseignez vos coordonnées puis passez au choix de votre pack.
              </p>

              <form className="stacked-form" onSubmit={handleInfoSubmit}>
                <label>
                  Nom du salon
                  <input
                    required
                    minLength={2}
                    placeholder="Ex. Atelier Dakar"
                    value={name}
                    onChange={e => {
                      setName(e.target.value);
                      if (formError) setFormError("");
                    }}
                  />
                </label>
                <label>
                  Prénom & nom (gérante principale)
                  <input
                    required
                    minLength={2}
                    placeholder="Prénom et nom"
                    value={ownerName}
                    onChange={e => {
                      setOwnerName(e.target.value);
                      if (formError) setFormError("");
                    }}
                  />
                </label>
                <div className="form-row">
                  <label>
                    Ville
                    <input
                      required
                      placeholder="Ex. Dakar"
                      value={city}
                      onChange={e => {
                        setCity(e.target.value);
                        if (formError) setFormError("");
                      }}
                    />
                  </label>
                  <label>
                    Téléphone
                    <input
                      required
                      type="tel"
                      inputMode="tel"
                      placeholder="+221 77 000 00 00"
                      value={phone}
                      onChange={e => {
                        setPhone(e.target.value);
                        if (formError) setFormError("");
                      }}
                    />
                  </label>
                </div>
                <label>
                  Adresse du salon
                  <input
                    required
                    placeholder="Quartier, rue, numéro"
                    value={address}
                    onChange={e => {
                      setAddress(e.target.value);
                      if (formError) setFormError("");
                    }}
                  />
                </label>
                <label>
                  Code PIN du profil Principale (6 chiffres)
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    pattern="\d{6}"
                    minLength={6}
                    maxLength={6}
                    placeholder="••••••"
                    value={principalPin}
                    onChange={e => {
                      setPrincipalPin(e.target.value.replace(/\D/g, "").slice(0, 6));
                      if (formError) setFormError("");
                    }}
                  />
                </label>

                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={e => {
                      setAcceptedTerms(e.target.checked);
                      if (formError) setFormError("");
                    }}
                    required
                  />
                  <span>
                    J’accepte les <Link href="/cgu">CGU</Link> et je confirme être autorisé·e à inscrire ce salon.
                  </span>
                </label>

                {formError && <span className="form-message" role="alert">{formError}</span>}

                <button className="button button-primary button-wide" type="submit">
                  Choisir mon pack <ArrowRight size={16} />
                </button>
              </form>
            </>
          ) : step === "plan" ? (
            <>
              <span className="eyebrow">Étape 2 / 2 · Choix du pack</span>
              <h1>Choisissez votre <em>pack.</em></h1>
              <p className="panel-subtitle">
                Sélectionnez votre formule pour accéder au paiement. Votre salon démarrera ensuite en mode gratuit jusqu’à validation par l’administrateur.
              </p>

              <div className="register-plan-list" role="radiogroup" aria-label="Forfaits disponibles">
                {PAID_PLANS.map(planId => {
                  const plan = PLAN_DETAILS[planId];
                  const isSelected = selectedPlan === planId;
                  return (
                    <button
                      key={planId}
                      type="button"
                      className={`register-plan-option ${isSelected ? "is-selected" : ""}`}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedPlan(planId);
                        setPaymentOpened(false);
                        setSubmitError("");
                        setStep("payment");
                      }}
                    >
                      <div className="register-plan-option-head">
                        <div>
                          <span className="register-plan-name">{plan.name}</span>
                          {plan.badge && <span className="register-plan-tag">{plan.badge}</span>}
                        </div>
                        <div className="register-plan-price nalia-tabular">
                          <strong>{formatMoney(plan.price)}</strong>
                          <span>{plan.period}</span>
                        </div>
                      </div>
                      <ul className="register-plan-features">
                        <li><Check size={14} aria-hidden="true" /> {formatClientLimit(planId)}</li>
                        <li><Check size={14} aria-hidden="true" /> {plan.managerLimit} gérantes avec créneaux individuels</li>
                        <li><Check size={14} aria-hidden="true" /> QR code imprimable PNG &amp; PDF A5</li>
                      </ul>
                      <span className="register-plan-cta">
                        Choisir ce pack et payer <ArrowRight size={15} aria-hidden="true" />
                      </span>
                    </button>
                  );
                })}
              </div>

              {submitError && <p className="form-message" role="alert">{submitError}</p>}

              <div className="register-free-divider">
                <button
                  type="button"
                  className="register-free-link"
                  disabled={submitting}
                  onClick={() => void completeRegistration("free")}
                >
                  {submitting
                    ? "Création de votre espace…"
                    : "Commencer avec 1 mois gratuit sans payer maintenant"}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="eyebrow">Paiement · Pack {activePlan.name}</span>
              <h1>Réglez votre <em>pack.</em></h1>
              <p className="panel-subtitle">
                Une fois le paiement effectué, revenez ici pour ouvrir votre espace en <b>mode gratuit</b> en attendant la validation de l’administrateur.
              </p>

              <div className="register-payment-summary">
                <div className="register-payment-row">
                  <span className="register-payment-icon" aria-hidden="true">
                    <CreditCard size={18} />
                  </span>
                  <div>
                    <b>Pack {activePlan.name}</b>
                    <small>{name.trim()} · {city.trim()}</small>
                  </div>
                  <strong className="nalia-tabular">
                    {formatMoney(activePlan.price)}
                    <span>{activePlan.period}</span>
                  </strong>
                </div>
                <div className="register-payment-note">
                  <Sparkles size={15} aria-hidden="true" />
                  <span>
                    Dès votre retour, vous accédez à la plateforme en mode gratuit. L’administrateur activera définitivement le pack {activePlan.name} après vérification du paiement.
                  </span>
                </div>
              </div>

              <div className="register-payment-actions">
                {activePlan.paymentUrl && (
                  <a
                    href={activePlan.paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="button button-primary button-wide"
                    onClick={() => setPaymentOpened(true)}
                  >
                    Payer {formatMoney(activePlan.price)} via SasPay
                    <ExternalLink size={16} aria-hidden="true" />
                  </a>
                )}

                <button
                  type="button"
                  className={`button ${paymentOpened ? "button-primary" : "button-secondary"} button-wide`}
                  disabled={submitting}
                  onClick={() => void completeRegistration(selectedPlan)}
                >
                  {submitting
                    ? "Ouverture de votre espace…"
                    : <>J’ai effectué le paiement — accéder à mon espace <ArrowRight size={16} /></>}
                </button>
              </div>

              {submitError && <p className="form-message" role="alert">{submitError}</p>}

              <p className="register-single-footnote">
                Votre pack payant ne pourra plus être modifié avant la fin de sa durée une fois validé par l’administrateur.
              </p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
