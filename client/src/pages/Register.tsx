import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, ArrowRight, Check, Clock3, Scissors, ShieldCheck, Sparkles } from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { useAuthSession } from "@/contexts/AuthContext";
import { hashPin } from "@/lib/pinSecurity";
import { DEFAULT_SLOTS, formatClientLimit, formatMoney, makeId, PLAN_DETAILS, useDemo, type SalonPlan } from "@/lib/demoStore";
import { trpcClient } from "@/lib/trpcClient";

const plans: SalonPlan[] = ["monthly", "annual"];

export default function Register() {
  const { setData, addNotification } = useDemo();
  const { isAuthenticated, user } = useAuthSession();
  const [, navigate] = useLocation();
  const [selectedPlan, setSelectedPlan] = useState<SalonPlan | null>(() => {
    if (typeof window === "undefined") return "monthly";
    const q = new URLSearchParams(window.location.search).get("plan");
    if (q === "monthly" || q === "annual") return q;
    return "monthly";
  });
  const [name, setName] = useState("");
  const [ownerName, setOwnerName] = useState(user?.name ?? "");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [principalPin, setPrincipalPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (user?.name && !ownerName) setOwnerName(user.name);
    if (user?.phone && !phone) setPhone(user.phone);
  }, [ownerName, phone, user?.name, user?.phone]);

  useEffect(() => {
    if (selectedPlan && formRef.current) {
      formRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [selectedPlan]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedPlan) return;
    if (!isAuthenticated || !user) {
      navigate(`/connexion?next=${encodeURIComponent("/inscrire")}`);
      return;
    }
    const cleanPin = principalPin.replace(/\D/g, "");
    if (cleanPin.length < 4 || cleanPin.length > 6) {
      setPinError("Définissez un code PIN de 4 à 6 chiffres pour protéger le rôle Principale.");
      return;
    }
    setPinError("");
    setSubmitError("");
    setSubmitting(true);
    const pinHash = await hashPin(cleanPin);

    let salonCode = "";
    let dbId: number | undefined;
    let initialServices: Array<{ id: string; name: string; description: string; duration: number; price: number; category: "coiffure" | "maquillage" }> = [];
    const managerId = `m-${makeId().toLowerCase()}`;
    const cleanName = name.trim();
    const cleanOwner = ownerName.trim() || user.name || "Responsable salon";

    try {
      const created = await trpcClient.publicSalon.register.mutate({
        name: cleanName,
        city: city.trim(),
        address: address.trim(),
        phone: phone.trim(),
        plan: selectedPlan,
      });
      dbId = created.id;
      salonCode = created.code;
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

    const defaultTrialEnds = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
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
      requestedPlan: selectedPlan,
      trialEndsAt: defaultTrialEnds,
      trialActive: true,
      trialDaysRemaining: 30,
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

    const payment = {
      id: `pay-${makeId().toLowerCase()}`,
      salonCode,
      salonName: cleanName,
      plan: selectedPlan,
      amountXof: PLAN_DETAILS[selectedPlan].price,
      status: "pending" as const,
      method: "Wave" as const,
      paidAt: new Date().toISOString(),
    };

    setData(prev => ({
      ...prev,
      salons: [salon, ...prev.salons],
      managers: [...prev.managers, principalManager],
      payments: [payment, ...prev.payments],
      activeSalonCode: salonCode,
      activeManagerId: managerId,
    }));

    addNotification({
      title: "Salon activé · 1 mois gratuit offert",
      body: `${cleanName} (${salonCode}) est validé automatiquement ! Votre QR code fonctionne déjà sur tous les téléphones. L’administrateur activera votre pack ${PLAN_DETAILS[selectedPlan].name} dès réception du paiement.`,
      audience: "salon",
      salonCode,
      kind: "system",
      targetUrl: "/gestion",
    });

    navigate("/gestion?registered=1");
  };

  return (
    <div className="page-frame">
      <Header active="register" />
      <main className="register-page">
        <section className="pricing-section" aria-labelledby="pricing-title">
          <Link href="/" className="back-link"><ArrowLeft size={15} /> Retour à l’accueil</Link>
          <div className="pricing-heading">
            <span className="eyebrow">Étape 01 / 02 · 1 mois gratuit inclus</span>
            <h1 id="pricing-title">Testez 1 mois gratuit, puis <em>choisissez votre pack.</em></h1>
            <p>Votre adhésion et votre QR code sont validés automatiquement à l’inscription. Seule l’activation de votre paiement mensuel ou annuel est confirmée par l’administrateur.</p>
          </div>
          <div className="pricing-grid">
            {plans.map(planId => {
              const plan = PLAN_DETAILS[planId];
              const selected = selectedPlan === planId;
              return (
                <article key={planId} className={`pricing-card ${plan.featured ? "pricing-card-featured" : ""} ${selected ? "pricing-card-selected" : ""}`}>
                  <div className="pricing-card-top">
                    <span className="pricing-plan-name">{plan.name}</span>
                    {plan.badge && <span className="pricing-badge">{plan.badge}</span>}
                  </div>
                  <div className="pricing-price">
                    <strong>{formatMoney(plan.price)}</strong>
                    <span>{plan.period}</span>
                  </div>
                  <p className="pricing-summary">
                    {planId === "free"
                      ? "Pour lancer votre présence en ligne."
                      : planId === "monthly"
                        ? "5 gérantes avec leurs propres créneaux."
                        : "Clients illimités et 10 gérantes incluses toute l’année."}
                  </p>
                  <ul className="pricing-benefits">
                    <li><Check size={15} /><span><b>{formatClientLimit(planId)}</b></span></li>
                    <li><Check size={15} /><span><b>{plan.managerLimit} gérantes</b> avec créneaux individuels</span></li>
                    <li className={plan.featured ? "benefit-highlight" : "benefit-muted"}>
                      <Check size={15} /><span>{plan.featured ? "Mise en avant sur la page d’accueil" : "Affichage standard"}</span>
                    </li>
                    <li><Check size={15} /><span>Galerie photo avec durée de coiffure</span></li>
                    <li><Check size={15} /><span>Export QR code en PNG & PDF A5</span></li>
                  </ul>
                  <button
                    type="button"
                    className={`button ${selected ? "button-primary" : "button-secondary"} button-wide plan-choice-button`}
                    onClick={() => setSelectedPlan(planId)}
                  >
                    {selected ? <><Check size={15} /> Offre choisie</> : <>Choisir cette offre <ArrowRight size={15} /></>}
                  </button>
                </article>
              );
            })}
          </div>
          <div className="pricing-assumption">
            <ShieldCheck size={15} />
            <p>
              <b>Déjà inscrit ?</b> <Link href="/gestion" style={{ textDecoration: "underline", fontWeight: 600 }}>Ouvrir mon espace salon</Link>. Connectez-vous pour créer et gérer votre établissement.
            </p>
          </div>
        </section>

        {selectedPlan && (
          <div ref={formRef} className="form-page" id="salon-registration-form">
            <div className="form-aside">
              <span className="eyebrow">Étape 02 / 02</span>
              <h1>Votre salon est ouvert <em>immédiatement.</em></h1>
              <p>Votre adhésion est validée automatiquement avec <b>1 mois gratuit d’essai</b> : vos clientes peuvent scanner votre QR code dès aujourd’hui. Votre pack {PLAN_DETAILS[selectedPlan].name} sera activé par l’administrateur après paiement.</p>
              <div className="aside-benefits">
                <div><span><Scissors size={17} /></span><div><b>Votre vitrine en ligne</b><small>QR code imprimable en PDF ou PNG.</small></div></div>
                <div><span><Clock3 size={17} /></span><div><b>Créneaux par gérante</b><small>Chaque gérante gère ses disponibilités.</small></div></div>
                <div><span><ShieldCheck size={17} /></span><div><b>Espace privé</b><small>Un accès dédié pour piloter votre établissement.</small></div></div>
              </div>
            </div>
            <div className="form-panel">
              <div className="form-panel-top">
                <span className="form-step">OFFRE {PLAN_DETAILS[selectedPlan].name.toUpperCase()}</span>
                <span className="form-spark" aria-hidden="true"><Sparkles size={16} /></span>
              </div>
              <span className="eyebrow">Inscription du salon</span>
              <h2>Inscrire mon salon</h2>
              <p className="panel-subtitle">
                <b>{formatMoney(PLAN_DETAILS[selectedPlan].price)}{PLAN_DETAILS[selectedPlan].period}</b> · {formatClientLimit(selectedPlan)} · {PLAN_DETAILS[selectedPlan].managerLimit} gérantes
              </p>
              {PLAN_DETAILS[selectedPlan].paymentUrl && (
                <a
                  href={PLAN_DETAILS[selectedPlan].paymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="button button-secondary button-small"
                  style={{ marginBottom: 14, display: "inline-flex" }}
                >
                  Payer {formatMoney(PLAN_DETAILS[selectedPlan].price)} via SasPay <ArrowRight size={14} />
                </a>
              )}

              {!isAuthenticated ? (
                <div className="inline-otp-gate">
                  <ShieldCheck size={20} />
                  <div>
                    <b>Compte requis</b>
                    <p>Connectez-vous ou créez votre compte avant d’enregistrer votre salon.</p>
                  </div>
                  <Link href="/connexion?next=/inscrire" className="button button-primary button-wide">
                    Me connecter / m’inscrire <ArrowRight size={16} />
                  </Link>
                </div>
              ) : (
                <form className="stacked-form" onSubmit={submit}>
                  <label>Nom du salon<input required minLength={2} placeholder="Nom de votre salon" value={name} onChange={e => setName(e.target.value)} /></label>
                  <label>Votre prénom & nom (gérante principale)<input required minLength={2} placeholder="Prénom et nom" value={ownerName} onChange={e => setOwnerName(e.target.value)} /></label>
                  <div className="form-row">
                    <label>Ville<input required placeholder="Votre ville" value={city} onChange={e => setCity(e.target.value)} /></label>
                    <label>Téléphone<input required type="tel" placeholder="+221 77 000 00 00" value={phone} onChange={e => setPhone(e.target.value)} /></label>
                  </div>
                  <label>Adresse du salon<input required placeholder="Quartier, rue, numéro" value={address} onChange={e => setAddress(e.target.value)} /></label>
                  <label>
                    Code PIN du profil Principale (4 à 6 chiffres)
                    <input
                      required
                      type="password"
                      inputMode="numeric"
                      pattern="\d{4,6}"
                      maxLength={6}
                      placeholder="••••"
                      value={principalPin}
                      onChange={e => setPrincipalPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                  </label>
                  {pinError && <span className="form-message" role="alert">{pinError}</span>}
                  {submitError && <span className="form-message" role="alert">{submitError}</span>}
                  <label className="check-label"><input type="checkbox" required /><span>J’accepte les <Link href="/cgu">CGU</Link> et je confirme être autorisé·e à inscrire ce salon.</span></label>
                  <button className="button button-primary button-wide" type="submit" disabled={submitting}>
                    {submitting ? "Création en cours…" : <>Ouvrir mon espace <ArrowRight size={16} /></>}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
