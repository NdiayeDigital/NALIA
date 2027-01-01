import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Clock3,
  Images,
  QrCode,
  Scissors,
  ShieldCheck,
  Store,
  Ticket,
  User,
  Users,
} from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { OfflineBanner } from "@/components/ScreenState";
import QrScannerModal, { extractSalonCodeFromQr } from "@/components/QrScannerModal";
import { formatDuration, getLastTicketUrl, isSalonPlan, LAST_TICKET_KEY, normalizeServiceCategory, PLAN_DETAILS, useDemo } from "@/lib/demoStore";
import { formatDateFr, formatTimeFr } from "@/lib/locale";
import { trpcClient } from "@/lib/trpcClient";

type SavedTicketPreview = {
  reference: string;
  token?: string;
  salonName: string;
  serviceName: string;
  startsAt: string;
  status?: string;
};

function readNextAppointment(): SavedTicketPreview | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LAST_TICKET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedTicketPreview;
    if (!parsed.reference || !parsed.salonName || parsed.status === "cancelled") return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function Home() {
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [, navigate] = useLocation();
  const { data, setData } = useDemo();
  const [searchingCode, setSearchingCode] = useState(false);
  const ticketUrl = getLastTicketUrl() ?? "/ticket";
  const nextAppt = readNextAppointment();

  const approvedSalons = data.salons.filter(salon => salon.status === "approved");
  const featuredSalons = approvedSalons
    .filter(salon => PLAN_DETAILS[salon.plan].featured)
    .slice(0, 3);

  const galleryHighlights = approvedSalons
    .flatMap(salon =>
      salon.portfolioPhotos.map(photo => ({
        ...photo,
        salonName: salon.name,
        salonCode: salon.code,
      })),
    )
    .slice(0, 4);

  const teamHighlights = approvedSalons
    .flatMap(salon =>
      data.managers
        .filter(m => m.salonCode === salon.code)
        .map(m => ({
          id: m.id,
          name: m.name,
          role: m.role,
          salonName: salon.name,
          salonCode: salon.code,
        })),
    )
    .slice(0, 4);

  const findSalon = async (event: React.FormEvent) => {
    event.preventDefault();
    setCodeError("");
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) {
      navigate("/salon");
      return;
    }
    const found = approvedSalons.find(s => s.code.toUpperCase() === cleaned);
    if (found) {
      navigate(`/salon/${encodeURIComponent(found.code)}`);
      return;
    }
    setSearchingCode(true);
    try {
      const remote = await trpcClient.publicSalon.byCode.query({ code: cleaned });
      setData(prev => {
        const merged = {
          id: `salon-${remote.id}`,
          dbId: remote.id,
          name: remote.name,
          code: remote.code,
          city: remote.city,
          address: remote.address,
          phone: remote.phone,
          status: "approved" as const,
          submittedAt: new Date().toISOString().slice(0, 10),
          description: remote.description || "",
          plan: isSalonPlan(remote.plan) ? remote.plan : "free",
          portfolioCategories: [],
          portfolioPhotos: [],
          services: remote.services.map(srv => ({
            id: String(srv.id),
            name: srv.name,
            description: srv.description || "Prestation réalisée sur rendez-vous.",
            duration: srv.duration,
            price: srv.price,
            category: normalizeServiceCategory(srv.category),
            active: true,
          })),
        };
        const others = prev.salons.filter(s => s.code.toUpperCase() !== remote.code.toUpperCase());
        return { ...prev, salons: [merged, ...others] };
      });
      navigate(`/salon/${encodeURIComponent(remote.code)}`);
    } catch {
      try {
        const status = await trpcClient.publicSalon.checkStatus.query({ code: cleaned });
        if (status.state === "pending") {
          setCodeError(`Le salon « ${status.name || cleaned} » est en attente de validation avant ouverture aux réservations.`);
        } else if (status.state === "unavailable") {
          setCodeError(`Le salon « ${cleaned} » est temporairement indisponible.`);
        } else {
          setCodeError(`Code « ${cleaned} » introuvable. Vérifiez le code du salon ou scannez son QR code.`);
        }
      } catch {
        setCodeError(`Code « ${cleaned} » introuvable. Vérifiez votre connexion ou scannez le QR code du salon.`);
      }
    } finally {
      setSearchingCode(false);
    }
  };

  const handleQrDetected = (raw: string) => {
    const parsed = extractSalonCodeFromQr(raw);
    setScannerOpen(false);
    if (parsed) navigate(`/salon/${encodeURIComponent(parsed)}`);
  };

  return (
    <div className="page-frame">
      <Header />
      <main>
        <OfflineBanner />
        {/* Flagship Editorial Split Hero */}
        <section className="hero-section hero-editorial">
          <div className="hero-copy">
            <span className="eyebrow">Votre beauté, à l’heure</span>
            <h1>
              Le bon salon.
              <br />
              <em>Le bon créneau.</em>
            </h1>
            <p className="hero-lead">
              Choisissez une prestation et réservez votre créneau sans créer de compte. Recevez votre ticket QR aussitôt, lisible même hors ligne.
            </p>
            <form className="code-search" onSubmit={findSalon}>
              <span className="search-icon">
                <QrCode size={18} aria-hidden="true" />
              </span>
              <input
                value={code}
                onChange={e => {
                  setCode(e.target.value);
                  if (codeError) setCodeError("");
                }}
                placeholder="Code salon"
                aria-label="Code salon"
              />
              <button type="submit" disabled={searchingCode} aria-label="Ouvrir le salon">
                <ArrowRight size={20} aria-hidden="true" />
              </button>
            </form>
            {codeError && (
              <p className="nalia-error-box" role="alert" style={{ marginTop: 10 }}>
                {codeError}
              </p>
            )}
            <p className="hero-micro-meta">
              Sans création de compte · Ticket QR hors ligne · Prix en FCFA
            </p>
            <div className="hero-actions">
              <button
                type="button"
                className="button button-primary nalia-touch-btn"
                onClick={() => setScannerOpen(true)}
              >
                <QrCode size={18} aria-hidden="true" /> Scanner QR
              </button>
              <Link className="button button-secondary nalia-touch-btn" href="/salon">
                Chercher un salon <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
            {nextAppt && (
              <Link
                href={ticketUrl}
                className="nalia-next-rdv-card"
                aria-label="Ouvrir mon prochain rendez-vous"
              >
                <div>
                  <span className="eyebrow">Prochain RDV</span>
                  <strong>{nextAppt.salonName}</strong>
                  <small className="nalia-tabular">
                    {nextAppt.serviceName} · {formatDateFr(nextAppt.startsAt)} à {formatTimeFr(nextAppt.startsAt)}
                  </small>
                </div>
                <span className="nalia-status-text">
                  <Ticket size={14} aria-hidden="true" /> Voir
                </span>
              </Link>
            )}

            {/* Clean, client-focused quick-access buttons */}
            <nav className="home-quick-buttons home-quick-buttons-4" aria-label="Accès rapides">
              <Link className="home-quick-btn home-quick-btn-accent" href="/galerie">
                <Images size={16} />
                <span>Galerie</span>
              </Link>
              <Link className="home-quick-btn home-quick-btn-accent" href="/equipe">
                <Users size={16} />
                <span>Équipe</span>
              </Link>
              <Link className="home-quick-btn" href={ticketUrl}>
                <Ticket size={16} />
                <span>Mon ticket</span>
              </Link>
              <Link className="home-quick-btn" href="/profil">
                <User size={16} />
                <span>Profil</span>
              </Link>
            </nav>
          </div>

          <div className="hero-editorial-media" aria-label="Ambiance salon et aperçu du ticket QR">
            <div className="hero-photo-frame">
              <img
                src="/editorial/hero-salon.jpg"
                alt="Intérieur lumineux d’un salon de coiffure moderne"
                fetchPriority="high"
                decoding="async"
                referrerPolicy="no-referrer"
              />
              <div className="hero-photo-scrim" aria-hidden="true" />
              <div className="hero-photo-caption">
                <span>Rendez-vous &amp; gestion de salon</span>
                <strong>Réservation fluide · Ticket QR</strong>
              </div>
            </div>
            <div className="hero-floating-ticket">
              <div className="hero-ticket-top">
                <span className="mini-brand">
                  <img src="/brand/nalia-app-icon.png" alt="" className="mini-brand-icon" />
                  NALIA
                </span>
                <span className="hero-ticket-state">Confirmé</span>
              </div>
              <div className="hero-ticket-row">
                <div>
                  <small>Rendez-vous QR</small>
                  <strong>Prestation &amp; horaire</strong>
                  <span><Clock3 size={12} /> 10:30 — 11:15</span>
                </div>
                <span className="hero-ticket-qr"><QrCode size={32} /></span>
              </div>
            </div>
          </div>
        </section>

        {/* Quiet Editorial Trust Bar */}
        <section className="trust-strip trust-strip-editorial" aria-label="Engagements NALIA">
          <div>
            <span><Check size={14} /> Réservation immédiate</span>
            <span><Check size={14} /> Ticket QR hors-ligne</span>
            <span><Check size={14} /> Galerie avec durée</span>
            <span><Check size={14} /> Accès équipe par PIN</span>
          </div>
        </section>

        {/* Visible Gallery & Team Editorial Showcase */}
        <section className="home-modules-section" aria-labelledby="home-modules-title">
          <div className="featured-heading">
            <div>
              <span className="eyebrow">Signature NALIA</span>
              <h2 id="home-modules-title">Galerie &amp; Équipe.</h2>
            </div>
            <div className="home-modules-actions">
              <Link className="button button-primary button-small" href="/galerie">
                <Images size={15} /> Voir la Galerie
              </Link>
              <Link className="button button-secondary button-small" href="/equipe">
                <Users size={15} /> Voir l’Équipe
              </Link>
            </div>
          </div>

          <div className="home-modules-grid">
            <article className="home-module-card home-module-editorial" id="galerie-apercu">
              {galleryHighlights.length > 0 ? (
                <div className="home-mini-gallery">
                  {galleryHighlights.map(photo => (
                    <Link
                      key={photo.id}
                      href={`/salon/${photo.salonCode}`}
                      className="home-mini-photo"
                    >
                      <img src={photo.imageUrl} alt={photo.title} loading="lazy" referrerPolicy="no-referrer" />
                      <span>{formatDuration(photo.durationMinutes)}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="home-editorial-duo">
                  <figure>
                    <img
                      src="/editorial/editorial-braids.jpg"
                      alt="Inspiration coiffure tresses knotless"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <figcaption>Coiffure · Durée liée</figcaption>
                  </figure>
                  <figure>
                    <img
                      src="/editorial/editorial-makeup.jpg"
                      alt="Inspiration maquillage lumineux naturel"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                    <figcaption>Maquillage · Durée libre</figcaption>
                  </figure>
                </div>
              )}
              <div className="home-module-body">
                <h3>Galerie coiffure &amp; maquillage</h3>
                <p>
                  Présentez vos vraies réalisations. Chaque photo s’associe à une prestation
                  (tarif &amp; durée) ou à une durée personnalisée.
                </p>
                <div className="home-module-cta-row">
                  <Link href="/galerie" className="button button-primary button-small">
                    <Images size={14} /> Explorer la galerie
                  </Link>
                  <Link href="/salon" className="text-link">
                    Trouver un salon <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            </article>

            <article className="home-module-card home-module-editorial" id="equipe-apercu">
              {teamHighlights.length > 0 ? (
                <div className="home-mini-team">
                  {teamHighlights.map(member => (
                    <Link
                      key={member.id}
                      href={`/salon/${member.salonCode}`}
                      className="home-mini-member"
                    >
                      <span className="home-member-avatar">{member.name.slice(0, 1).toUpperCase()}</span>
                      <div>
                        <b>{member.name}</b>
                        <small>{member.role} · {member.salonName}</small>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="home-editorial-single">
                  <img
                    src="/editorial/editorial-team.jpg"
                    alt="Coiffeuse professionnelle réalisant une prestation en salon"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <div className="home-editorial-scrim" aria-hidden="true" />
                  <span className="home-editorial-label">
                    Principale · Planning · Accueil · Clientèle · Catalogue
                  </span>
                </div>
              )}
              <div className="home-module-body">
                <h3>Équipe &amp; espaces par rôle</h3>
                <p>
                  Chaque membre accède uniquement aux outils de son rôle via un sélecteur
                  de profil protégé par code PIN chiffré.
                </p>
                <div className="home-module-cta-row">
                  <Link href="/equipe" className="button button-primary button-small">
                    <Users size={14} /> Découvrir l’équipe
                  </Link>
                  <Link href="/inscrire" className="text-link">
                    Voir les offres <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            </article>
          </div>
        </section>

        {/* Live Featured Approved Salons (renders ONLY when real approved salons exist) */}
        {featuredSalons.length > 0 && (
          <section className="featured-section" aria-labelledby="featured-title">
            <div className="featured-heading">
              <div>
                <span className="eyebrow">Sélection</span>
                <h2 id="featured-title">Les salons mis en avant.</h2>
              </div>
              <Link className="text-link" href="/salon">
                Tout voir <ArrowRight size={14} />
              </Link>
            </div>
            <div className="featured-grid">
              {featuredSalons.map(salon => {
                const photo = salon.portfolioPhotos[0];
                return (
                  <Link className="featured-card" href={`/salon/${salon.code}`} key={salon.id}>
                    <div className="featured-photo">
                      {photo ? (
                        <img
                          src={photo.imageUrl}
                          alt={`Coiffure proposée par ${salon.name}`}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="featured-placeholder">
                          <Scissors size={24} />
                        </span>
                      )}
                    </div>
                    <div className="featured-card-copy">
                      <div>
                        <b>{salon.name}</b>
                        <small>{salon.city} · Code {salon.code}</small>
                      </div>
                      <ArrowRight size={16} />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* Quiet Salon Owner Entry (plans are chosen during salon registration) */}
        <section className="home-pro-banner" aria-labelledby="home-pro-title">
          <div className="home-pro-banner-copy">
            <span className="eyebrow">Espace professionnel</span>
            <h2 id="home-pro-title">Vous gérez un salon de coiffure ou de maquillage ?</h2>
            <p>
              Inscrivez votre salon et choisissez votre forfait au moment de l’inscription pour
              publier vos prestations, votre galerie et recevoir vos réservations par QR code.
            </p>
          </div>
          <div className="home-pro-banner-actions">
            <Link href="/inscrire" className="button button-primary">
              <Store size={16} /> Inscrire mon salon
            </Link>
            <Link href="/gestion" className="button button-secondary">
              Accéder à mon espace
            </Link>
          </div>
        </section>

        {/* How it works — clean 3-step editorial timeline */}
        <section className="how-section">
          <div className="how-title">
            <span className="eyebrow">Simple comme bonjour</span>
            <h2>
              Du code au rendez-vous.
              <br />
              <em>Sans détour.</em>
            </h2>
            <Link href="/salon" className="text-link">
              Trouver un salon <ArrowUpRight size={15} />
            </Link>
          </div>
          <div className="how-steps">
            <div className="how-step">
              <span className="step-no">01</span>
              <div className="step-line" />
              <h3>Entrez le code ou scannez</h3>
              <p>Le code unique ou le QR du salon vous conduit directement à son espace.</p>
            </div>
            <div className="how-step">
              <span className="step-no">02</span>
              <div className="step-line" />
              <h3>Choisissez votre moment</h3>
              <p>Parcourez la galerie, les durées réelles et réservez votre créneau favori.</p>
            </div>
            <div className="how-step">
              <span className="step-no">03</span>
              <div className="step-line" />
              <h3>Présentez votre ticket QR</h3>
              <p>Sauvegardé hors-ligne sur votre téléphone avec rappel calendrier 2 h avant.</p>
            </div>
          </div>
        </section>

        {/* Refined Closing Band */}
        <section className="closing-cta closing-cta-editorial">
          <div>
            <span className="eyebrow">Prêt pour le prochain rendez-vous ?</span>
            <h2>Votre salon, sublimé chaque jour.</h2>
            <p className="closing-sub">
              <ShieldCheck size={14} /> Réservation simple et rapide · <CalendarDays size={14} /> Ticket QR &amp; rappels inclus
            </p>
          </div>
          <div className="closing-actions">
            <Link href="/inscrire" className="button button-light">
              Voir les offres salons <ArrowUpRight size={16} />
            </Link>
            <Link href="/profil" className="button closing-outline-btn">
              Mon profil client
            </Link>
          </div>
        </section>
      </main>
      <Footer />
      {scannerOpen && (
        <QrScannerModal
          title="Scanner le QR du salon"
          subtitle="Scannez l’affiche QR du salon ou saisissez son code pour réserver."
          placeholder="Ex. NL-4821"
          onDetected={handleQrDetected}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
