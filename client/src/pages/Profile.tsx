import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  Crown,
  Heart,
  Images,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
  Ticket,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { Footer, Header } from "@/components/Site";
import PinResetBanner from "@/components/PinResetBanner";
import { useAuthSession } from "@/contexts/AuthContext";
import {
  clearClientProfile,
  readClientProfile,
  saveClientProfile,
  toggleFavoriteSalon,
} from "@/lib/clientProfile";
import {
  formatDate,
  formatMoney,
  LAST_TICKET_KEY,
  PLAN_DETAILS,
  useDemo,
} from "@/lib/demoStore";
import { clearOnboardingChoice } from "@/lib/onboarding";
import { trpcClient } from "@/lib/trpcClient";

type OfflineTicketSummary = {
  reference: string;
  token?: string;
  salonCode: string;
  salonName: string;
  serviceName: string;
  price: number;
  startsAt: string;
  status: string;
};

const STYLE_OPTIONS = [
  "Tresses & nattes",
  "Lissage & brushing",
  "Coupe & coiffage",
  "Soins capillaires",
  "Perruques & tissages",
  "Maquillage",
  "Autre",
];

function readOfflineTicket(): OfflineTicketSummary | null {
  try {
    const raw = localStorage.getItem(LAST_TICKET_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as OfflineTicketSummary;
  } catch {
    return null;
  }
}

export default function ProfilePage() {
  const { isAuthenticated } = useAuthSession();
  return isAuthenticated ? <ProfileInner /> : <GuestProfileView />;
}

function GuestProfileView() {
  const [, navigate] = useLocation();
  const offlineTicket = useMemo(() => readOfflineTicket(), []);

  const handleSwitchProfile = () => {
    clearOnboardingChoice();
    navigate("/bienvenue");
  };

  return (
    <div className="page-frame">
      <Header />
      <main className="profile-page">
        <div className="profile-topline">
          <Link href="/" className="back-link">
            <ArrowLeft size={15} /> Retour à l’accueil
          </Link>
          <Link href="/connexion?next=%2Fprofil" className="button button-primary button-small">
            <LogIn size={14} /> Se connecter
          </Link>
        </div>

        <section className="profile-hero-card guest-profile-hero">
          <div className="profile-avatar-lg" aria-hidden="true">
            <User size={28} />
          </div>
          <div className="profile-hero-copy">
            <span className="profile-verified-badge">
              <Sparkles size={13} /> Espace invité
            </span>
            <h1>Explorez librement NALIA</h1>
            <p className="guest-hero-lead">
              Vous pouvez réserver sans compte. Si vous avez protégé votre numéro depuis un ticket QR,
              connectez-vous simplement avec votre téléphone et votre code PIN à 4 chiffres.
            </p>
          </div>
          <div className="profile-hero-actions">
            <Link href="/connexion?next=%2Fprofil" className="button button-primary button-small">
              <LogIn size={14} /> Se connecter
            </Link>
            <Link href="/salon" className="button button-secondary button-small">
              Trouver un salon
            </Link>
          </div>
        </section>

        <div className="guest-profile-grid">
          <section className="panel data-panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">SANS CONNEXION</span>
                <h2>Accès direct &amp; ticket hors-ligne</h2>
              </div>
              <QrCode size={18} />
            </div>

            {offlineTicket ? (
              <div className="profile-booking-list" style={{ marginBottom: 18 }}>
                <div className="profile-booking-row">
                  <div>
                    <b>{offlineTicket.serviceName}</b>
                    <small>{offlineTicket.salonName} · Réf. {offlineTicket.reference}</small>
                    <span className="profile-status-pill profile-status-confirmed">
                      Ticket hors-ligne prêt · {formatMoney(offlineTicket.price)}
                    </span>
                  </div>
                  <Link href="/ticket" className="button button-primary button-small">
                    <QrCode size={13} /> Ouvrir
                  </Link>
                </div>
              </div>
            ) : (
              <p className="profile-panel-note">
                Aucun ticket QR n’est encore enregistré sur cet appareil. Dès votre première
                réservation, il restera consultable ici même sans réseau.
              </p>
            )}

            <div className="profile-menu-list" aria-label="Raccourcis rapides">
              <Link href="/salon" className="profile-menu-row">
                <span className="profile-menu-icon" aria-hidden="true"><Store size={18} /></span>
                <span className="profile-menu-copy">
                  <b>Trouver un salon</b>
                  <small>Recherche par nom, ville ou scan QR</small>
                </span>
                <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
              </Link>
              <Link href="/galerie" className="profile-menu-row">
                <span className="profile-menu-icon" aria-hidden="true"><Images size={18} /></span>
                <span className="profile-menu-copy">
                  <b>Galerie beauté</b>
                  <small>Coiffures, maquillage &amp; durées</small>
                </span>
                <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
              </Link>
              <Link href="/equipe" className="profile-menu-row">
                <span className="profile-menu-icon" aria-hidden="true"><Users size={18} /></span>
                <span className="profile-menu-copy">
                  <b>Équipe &amp; rôles</b>
                  <small>Organisation &amp; espaces PIN</small>
                </span>
                <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
              </Link>
              <Link href="/ticket" className="profile-menu-row">
                <span className="profile-menu-icon" aria-hidden="true"><Ticket size={18} /></span>
                <span className="profile-menu-copy">
                  <b>Mon ticket QR</b>
                  <small>Accès rapide même sans réseau</small>
                </span>
                <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
              </Link>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginTop: 14 }}>
              <p className="guest-pro-note" style={{ margin: 0 }}>
                Vous êtes gérante d’un salon ? <Link href="/inscrire">Inscrire mon salon</Link>
              </p>
              <button
                type="button"
                className="button button-quiet button-small"
                onClick={handleSwitchProfile}
              >
                <RefreshCw size={14} aria-hidden="true" /> Changer de profil
              </button>
            </div>
          </section>

          <section className="panel data-panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">AVANTAGES DU COMPTE</span>
                <h2>Débloquer mon profil complet</h2>
              </div>
              <ShieldCheck size={18} />
            </div>
            <ul className="profile-security-list">
              <li>
                <Check size={14} />
                <span>Pré-remplissage automatique de vos prochaines réservations.</span>
              </li>
              <li>
                <Check size={14} />
                <span>Enregistrement de vos salons favoris en un tap.</span>
              </li>
              <li>
                <Check size={14} />
                <span>Historique de vos rendez-vous et accès rapide à vos tickets QR.</span>
              </li>
              <li>
                <Check size={14} />
                <span>Accès simple et rapide à votre espace personnel.</span>
              </li>
            </ul>
            <Link
              href="/connexion?next=%2Fprofil"
              className="button button-primary button-wide"
              style={{ marginTop: 18 }}
            >
              <LogIn size={15} /> Créer ou ouvrir mon compte
            </Link>
            <div className="profile-legal-links">
              <Link href="/confidentialite">Confidentialité</Link>
              <Link href="/cgu">CGU</Link>
              <Link href="/cookies">Cookies</Link>
            </div>
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
}

