import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowRight,
  Check,
  Clock3,
  Images,
  QrCode,
  Scissors,
  Store,
  Ticket,
  User,
} from "lucide-react";
import { Footer, Header } from "@/components/Site";
import { OfflineBanner } from "@/components/ScreenState";
import QrScannerModal, { extractSalonCodeFromQr } from "@/components/QrScannerModal";
import ClientReviewsCarousel from "@/components/ClientReviewsCarousel";
import {
  formatDuration,
  getLastTicketUrl,
  isSalonPlan,
  LAST_TICKET_KEY,
  normalizeServiceCategory,
  PLAN_DETAILS,
  readRecentSalons,
  sanitizeSafeUrl,
  useDemo,
} from "@/lib/demoStore";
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

  const recentShortcuts = useMemo(() => {
    const stored = readRecentSalons();
    if (stored.length > 0) {
      return stored.map(entry => {
        const live = approvedSalons.find(s => s.code.toUpperCase() === entry.code);
        return {
          code: entry.code,
          name: live?.name ?? entry.name,
          logoUrl: sanitizeSafeUrl(live?.logoUrl ?? entry.logoUrl),
        };
      });
    }
    return approvedSalons.slice(0, 4).map(salon => ({
      code: salon.code,
      name: salon.name,
      logoUrl: sanitizeSafeUrl(salon.logoUrl),
    }));
  }, [approvedSalons]);

  const galleryHighlights = approvedSalons
    .flatMap(salon =>
      salon.portfolioPhotos.map(photo => ({
        ...photo,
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
        const existing = prev.salons.find(s => s.code.toUpperCase() === remote.code.toUpperCase());
        const merged = {
          id: existing?.id ?? `salon-${remote.id}`,
          dbId: remote.id,
          name: remote.name,
          code: remote.code,
          city: remote.city,
          address: remote.address,
          phone: remote.phone,
          ownerOpenId: existing?.ownerOpenId,
          status: "approved" as const,
          submittedAt: existing?.submittedAt ?? new Date().toISOString().slice(0, 10),
          subscriptionExpiresAt: existing?.subscriptionExpiresAt,
          description: remote.description || existing?.description || "",
          plan: isSalonPlan(remote.plan) ? remote.plan : (existing?.plan ?? "free"),
          portfolioCategories: existing?.portfolioCategories ?? [],
          portfolioPhotos: existing?.portfolioPhotos ?? [],
          logoUrl: existing?.logoUrl,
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
          setCodeError(`Le salon « ${status.name || cleaned} » est en attente de validation.`);
        } else if (status.state === "unavailable") {
          setCodeError(`Le salon « ${cleaned} » est temporairement indisponible.`);
        } else {
          setCodeError(`Code « ${cleaned} » introuvable. Vérifiez le code ou scannez le QR.`);
        }
      } catch {
        setCodeError(`Code « ${cleaned} » introuvable. Vérifiez votre connexion.`);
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

        {/* Streamlined Wave-inspired Hero: giant QR action + direct code + one-tap recent salons */}
        <section className="hero-section hero-editorial">
          <div className="hero-copy">
            <span className="eyebrow">Votre beauté, à l’heure</span>
            <h1>
              Le bon salon.
              <br />
              <em>Le bon créneau.</em>
            </h1>
            <p className="hero-lead">
              Scannez le QR ou entrez le code du salon. Ticket confirmé aussitôt, sans compte.
            </p>

            {/* Fast Mobile-First Action Card (inspired by Wave Senegal) */}
            <div className="home-fast-card">
              <button
                type="button"
                className="button button-primary home-scan-cta nalia-touch-btn"
                onClick={() => setScannerOpen(true)}
              >
                <QrCode size={20} aria-hidden="true" />
                <span>Scanner le QR du salon</span>
              </button>

              <form className="code-search home-code-input" onSubmit={findSalon}>
                <input
                  value={code}
                  onChange={e => {
                    setCode(e.target.value);
                    if (codeError) setCodeError("");
                  }}
                  placeholder="Code salon (ex. NL-4821)"
                  aria-label="Code salon"
                  autoCapitalize="characters"
                  autoComplete="off"
                />
                <button type="submit" disabled={searchingCode} aria-label="Ouvrir le salon">
                  <ArrowRight size={19} aria-hidden="true" />
                </button>
              </form>

              {codeError && (
                <p className="nalia-error-box" role="alert">
                  {codeError}
                </p>
              )}

              <Link className="home-directory-link" href="/salon">
                Chercher un salon par ville ou nom <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {/* One-tap circular recent salons (Wave-style shortcuts) */}
            {recentShortcuts.length > 0 && (
              <div className="home-recents" aria-label="Salons récents">
                <span className="home-recents-label">Accès rapide</span>
                <div className="home-recents-row">
                  {recentShortcuts.map(salon => (
                    <Link
                      key={salon.code}
                      href={`/salon/${encodeURIComponent(salon.code)}`}
                      className="home-recent-chip"
                    >
                      <span className="home-recent-avatar">
                        {salon.logoUrl ? (
                          <img src={salon.logoUrl} alt={salon.name} loading="lazy" />
                        ) : (
                          salon.name.slice(0, 1).toUpperCase()
                        )}
                      </span>
                      <span className="home-recent-name">{salon.name}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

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
                  <Ticket size={14} aria-hidden="true" /> Ouvrir
                </span>
              </Link>
            )}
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
                <span>Sans création de compte</span>
                <strong>Ticket QR hors ligne · FCFA</strong>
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
                  <span><Clock3 size={12} aria-hidden="true" /> 10:30 — 11:15</span>
                </div>
                <span className="hero-ticket-qr"><QrCode size={32} aria-hidden="true" /></span>
              </div>
            </div>
          </div>
        </section>

        {/* Quiet Editorial Trust Bar */}
        <section className="trust-strip trust-strip-editorial" aria-label="Engagements NALIA">
          <div>
            <span><Check size={14} aria-hidden="true" /> Réservation immédiate</span>
            <span><Check size={14} aria-hidden="true" /> Ticket QR hors ligne</span>
            <span><Check size={14} aria-hidden="true" /> Galerie avec durée</span>
            <span><Check size={14} aria-hidden="true" /> Prix en FCFA</span>
          </div>
        </section>

        {/* Single-CTA Gallery Editorial Showcase */}
        <section className="home-modules-section" aria-labelledby="home-modules-title">
          <div className="featured-heading">
            <div>
              <span className="eyebrow">Signature NALIA</span>
              <h2 id="home-modules-title">Galerie coiffure &amp; maquillage.</h2>
            </div>
          </div>

          <div className="home-modules-grid home-modules-grid-single">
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
                <h3>Choisissez sur photo</h3>
                <p>
                  Chaque réalisation indique clairement son tarif et sa vraie durée avant de réserver.
                </p>
                <div className="home-module-cta-row">
                  <Link href="/galerie" className="button button-primary button-small">
                    <Images size={14} aria-hidden="true" /> Explorer la galerie
                  </Link>
                </div>
              </div>
            </article>
          </div>
        </section>

        {/* Animated, concise 10-review carousel */}
        <ClientReviewsCarousel />

        {/* Live Featured Approved Salons (no duplicate "Tout voir" button) */}
        {featuredSalons.length > 0 && (
          <section className="featured-section" aria-labelledby="featured-title">
            <div className="featured-heading">
              <div>
                <span className="eyebrow">Sélection</span>
                <h2 id="featured-title">Les salons mis en avant.</h2>
              </div>
            </div>
            <div className="featured-grid">
              {featuredSalons.map(salon => {
                const photo = salon.portfolioPhotos[0];
                const safeLogo = sanitizeSafeUrl(salon.logoUrl);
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
                      ) : safeLogo ? (
                        <img
                          src={safeLogo}
                          alt={`Logo de ${salon.name}`}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="featured-placeholder">
                          <Scissors size={24} aria-hidden="true" />
                        </span>
                      )}
                      {photo && safeLogo && (
                        <img
                          src={safeLogo}
                          alt={`Logo ${salon.name}`}
                          className="directory-logo-badge"
                          loading="lazy"
                        />
                      )}
                    </div>
                    <div className="featured-card-copy">
                      <div>
                        <b>{salon.name}</b>
                        <small>{salon.city} · Code {salon.code}</small>
                      </div>
                      <ArrowRight size={16} aria-hidden="true" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* Salon Owner Entry */}
        <section className="home-pro-banner" aria-labelledby="home-pro-title">
          <div className="home-pro-banner-copy">
            <span className="eyebrow">Espace professionnel</span>
            <h2 id="home-pro-title">Vous gérez un salon ?</h2>
            <p>
              Publiez votre logo, vos prestations et recevez vos réservations par QR code dès aujourd’hui.
            </p>
          </div>
          <div className="home-pro-banner-actions">
            <Link href="/inscrire" className="button button-primary">
              <Store size={16} aria-hidden="true" /> Inscrire mon salon
            </Link>
            <Link href="/gestion" className="button button-secondary">
              Espace salon
            </Link>
          </div>
        </section>

        {/* Clean 3-step editorial timeline (no repeated button) */}
        <section className="how-section">
          <div className="how-title">
            <span className="eyebrow">En 3 gestes</span>
            <h2>
              Du code au fauteuil.
              <br />
              <em>Sans détour.</em>
            </h2>
          </div>
          <div className="how-steps">
            <div className="how-step">
              <span className="step-no">01</span>
              <div className="step-line" />
              <h3>Scannez ou entrez le code</h3>
              <p>Ouvrez directement la fiche du salon et son logo.</p>
            </div>
            <div className="how-step">
              <span className="step-no">02</span>
              <div className="step-line" />
              <h3>Choisissez votre créneau</h3>
              <p>Prestation, durée réelle et heure libre en un clic.</p>
            </div>
            <div className="how-step">
              <span className="step-no">03</span>
              <div className="step-line" />
              <h3>Présentez le ticket QR</h3>
              <p>Disponible hors ligne avec rappel automatique.</p>
            </div>
          </div>
        </section>

        {/* Refined Closing Band — single unique action */}
        <section className="closing-cta closing-cta-editorial">
          <div>
            <span className="eyebrow">Déjà cliente ?</span>
            <h2>Retrouvez tous vos rendez-vous avec votre numéro.</h2>
          </div>
          <div className="closing-actions">
            <Link href="/profil" className="button button-light">
              <User size={16} aria-hidden="true" /> Mon espace client
            </Link>
          </div>
        </section>
      </main>
      <Footer />
      {scannerOpen && (
        <QrScannerModal
          title="Scanner le QR du salon"
          subtitle="Scannez l’affiche du salon ou entrez son code."
          placeholder="Ex. NL-4821"
          onDetected={handleQrDetected}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
}
