import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, ArrowRight, BadgeCheck, Check, Clock3, Copy, Scissors, ShieldCheck } from "lucide-react";
import { DemoNote, Footer, Header } from "@/components/Site";
import { formatMoney, makeId, PLAN_DETAILS, useDemo, type SalonPlan } from "@/lib/demoStore";

const plans: SalonPlan[] = ["free", "monthly", "annual"];

export default function Register() {
  const { data, setData } = useDemo();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(window.location.search);
  const submittedId = params.get("salon");
  const submitted = data.salons.find(s => s.id === submittedId);
  const [selectedPlan, setSelectedPlan] = useState<SalonPlan | null>(null);
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [copied, setCopied] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedPlan && !submitted) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selectedPlan, submitted]);

  const choosePlan = (plan: SalonPlan) => setSelectedPlan(plan);
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedPlan) return;
    const salon = {
      id: `salon-${makeId().toLowerCase()}`,
      name: name.trim(),
      code: makeId(),
      city: city.trim(),
      address: address.trim(),
      phone: phone.trim(),
      status: "pending" as const,
      submittedAt: new Date().toISOString().slice(0, 10),
      description: "Votre prochain rendez-vous, dans un espace pensé pour vous.",
      services: [{ id: "service-coupe", name: "Coupe & coiffage", description: "Une prestation personnalisée.", duration: 45, price: 10000, category: "coiffure" as const }],
      plan: selectedPlan,
      portfolioCategories: ["Tresses"],
      portfolioPhotos: [],
    };
    setData(prev => ({ ...prev, salons: [salon, ...prev.salons] }));
    navigate(`/inscrire?salon=${salon.id}`);
  };
  const copyCode = async () => {
    await navigator.clipboard?.writeText(submitted?.code ?? "");
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return <div className="page-frame">
    <Header active="register"/>
    <main className="register-page">
      {!submitted && <section className="pricing-section" aria-labelledby="pricing-title">
        <Link href="/" className="back-link"><ArrowLeft size={15}/> Retour à l’accueil</Link>
        <div className="pricing-heading">
          <span className="eyebrow">Espace professionnel</span>
          <h1 id="pricing-title">Une offre adaptée à <em>votre salon.</em></h1>
          <p>Comparez les formules avant d’envoyer votre demande d’inscription.</p>
        </div>
        <div className="pricing-grid">
          {plans.map(planId => {
            const plan = PLAN_DETAILS[planId];
            const selected = selectedPlan === planId;
            return <article key={planId} className={`pricing-card ${plan.featured ? "pricing-card-featured" : ""} ${selected ? "pricing-card-selected" : ""}`}>
              <div className="pricing-card-top"><span className="pricing-plan-name">{plan.name}</span>{plan.badge && <span className="pricing-badge">{plan.badge}</span>}</div>
              <div className="pricing-price"><strong>{formatMoney(plan.price)}</strong><span>{plan.period}</span></div>
              <p className="pricing-summary">{planId === "free" ? "Pour lancer votre présence en ligne." : planId === "monthly" ? "Pour développer votre clientèle au mois." : "Un engagement annuel au tarif indiqué."}</p>
              <ul className="pricing-benefits">
                <li><Check size={15}/><span>Jusqu’à <b>{plan.clientLimit} nouveaux clients / mois</b></span></li>
                <li><Check size={15}/><span><b>{plan.managerLimit} gestionnaires</b> au total*</span></li>
                <li className={plan.featured ? "benefit-highlight" : "benefit-muted"}><Check size={15}/><span>{plan.featured ? "Mise en avant sur la page d’accueil" : "Affichage standard"}</span></li>
                <li><Check size={15}/><span>Galerie photo de coiffures et catégories</span></li>
              </ul>
              <button type="button" className={`button ${selected ? "button-primary" : "button-secondary"} button-wide plan-choice-button`} onClick={() => choosePlan(planId)}>
                {selected ? <><Check size={15}/> Offre choisie</> : <>Choisir cette offre <ArrowRight size={15}/></>}
              </button>
            </article>;
          })}
        </div>
        <div className="pricing-assumption"><ShieldCheck size={15}/><p><b>Tarifs de démonstration — aucun paiement demandé.</b> Hypothèses à confirmer avant facturation : le pack à 10 000 FCFA est affiché par mois, le responsable principal est inclus dans le nombre de gestionnaires et le quota compte les nouveaux clients uniques du mois. L’offre annuelle reprend ici les avantages du pack mensuel.</p></div>
      </section>}

      {(selectedPlan || submitted) ? <div ref={formRef} className="form-page" id="salon-registration-form">
        <div className="form-aside">
          <Link href="/" className="back-link"><ArrowLeft size={15}/> Retour à l’accueil</Link>
          <span className="eyebrow">Espace professionnel</span>
          <h1>Votre salon mérite une journée <em>bien organisée.</em></h1>
          <p>Inscrivez votre salon. Notre équipe vérifie chaque demande avant sa mise en ligne.</p>
          <div className="aside-benefits">
            <div><span><Scissors size={17}/></span><div><b>Votre vitrine en ligne</b><small>Un lien et un code simples à partager.</small></div></div>
            <div><span><Clock3 size={17}/></span><div><b>Vos rendez-vous au même endroit</b><small>Prestations, équipe et planning réunis.</small></div></div>
            <div><span><ShieldCheck size={17}/></span><div><b>Validation avant publication</b><small>Votre salon est publié après vérification.</small></div></div>
          </div>
          <div className="aside-note">Une question ? Les coordonnées d’assistance seront communiquées au lancement.</div>
        </div>
        <div className="form-panel">
          <div className="form-panel-top"><span className="form-step">{submitted ? "DEMANDE ENVOYÉE" : "ÉTAPE 02 / 02"}</span><span className="form-spark">✳</span></div>
          {submitted ? <div className="success-state">
            <span className="success-icon"><BadgeCheck size={26}/></span>
            <span className="eyebrow">C’est bien reçu</span>
            <h2>{submitted.name}</h2>
            <p>Votre demande est en attente de validation par l’équipe NALIA. L’offre choisie est <b>{PLAN_DETAILS[submitted.plan].name}</b> ({formatMoney(PLAN_DETAILS[submitted.plan].price)}{PLAN_DETAILS[submitted.plan].period}).</p>
            <div className="pending-banner"><span className="pending-dot"/><div><b>En cours de vérification</b><small>Votre salon sera visible après validation.</small></div></div>
            <div className="generated-code"><div><small>VOTRE CODE DE SALON</small><strong>{submitted.code}</strong></div><button onClick={copyCode} aria-label="Copier le code"><Copy size={16}/>{copied ? "Copié" : "Copier"}</button></div>
            <Link href="/admin" className="text-link">Voir la file de validation (démo) <ArrowRight size={15}/></Link>
            <div className="demo-warning">Mode démonstration : la demande et l’offre sont enregistrées dans ce navigateur uniquement. Pas de paiement ni de compte salon. L’approbation réelle exige une validation authentifiée côté serveur.</div>
          </div> : <>
            <span className="eyebrow">On fait connaissance ?</span>
            <h2>Inscrire mon salon</h2>
            <p className="panel-subtitle">Offre choisie : <b>{selectedPlan ? PLAN_DETAILS[selectedPlan].name : "—"}</b>. Quelques informations pour commencer.</p>
            <form className="stacked-form" onSubmit={submit}>
              <label>Nom du salon<input required minLength={2} placeholder="Ex. Maison Nia" value={name} onChange={e => setName(e.target.value)}/></label>
              <div className="form-row">
                <label>Ville<input required placeholder="Dakar" value={city} onChange={e => setCity(e.target.value)}/></label>
                <label>Téléphone<input required type="tel" placeholder="+221 77 000 00 00" value={phone} onChange={e => setPhone(e.target.value)}/></label>
              </div>
              <label>Adresse du salon<input required placeholder="Quartier, rue, numéro" value={address} onChange={e => setAddress(e.target.value)}/></label>
              <label className="check-label"><input type="checkbox" required/><span>Je confirme être autorisé·e à inscrire ce salon.</span></label>
              <button className="button button-primary button-wide" type="submit">Envoyer pour validation <ArrowRight size={16}/></button>
              <p className="form-legal">Aucun paiement n’est demandé dans la maquette. Les conditions et règles commerciales restent à confirmer avant lancement.</p>
            </form>
            <button className="text-link change-plan" type="button" onClick={() => { setSelectedPlan(null); window.scrollTo({ top: 0, behavior: "smooth" }); }}><ArrowLeft size={14}/> Revoir les offres</button>
          </>}
          <DemoNote/>
        </div>
      </div> : <div className="pricing-next-step"><span className="pricing-next-icon"><ArrowRight size={17}/></span><div><b>Choisissez une offre pour continuer</b><small>Le formulaire d’inscription apparaîtra ensuite.</small></div></div>}
    </main>
    <Footer/>
  </div>;
}