function ProfileInner() {
  const { user, logout } = useAuthSession();
  const { data } = useDemo();
  const [, navigate] = useLocation();

  const saved = useMemo(() => readClientProfile(user?.openId), [user?.openId]);
  const [fullName, setFullName] = useState(saved?.fullName || user?.name || "");
  const [phone, setPhone] = useState(saved?.phone || user?.phone || "");
  const [email, setEmail] = useState(saved?.email || user?.email || "");
  const [city, setCity] = useState(saved?.city || "");
  const [preferredStyle, setPreferredStyle] = useState(saved?.preferredStyle || "");
  const [notes, setNotes] = useState(saved?.notes || "");
  const [notice, setNotice] = useState("");
  const [updatedAt, setUpdatedAt] = useState(saved?.updatedAt || "");
  const [favCodes, setFavCodes] = useState<string[]>(saved?.favoriteSalonCodes ?? []);
  const [serverBookings, setServerBookings] = useState<Array<{
    id: string;
    salonCode: string;
    salonName: string;
    serviceName: string;
    price: number;
    date: string;
    time: string;
    status: string;
    ticketToken?: string;
  }>>([]);

  useEffect(() => {
    if (!user) return;
    const current = readClientProfile(user.openId);
    setFullName(current?.fullName || user.name || "");
    setPhone(current?.phone || user.phone || "");
    setEmail(current?.email || user.email || "");
    setCity(current?.city || "");
    setPreferredStyle(current?.preferredStyle || "");
    setNotes(current?.notes || "");
    setUpdatedAt(current?.updatedAt || "");
    setFavCodes(current?.favoriteSalonCodes ?? []);
  }, [user]);

  useEffect(() => {
    if (!user?.phone) {
      setServerBookings([]);
      return;
    }
    let active = true;
    trpcClient.booking.myBookings
      .query()
      .then(rows => {
        if (!active) return;
        setServerBookings(
          rows.map(row => {
            const iso = String(row.startsAt);
            return {
              id: row.reference,
              salonCode: row.salonCode,
              salonName: row.salonName,
              serviceName: row.serviceName,
              price: row.price,
              date: iso.slice(0, 10),
              time: iso.slice(11, 16),
              status: row.status,
            };
          }),
        );
      })
      .catch(() => {
        if (active) setServerBookings([]);
      });
    return () => {
      active = false;
    };
  }, [user?.phone]);

  const favoriteSalons = useMemo(
    () =>
      favCodes
        .map(c => data.salons.find(s => s.code.toUpperCase() === c.toUpperCase()))
        .filter((s): s is NonNullable<typeof s> => Boolean(s)),
    [data.salons, favCodes],
  );

  const userSalon = useMemo(() => {
    if (!user) return null;
    return (
      data.salons.find(s => s.ownerOpenId === user.openId) ??
      (data.activeSalonCode
        ? data.salons.find(s => s.code === data.activeSalonCode)
        : null) ??
      null
    );
  }, [data.activeSalonCode, data.salons, user]);

  const myBookings = useMemo(() => {
    if (!user) return [];
    // Only match authenticated openId or the server-verified phone on the account
    const verifiedPhone = (user.phone || "").replace(/\D/g, "");
    const localMatches = data.bookings.filter(b => {
      if (b.clientOpenId && b.clientOpenId === user.openId) return true;
      if (verifiedPhone.length >= 8 && b.clientPhone.replace(/\D/g, "") === verifiedPhone) return true;
      return false;
    });
    const byId = new Map<string, {
      id: string;
      salonCode: string;
      salonName: string;
      serviceName: string;
      price: number;
      date: string;
      time: string;
      status: string;
      ticketToken?: string;
    }>();
    for (const row of serverBookings) {
      byId.set(row.id.toUpperCase(), row);
    }
    for (const row of localMatches) {
      byId.set(row.id.toUpperCase(), row);
    }
    return Array.from(byId.values()).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  }, [data.bookings, serverBookings, user]);

  const offlineTicket = useMemo(() => readOfflineTicket(), []);

  const upcomingBooking = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    return myBookings
      .filter(b => b.status === "confirmed" && b.date >= todayIso)
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0] ?? null;
  }, [myBookings]);

  const lastSalonName = myBookings[0]?.salonName || offlineTicket?.salonName || "—";
  const activePlan = userSalon?.plan ?? "free";
  const displayInitial = ((fullName || user?.name || "N").trim()[0] || "N").toUpperCase();

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(""), 2800);
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;
    const result = saveClientProfile(user.openId, {
      fullName,
      phone,
      email,
      city,
      preferredStyle,
      notes,
    });
    setUpdatedAt(result.updatedAt);
    flashNotice("Vos informations personnelles ont été enregistrées.");
  };

  const handleResetLocal = () => {
    if (!user) return;
    clearClientProfile(user.openId);
    setCity("");
    setPreferredStyle("");
    setNotes("");
    setUpdatedAt("");
    flashNotice("Préférences locales effacées.");
  };

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  const statusLabel = (st: string) => {
    if (st === "checked_in") return "Pointé";
    if (st === "cancelled") return "Annulé";
    return "Confirmé";
  };

  return (
    <div className="page-frame">
      <Header />
      <main className="profile-page">
        <div className="profile-topline">
          <Link href="/" className="back-link">
            <ArrowLeft size={15} /> Retour à l’accueil
          </Link>
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={handleLogout}
          >
            <LogOut size={14} /> Se déconnecter
          </button>
        </div>

        <PinResetBanner />

        {/* Hero Identity Card */}
        <section className="profile-hero-card">
          <div className="profile-avatar-lg" aria-hidden="true">
            {displayInitial}
          </div>
          <div className="profile-hero-copy">
            <span className="profile-verified-badge">
              <ShieldCheck size={13} /> Compte vérifié
            </span>
            <h1>{fullName || user?.name || "Client NALIA"}</h1>
            <div className="profile-hero-meta">
              {(email || user?.email) && (
                <span><Mail size={13} /> {email || user?.email}</span>
              )}
              {(phone || user?.phone) && (
                <span><Phone size={13} /> {phone || user?.phone}</span>
              )}
              {city && (
                <span><MapPin size={13} /> {city}</span>
              )}
            </div>
          </div>
          <div className="profile-hero-actions">
            {user?.role === "admin" && (
              <>
                <button
                  type="button"
                  className="button button-primary button-small"
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      window.location.hash = "#admin";
                    }
                  }}
                >
                  <ShieldCheck size={14} /> Passer en espace Admin
                </button>
                <Link href="/gestion" className="button button-secondary button-small">
                  <Store size={14} /> Mon salon
                </Link>
              </>
            )}
            <Link href="/ticket" className={`button ${user?.role === "admin" ? "button-secondary" : "button-primary"} button-small`}>
              <QrCode size={14} /> Mon ticket
            </Link>
            <Link href="/salon" className="button button-secondary button-small">
              Réserver <ArrowRight size={14} />
            </Link>
          </div>
        </section>

        {/* KPI Strip */}
        <section className="profile-stats-grid" aria-label="Résumé de votre compte">
          <div className="profile-stat-card">
            <CalendarDays size={18} />
            <span>Rendez-vous</span>
            <b>{String(myBookings.length).padStart(2, "0")}</b>
          </div>
          <div className="profile-stat-card">
            <Ticket size={18} />
            <span>Prochain RDV</span>
            <b>{upcomingBooking ? formatDate(upcomingBooking.date) : "Aucun"}</b>
          </div>
          <div className="profile-stat-card">
            <Store size={18} />
            <span>Dernier salon</span>
            <b className="profile-stat-ellipsis">{lastSalonName}</b>
          </div>
          {userSalon ? (
            <div className="profile-stat-card profile-stat-plan">
              <Crown size={18} />
              <span>Forfait salon</span>
              <b>{PLAN_DETAILS[activePlan].name}</b>
              {activePlan === "free" && (
                <Link href="/gestion?upgrade=1">
                  Gérer mon forfait <ArrowRight size={12} />
                </Link>
              )}
            </div>
          ) : (
            <div className="profile-stat-card">
              <Heart size={18} />
              <span>Salons favoris</span>
              <b>{String(favoriteSalons.length).padStart(2, "0")}</b>
            </div>
          )}
        </section>

        {/* Main 2-column layout */}
        <div className="profile-main-grid">
          {/* Editable Client Info */}
          <section className="panel data-panel profile-form-panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">FICHE CLIENT</span>
                <h2>Informations personnelles</h2>
              </div>
              <User size={18} />
            </div>
            <p className="profile-panel-note">
              Ces informations pré-remplissent automatiquement vos prochaines réservations pour gagner du temps.
            </p>
            <form className="stacked-form" onSubmit={handleSave}>
              <label>
                Nom complet
                <input
                  required
                  minLength={2}
                  value={fullName}
                  onChange={e => setFullName(e.target.value)}
                  placeholder="Prénom et nom"
                />
              </label>
              <div className="form-row">
                <label>
                  Téléphone
                  <input
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder="+221 77 000 00 00"
                  />
                </label>
                <label>
                  Adresse e-mail
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="vous@domaine.com"
                  />
                </label>
              </div>
              <div className="form-row">
                <label>
                  Ville / Quartier
                  <input
                    value={city}
                    onChange={e => setCity(e.target.value)}
                    placeholder="Ex. Dakar, Mermoz"
                  />
                </label>
                <label>
                  Style préféré
                  <select
                    value={preferredStyle}
                    onChange={e => setPreferredStyle(e.target.value)}
                  >
                    <option value="">Choisir une préférence</option>
                    {STYLE_OPTIONS.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Notes pour le salon (longueur, sensibilité, allergies…)
                <textarea
                  rows={3}
                  className="profile-textarea"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Facultatif — affiché uniquement pour faciliter votre accueil."
                />
              </label>
              <div className="profile-form-foot">
                <button type="submit" className="button button-primary">
                  <Check size={15} /> Enregistrer mes informations
                </button>
                {updatedAt && (
                  <small>Dernière mise à jour : {formatDate(updatedAt.slice(0, 10))}</small>
                )}
              </div>
            </form>
          </section>

          {/* Bookings & Security column */}
          <div className="profile-side-col">
            <section className="panel data-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">HISTORIQUE</span>
                  <h2>Mes rendez-vous &amp; tickets</h2>
                </div>
                <Ticket size={18} />
              </div>

              {myBookings.length > 0 ? (
                <div className="profile-booking-list">
                  {myBookings.slice(0, 6).map(booking => (
                    <div className="profile-booking-row" key={booking.id}>
                      <div>
                        <b>{booking.serviceName}</b>
                        <small>{booking.salonName} · {formatDate(booking.date)} à {booking.time}</small>
                        <span className={`profile-status-pill profile-status-${booking.status}`}>
                          {statusLabel(booking.status)} · {formatMoney(booking.price)}
                        </span>
                      </div>
                      <Link
                        href={`/ticket/${encodeURIComponent(booking.id)}${booking.ticketToken ? `?token=${encodeURIComponent(booking.ticketToken)}` : ""}`}
                        className="button button-secondary button-small"
                      >
                        <QrCode size={13} /> Ticket
                      </Link>
                    </div>
                  ))}
                </div>
              ) : offlineTicket ? (
                <div className="profile-booking-list">
                  <div className="profile-booking-row">
                    <div>
                      <b>{offlineTicket.serviceName}</b>
                      <small>{offlineTicket.salonName} · Réf. {offlineTicket.reference}</small>
                      <span className="profile-status-pill profile-status-confirmed">
                        Ticket hors-ligne prêt · {formatMoney(offlineTicket.price)}
                      </span>
                    </div>
                    <Link href="/ticket" className="button button-secondary button-small">
                      <QrCode size={13} /> Ouvrir
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="profile-empty-box">
                  <Sparkles size={20} />
                  <p>Aucun rendez-vous enregistré pour le moment.</p>
                  <Link href="/salon" className="button button-primary button-small">
                    Trouver un salon <ArrowRight size={14} />
                  </Link>
                </div>
              )}
            </section>

            <section className="panel data-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">FAVORIS</span>
                  <h2>Mes salons favoris</h2>
                </div>
                <Heart size={18} />
              </div>
              {favoriteSalons.length > 0 ? (
                <div className="profile-booking-list">
                  {favoriteSalons.map(fav => (
                    <div className="profile-booking-row" key={fav.id}>
                      <div>
                        <b>{fav.name}</b>
                        <small>{fav.city} · Code {fav.code}</small>
                      </div>
                      <div className="profile-fav-actions">
                        <Link href={`/salon/${fav.code}`} className="button button-primary button-small">
                          Réserver
                        </Link>
                        <button
                          type="button"
                          className="button button-quiet button-small"
                          title="Retirer des favoris"
                          onClick={() => {
                            if (!user) return;
                            setFavCodes(toggleFavoriteSalon(user.openId, fav.code));
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="profile-panel-note" style={{ marginBottom: 0 }}>
                  Enregistrez vos salons préférés avec le bouton cœur sur leur fiche pour réserver en un tap.
                </p>
              )}
            </section>

            <section className="panel data-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">SÉCURITÉ &amp; DONNÉES</span>
                  <h2>Confidentialité du compte</h2>
                </div>
                <ShieldCheck size={18} />
              </div>
              <ul className="profile-security-list">
                <li>
                  <Check size={14} />
                  <span>Accès personnel protégé.</span>
                </li>
                <li>
                  <Check size={14} />
                  <span>Navigation sécurisée lors de votre session.</span>
                </li>
                <li>
                  <Check size={14} />
                  <span>Vos données personnelles restent modifiables à tout moment.</span>
                </li>
              </ul>
              <div className="profile-legal-links">
                <Link href="/confidentialite">Confidentialité</Link>
                <Link href="/cgu">CGU</Link>
                <Link href="/cookies">Cookies</Link>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => {
                    clearOnboardingChoice();
                    navigate("/bienvenue");
                  }}
                >
                  <RefreshCw size={14} aria-hidden="true" /> Changer de profil
                </button>
                <button
                  type="button"
                  className="button button-quiet button-small profile-clear-btn"
                  onClick={handleResetLocal}
                >
                  <Trash2 size={14} /> Effacer mes préférences locales
                </button>
              </div>
            </section>
          </div>
        </div>

        {notice && (
          <div className="copy-notice" role="status">
            <Check size={14} /> {notice}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
