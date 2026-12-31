import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  Crown,
  ExternalLink,
  Home as HomeIcon,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Menu,
  Plus,
  QrCode,
  ScanLine,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { RequireAuth } from "@/components/RequireAuth";
import NotificationsBell from "@/components/NotificationsBell";
import QrScannerModal from "@/components/QrScannerModal";
import SalonQrShareModal from "@/components/SalonQrShareModal";
import SubscriptionFloat from "@/components/SubscriptionFloat";
import { useAuthSession } from "@/contexts/AuthContext";
import { hashPin, verifyPin } from "@/lib/pinSecurity";
import {
  DEFAULT_SLOTS,
  formatClientLimit,
  formatDate,
  formatDuration,
  formatMoney,
  makeId,
  managerLimitForPlan,
  PLAN_DETAILS,
  useDemo,
  WEEKDAY_LABELS,
  type Booking,
  type DemoData,
  type Manager,
  type ManagerRole,
  type Salon,
  type SalonPlan,
  type ServiceCategory,
} from "@/lib/demoStore";

type Tab = "overview" | "appointments" | "schedule" | "checkin" | "clients" | "services" | "gallery" | "team";

type TabMeta = { id: Tab; label: string; shortLabel: string; icon: typeof HomeIcon };

const ALL_TABS: Record<Tab, TabMeta> = {
  overview: { id: "overview", label: "Vue d’ensemble", shortLabel: "Accueil", icon: HomeIcon },
  appointments: { id: "appointments", label: "Réservations", shortLabel: "RDV", icon: CalendarDays },
  schedule: { id: "schedule", label: "Mon planning", shortLabel: "Horaires", icon: Clock3 },
  checkin: { id: "checkin", label: "Accueil & scan", shortLabel: "Accueil", icon: ScanLine },
  clients: { id: "clients", label: "Clientèle", shortLabel: "Clients", icon: Users },
  services: { id: "services", label: "Prestations", shortLabel: "Offres", icon: Scissors },
  gallery: { id: "gallery", label: "Galerie beauté", shortLabel: "Galerie", icon: ImageIcon },
  team: { id: "team", label: "Équipe & PIN", shortLabel: "Équipe", icon: ShieldCheck },
};

// Strict role-based interfaces: full access ONLY for Principale
const ROLE_TABS: Record<ManagerRole, Tab[]> = {
  Principale: ["overview", "appointments", "clients", "services", "gallery", "team"],
  Planning: ["appointments", "schedule"],
  Accueil: ["checkin"],
  "Clientèle": ["clients"],
  Catalogue: ["services", "gallery"],
};

const ROLE_DESCRIPTIONS: Record<ManagerRole, string> = {
  Principale: "Accès complet au salon, aux finances, à l’équipe et aux codes PIN.",
  Planning: "Votre planning personnel, vos jours et vos créneaux disponibles.",
  Accueil: "Arrivées du jour, scan des tickets QR et pointage des clientes.",
  "Clientèle": "Carnet clients, coordonnées et historique des visites.",
  Catalogue: "Gestion des prestations, de la galerie coiffure/maquillage et des durées.",
};

const today = () => new Date().toISOString().slice(0, 10);
const daysAgoIso = (days: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};
const MAX_GALLERY_PHOTOS = 18;
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export default function Dashboard() {
  return (
    <RequireAuth
      title="Connectez-vous pour gérer votre salon"
      subtitle="L’inscription et la connexion par code OTP (e-mail ou téléphone) sont obligatoires pour accéder à votre espace professionnel."
    >
      <DashboardInner />
    </RequireAuth>
  );
}

function DashboardInner() {
  const { data, setData, addNotification } = useDemo();
  const { user, logout } = useAuthSession();
  const [, navigate] = useLocation();

  const handleSalonLogout = async () => {
    await logout();
    navigate("/connexion?next=%2Fgestion");
  };

  const ownedSalons = useMemo(
    () =>
      data.salons.filter(item => !item.ownerOpenId || item.ownerOpenId === user?.openId),
    [data.salons, user?.openId],
  );

  const salon = useMemo(() => {
    const active = data.activeSalonCode
      ? ownedSalons.find(item => item.code === data.activeSalonCode)
      : undefined;
    return active ?? ownedSalons.find(s => s.status === "approved") ?? ownedSalons[0];
  }, [data.activeSalonCode, ownedSalons]);

  const salonManagers = useMemo(
    () => (salon ? data.managers.filter(m => m.salonCode === salon.code) : []),
    [data.managers, salon],
  );

  const activeManager = useMemo(() => {
    const found = salonManagers.find(m => m.id === data.activeManagerId);
    return found ?? salonManagers[0] ?? null;
  }, [data.activeManagerId, salonManagers]);

  const currentRole: ManagerRole = activeManager?.role ?? "Principale";
  const isPrincipal = currentRole === "Principale";
  const allowedTabIds = ROLE_TABS[currentRole];
  const visibleTabs = allowedTabIds.map(id => ALL_TABS[id]);

  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window !== "undefined") {
      const requested = new URLSearchParams(window.location.search).get("tab") as Tab | null;
      if (requested && allowedTabIds.includes(requested)) return requested;
    }
    return allowedTabIds[0] ?? "overview";
  });
  const [scanOpen, setScanOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [profileSwitcherOpen, setProfileSwitcherOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("upgrade") === "1";
  });
  const [scanResult, setScanResult] = useState<{ booking?: Booking; raw: string } | null>(null);
  const [clientSearch, setClientSearch] = useState("");
  const [managerName, setManagerName] = useState("");
  const [managerEmail, setManagerEmail] = useState("");
  const [managerRole, setManagerRole] = useState<Exclude<ManagerRole, "Principale">>("Planning");
  const [managerPin, setManagerPin] = useState("");
  const [resetPinTarget, setResetPinTarget] = useState<Manager | null>(null);
  const [resetPinValue, setResetPinValue] = useState("");

  const [newServiceName, setNewServiceName] = useState("");
  const [newServiceDesc, setNewServiceDesc] = useState("");
  const [newServicePrice, setNewServicePrice] = useState("15000");
  const [newServiceDuration, setNewServiceDuration] = useState("60");
  const [newServiceCategory, setNewServiceCategory] = useState<ServiceCategory>("coiffure");
  const [newServicePhoto, setNewServicePhoto] = useState<string>("");
  const [servicePhotoBusy, setServicePhotoBusy] = useState(false);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState("");

  // Ensure active tab is strictly allowed whenever active role changes
  useEffect(() => {
    if (!allowedTabIds.includes(tab)) {
      setTab(allowedTabIds[0] ?? "overview");
    }
  }, [allowedTabIds, tab]);

  const showToast = (text: string) => {
    setToastMsg(text);
    window.setTimeout(() => setToastMsg(""), 2500);
  };

  const bookings = useMemo(
    () => (salon ? data.bookings.filter(b => b.salonCode === salon.code) : []),
    [data.bookings, salon],
  );
  // Planning role sees ONLY their own assigned appointments
  const scopedBookings = useMemo(() => {
    if (currentRole === "Planning" && activeManager) {
      return bookings.filter(b => b.stylist === activeManager.name);
    }
    return bookings;
  }, [activeManager, bookings, currentRole]);

  const todayStr = today();
  const todayBookings = useMemo(
    () => scopedBookings.filter(b => b.date === todayStr && b.status !== "cancelled"),
    [scopedBookings, todayStr],
  );
  const clients = useMemo(
    () => Array.from(new Map(bookings.map(b => [b.clientPhone, b])).values()),
    [bookings],
  );
  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLocaleLowerCase("fr");
    if (!q) return clients;
    return clients.filter(
      c => c.clientName.toLocaleLowerCase("fr").includes(q) || c.clientPhone.toLocaleLowerCase("fr").includes(q),
    );
  }, [clients, clientSearch]);
  const weeklyClientsCount = useMemo(() => {
    const cutoff = daysAgoIso(7);
    const phones = new Set(
      bookings.filter(b => b.status !== "cancelled" && b.date >= cutoff && b.date <= todayStr).map(b => b.clientPhone),
    );
    return phones.size;
  }, [bookings, todayStr]);
  const attendanceStats = useMemo(() => {
    const cutoff = daysAgoIso(30);
    const recent = bookings.filter(b => b.status !== "cancelled" && b.date >= cutoff && b.date <= todayStr);
    const checkedIn = recent.filter(b => b.status === "checked_in").length;
    return {
      total: recent.length,
      checkedIn,
      rate: recent.length ? `${Math.round((checkedIn / recent.length) * 100)}%` : "—",
    };
  }, [bookings, todayStr]);

  if (!salon) {
    return (
      <div className="dashboard-empty">
        <span className="eyebrow">Espace salon</span>
        <h1>Inscrivez d’abord votre salon.</h1>
        <p>Après envoi de votre demande, votre espace de gestion s’ouvre immédiatement ici.</p>
        <div className="dashboard-empty-actions">
          <Link href="/inscrire" className="button button-primary">Inscrire mon salon <ArrowRight size={16} /></Link>
          <button type="button" className="button button-secondary" onClick={handleSalonLogout}>
            <LogOut size={15} /> Se déconnecter
          </button>
        </div>
      </div>
    );
  }

  const managerLimit = managerLimitForPlan(salon.plan);
  const managerSlotsUsed = salonManagers.length;
  const activeName = activeManager?.name || "Responsable salon";
  const activeFirstName = activeName.split(" ")[0] || activeName;
  const activeInitial = (activeName.trim()[0] || "N").toUpperCase();
  const canScan = isPrincipal || currentRole === "Accueil";

  const handleScanDetected = (raw: string) => {
    if (!canScan) return;
    const cleaned = raw.trim();
    const ticketMatch = cleaned.match(/\/ticket\/([^?/#]+)/i);
    const tokenMatch = cleaned.match(/[?&]token=([^&]+)/i);
    const ref = ticketMatch?.[1] ?? cleaned;
    const token = tokenMatch?.[1] ? decodeURIComponent(tokenMatch[1]) : cleaned;
    const match = bookings.find(
      b => b.id.toLowerCase() === ref.toLowerCase() || (b.ticketToken && b.ticketToken === token),
    );
    setScanOpen(false);
    setScanResult({ booking: match, raw: ref });
  };

  const confirmCheckIn = (bookingId: string) => {
    if (!canScan && currentRole !== "Planning") return;
    setData(prev => ({
      ...prev,
      bookings: prev.bookings.map(b => (b.id === bookingId ? { ...b, status: "checked_in" } : b)),
    }));
    const booking = bookings.find(b => b.id === bookingId);
    if (booking) {
      addNotification({
        title: "Arrivée confirmée",
        body: `${booking.clientName} (${booking.id}) a été pointé·e chez ${salon.name}.`,
        audience: "salon",
        salonCode: salon.code,
        kind: "system",
      });
    }
    setScanResult(null);
    showToast("Client·e pointé·e présent·e !");
  };

  const addManager = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isPrincipal || !managerName.trim() || managerSlotsUsed >= managerLimit) return;
    const cleanPin = managerPin.replace(/\D/g, "");
    if (cleanPin.length < 4 || cleanPin.length > 6) {
      showToast("Définissez un PIN de 4 à 6 chiffres.");
      return;
    }
    const pinHash = await hashPin(cleanPin);
    const newManager: Manager = {
      id: `m-${makeId().toLowerCase()}`,
      salonCode: salon.code,
      name: managerName.trim(),
      email: managerEmail.trim(),
      role: managerRole,
      pinHash,
      availableDays: [1, 2, 3, 4, 5, 6],
      availableSlots: DEFAULT_SLOTS.slice(0, 6),
    };
    setData(prev => ({ ...prev, managers: [...prev.managers, newManager] }));
    setManagerName("");
    setManagerEmail("");
    setManagerPin("");
    showToast(`${newManager.name} (${managerRole}) ajouté·e avec PIN sécurisé`);
  };

  const saveResetPin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isPrincipal || !resetPinTarget) return;
    const cleanPin = resetPinValue.replace(/\D/g, "");
    if (cleanPin.length < 4 || cleanPin.length > 6) {
      showToast("Le code PIN doit contenir 4 à 6 chiffres.");
      return;
    }
    const pinHash = await hashPin(cleanPin);
    setData(prev => ({
      ...prev,
      managers: prev.managers.map(m => (m.id === resetPinTarget.id ? { ...m, pinHash } : m)),
    }));
    showToast(`PIN mis à jour pour ${resetPinTarget.name}`);
    setResetPinTarget(null);
    setResetPinValue("");
  };

  const removeManager = (id: string) => {
    if (!isPrincipal) return;
    setData(prev => ({
      ...prev,
      managers: prev.managers.filter(m => m.id !== id),
      activeManagerId: prev.activeManagerId === id ? prev.managers.find(m => m.salonCode === salon.code && m.id !== id)?.id : prev.activeManagerId,
    }));
  };

  const toggleManagerDay = (managerId: string, dayNum: number) => {
    if (!isPrincipal && activeManager?.id !== managerId) return;
    setData(prev => ({
      ...prev,
      managers: prev.managers.map(m => {
        if (m.id !== managerId) return m;
        const exists = m.availableDays.includes(dayNum);
        const nextDays = exists ? m.availableDays.filter(d => d !== dayNum) : [...m.availableDays, dayNum];
        return { ...m, availableDays: nextDays };
      }),
    }));
  };

  const toggleManagerSlot = (managerId: string, slot: string) => {
    if (!isPrincipal && activeManager?.id !== managerId) return;
    setData(prev => ({
      ...prev,
      managers: prev.managers.map(m => {
        if (m.id !== managerId) return m;
        const exists = m.availableSlots.includes(slot);
        const nextSlots = exists
          ? m.availableSlots.filter(s => s !== slot)
          : [...m.availableSlots, slot].sort();
        return { ...m, availableSlots: nextSlots };
      }),
    }));
  };

  const handleServicePhotoPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      showToast("Format requis : JPG, PNG ou WebP.");
      return;
    }
    setServicePhotoBusy(true);
    try {
      const compressed = await compressImage(file);
      setNewServicePhoto(compressed);
    } catch {
      showToast("Impossible de lire cette image.");
    } finally {
      setServicePhotoBusy(false);
    }
  };

  const addService = (event: React.FormEvent) => {
    event.preventDefault();
    if ((!isPrincipal && currentRole !== "Catalogue") || !newServiceName.trim()) return;
    const serviceId = `srv-${makeId().toLowerCase()}`;
    const duration = Math.max(15, Number(newServiceDuration) || 45);
    const srv = {
      id: serviceId,
      name: newServiceName.trim(),
      description: newServiceDesc.trim() || "Prestation réalisée sur rendez-vous.",
      price: Math.max(0, Number(newServicePrice) || 0),
      duration,
      category: newServiceCategory,
      photoUrl: newServicePhoto || undefined,
    };

    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item => {
        if (item.id !== salon.id) return item;
        const categoryLabel = newServiceCategory === "maquillage" ? "Maquillage" : "Coiffure";
        const nextCategories = item.portfolioCategories.includes(categoryLabel)
          ? item.portfolioCategories
          : [...item.portfolioCategories, categoryLabel];
        const nextPhotos = newServicePhoto
          ? [
              ...item.portfolioPhotos,
              {
                id: `photo-${makeId().toLowerCase()}`,
                title: srv.name,
                category: categoryLabel,
                serviceType: newServiceCategory,
                linkedServiceId: serviceId,
                imageUrl: newServicePhoto,
                durationMinutes: duration,
              },
            ]
          : item.portfolioPhotos;
        return {
          ...item,
          services: [...item.services, srv],
          portfolioCategories: nextCategories,
          portfolioPhotos: nextPhotos,
        };
      }),
    }));

    setNewServiceName("");
    setNewServiceDesc("");
    setNewServicePhoto("");
    showToast(newServicePhoto ? "Prestation et photo ajoutées à la galerie !" : "Prestation ajoutée !");
  };

  const removeService = (serviceId: string) => {
    if (!isPrincipal && currentRole !== "Catalogue") return;
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id
          ? {
              ...item,
              services: item.services.filter(s => s.id !== serviceId),
              portfolioPhotos: item.portfolioPhotos.map(p =>
                p.linkedServiceId === serviceId ? { ...p, linkedServiceId: undefined } : p,
              ),
            }
          : item,
      ),
    }));
  };

  return (
    <div className="dashboard-shell dashboard-with-bottom-nav">
      <aside className={`dashboard-sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <Link href="/" className="brand" aria-label="NALIA, accueil">
            <img className="brand-logo" src="/brand/nalia-wordmark.png" alt="NALIA" />
          </Link>
          <button className="mobile-close" onClick={() => setMobileNavOpen(false)} aria-label="Fermer le menu">
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-salon">
          <span className="salon-avatar">{salon.name.slice(0, 1)}</span>
          <span>
            <b>{salon.name}</b>
            <small>
              <i style={{ background: salon.status === "approved" ? "#7f9b70" : "#c18b55" }} />
              {salon.status === "approved" ? "Salon validé" : "En attente"}
            </small>
          </span>
        </div>

        {isPrincipal && data.salons.length > 1 && (
          <>
            <span className="sidebar-section-label">MES SALONS</span>
            <div className="sidebar-salon-switch">
              {data.salons.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={item.code === salon.code ? "salon-switch-active" : ""}
                  onClick={() => {
                    setData(prev => ({ ...prev, activeSalonCode: item.code }));
                    setMobileNavOpen(false);
                  }}
                >
                  {item.name} <span>{item.code}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <span className="sidebar-section-label">RÔLE · {currentRole.toUpperCase()}</span>
        <nav className="dashboard-nav">
          {visibleTabs.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={tab === item.id ? "dashboard-nav-active" : ""}
                onClick={() => { setTab(item.id); setMobileNavOpen(false); }}
              >
                <Icon size={17} />
                {item.label}
                {(item.id === "appointments" || item.id === "checkin") && todayBookings.length > 0 && (
                  <span className="nav-count">{todayBookings.length}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          {isPrincipal && (
            <Link href={`/salon/${salon.code}`} className="sidebar-public">
              <span><ExternalLink size={16} /></span>
              <span><b>Voir ma page publique</b><small>Code {salon.code}</small></span>
              <ArrowRight size={14} />
            </Link>
          )}
          <div className="sidebar-user">
            <span className="user-avatar">{activeInitial}</span>
            <span><b>{activeName}</b><small>{currentRole}</small></span>
            <button
              type="button"
              className="profile-switch-icon-btn"
              title="Changer de profil / verrouiller"
              onClick={() => { setMobileNavOpen(false); setProfileSwitcherOpen(true); }}
            >
              <Lock size={14} />
            </button>
            <button
              type="button"
              className="profile-switch-icon-btn"
              title="Se déconnecter de l’espace salon"
              aria-label="Se déconnecter"
              onClick={handleSalonLogout}
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar dashboard-topbar-sticky">
          <button className="mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Ouvrir le menu">
            <Menu size={20} />
          </button>
          <div className="breadcrumb">
            <span>{salon.name}</span>
            <ArrowRight size={13} />
            <b>{ALL_TABS[tab].label}</b>
          </div>
          <div className="topbar-right">
            {canScan && (
              <button type="button" className="button button-primary button-small" onClick={() => setScanOpen(true)}>
                <ScanLine size={14} /> <span>Scanner</span>
              </button>
            )}
            {isPrincipal && (
              <button type="button" className="button button-secondary button-small" onClick={() => setQrModalOpen(true)}>
                <QrCode size={14} /> <span>Mon QR</span>
              </button>
            )}
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => setProfileSwitcherOpen(true)}
              title="Changer de membre d’équipe"
            >
              <KeyRound size={14} /> <span>{activeFirstName}</span>
            </button>
            <NotificationsBell audience="salon" salonCode={salon.code} />
            <button
              type="button"
              className="button button-secondary button-small dash-logout-btn"
              onClick={handleSalonLogout}
              title="Se déconnecter de l’espace salon"
              aria-label="Se déconnecter"
            >
              <LogOut size={14} /> <span className="dash-logout-label">Déconnexion</span>
            </button>
          </div>
        </header>

        <div className="dashboard-content">
          {salon.status === "pending" && isPrincipal && (
            <div className="pending-banner" role="status" style={{ marginBottom: 16 }}>
              <span className="pending-dot" />
              <div>
                <b>Demande enregistrée · En attente de validation</b>
                <small>
                  Configurez déjà vos Offres, votre Galerie, votre Équipe et téléchargez votre QR code ({salon.code}). La prise de RDV publique s’activera dès validation.
                </small>
              </div>
            </div>
          )}

          <div className="dash-welcome">
            <div>
              <span className="eyebrow">
                Espace {currentRole} · {isPrincipal ? `${PLAN_DETAILS[salon.plan].name} (${formatMoney(PLAN_DETAILS[salon.plan].price)}${PLAN_DETAILS[salon.plan].period})` : activeName}
              </span>
              <h1>{tab === "overview" ? <>Bonjour {activeFirstName} <Sparkles size={20} className="dash-welcome-icon" aria-hidden="true" /></> : ALL_TABS[tab].label}</h1>
              <p>{ROLE_DESCRIPTIONS[currentRole]}</p>
            </div>
            {isPrincipal && (
              <button type="button" className="button button-secondary share-public" onClick={() => setQrModalOpen(true)}>
                <QrCode size={15} /> Mon QR code PDF / PNG
              </button>
            )}
          </div>

          {tab === "overview" && isPrincipal && (
            <>
              <div className="dash-quick-row" aria-label="Raccourcis rapides du salon">
                <button type="button" className="dash-quick-btn" onClick={() => setTab("gallery")}>
                  <ImageIcon size={16} /> <span>Galerie</span>
                </button>
                <button type="button" className="dash-quick-btn" onClick={() => setTab("team")}>
                  <Users size={16} /> <span>Équipe</span>
                </button>
                <button type="button" className="dash-quick-btn dash-quick-btn-accent" onClick={() => setTab("services")}>
                  <Scissors size={16} /> <span>Offres</span>
                </button>
                <button type="button" className="dash-quick-btn" onClick={() => setUpgradeModalOpen(true)}>
                  <Crown size={16} /> <span>Abonnement ({PLAN_DETAILS[salon.plan].name})</span>
                </button>
              </div>

              <div className="stats-grid">
                <StatCard label="RDV aujourd’hui" value={String(todayBookings.length).padStart(2, "0")} note="sur le planning" icon={CalendarDays} tone="peach" />
                <StatCard label="Clients (7 jours)" value={String(weeklyClientsCount).padStart(2, "0")} note="clients uniques" icon={Users} tone="sage" />
                <StatCard label="Taux de présence" value={attendanceStats.rate} note={`${attendanceStats.checkedIn} / ${attendanceStats.total} pointés`} icon={BadgeCheck} tone="lilac" />
                <StatCard label="Chiffre du jour" value={formatMoney(todayBookings.reduce((sum, b) => sum + b.price, 0))} note="prévisionnel" icon={Sparkles} tone="cream" />
              </div>

              <div className="dashboard-columns">
                <section className="panel appointments-panel">
                  <div className="panel-heading">
                    <div><span className="eyebrow">VOTRE PLANNING</span><h2>Prochains rendez-vous</h2></div>
                    <button className="button button-quiet button-small" onClick={() => setTab("appointments")}>Tout voir <ArrowRight size={14} /></button>
                  </div>
                  {todayBookings.length ? (
                    <div className="appointment-list">
                      {todayBookings.map(b => (
                        <div className="appointment-row" key={b.id}>
                          <div className="appointment-time"><b>{b.time}</b><span>{formatDuration(b.duration)}</span></div>
                          <span className="appointment-avatar">{b.clientName.split(" ").map(n => n[0]).join("").slice(0, 2)}</span>
                          <div className="appointment-person"><b>{b.clientName}</b><small>{b.serviceName} · {b.stylist}</small></div>
                          {b.status === "checked_in" ? (
                            <span className="arrived-pill"><Check size={12} /> Présent·e</span>
                          ) : (
                            <button className="checkin-button" onClick={() => confirmCheckIn(b.id)}>Pointer <Check size={13} /></button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-panel"><CalendarDays size={20} /><p>Aucun rendez-vous aujourd’hui.</p></div>
                  )}
                  <button className="scan-shortcut" onClick={() => setScanOpen(true)}>
                    <span><ScanLine size={17} /></span>
                    <div><b>Scanner un ticket client</b><small>Lecteur QR universel (iOS & Android).</small></div>
                    <ArrowRight size={15} />
                  </button>
                </section>

                <section className="panel quick-panel">
                  <div className="panel-heading">
                    <div><span className="eyebrow">MON QR SALON</span><h2>À partager & imprimer</h2></div>
                    <QrCode size={18} />
                  </div>
                  <div className="qr-mini-card">
                    <div>
                      <small>CODE PUBLIC</small>
                      <strong>{salon.code}</strong>
                      <span>Affiche comptoir PDF A5 ou image PNG</span>
                    </div>
                    <button type="button" className="button button-primary button-small" onClick={() => setQrModalOpen(true)}>
                      Ouvrir / Export
                    </button>
                  </div>
                  <div className="quick-actions">
                    <button onClick={() => setTab("team")}>
                      <span className="quick-icon quick-lilac"><UserCheck size={18} /></span>
                      <span><b>Équipe & codes PIN</b><small>{managerSlotsUsed}/{managerLimit} profils configurés</small></span>
                      <ArrowRight size={14} />
                    </button>
                    <button onClick={() => setTab("gallery")}>
                      <span className="quick-icon quick-sage"><ImageIcon size={18} /></span>
                      <span><b>Galerie coiffures & durées</b><small>{salon.portfolioPhotos.length} modèles publiés</small></span>
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </section>
              </div>
            </>
          )}

          {tab === "checkin" && (
            <section className="panel data-panel">
              <div className="panel-heading">
                <div><span className="eyebrow">RÔLE ACCUEIL</span><h2>Arrivées du jour</h2></div>
                <button className="button button-primary button-small" onClick={() => setScanOpen(true)}>
                  <ScanLine size={15} /> Scanner ticket client
                </button>
              </div>
              {todayBookings.length ? (
                <div className="appointment-list">
                  {todayBookings.map(b => (
                    <div className="appointment-row" key={b.id}>
                      <div className="appointment-time"><b>{b.time}</b><span>{formatDuration(b.duration)}</span></div>
                      <span className="appointment-avatar">{b.clientName.split(" ").map(n => n[0]).join("").slice(0, 2)}</span>
                      <div className="appointment-person"><b>{b.clientName}</b><small>{b.serviceName} · {b.stylist}</small></div>
                      {b.status === "checked_in" ? (
                        <span className="arrived-pill"><Check size={12} /> Présent·e</span>
                      ) : (
                        <button className="checkin-button" onClick={() => confirmCheckIn(b.id)}>Pointer <Check size={13} /></button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-panel"><CalendarDays size={20} /><p>Aucune arrivée prévue aujourd’hui.</p></div>
              )}
            </section>
          )}

          {tab === "schedule" && activeManager && (
            <section className="panel data-panel">
              <div className="panel-heading">
                <div><span className="eyebrow">RÔLE PLANNING</span><h2>Mes jours & créneaux ouverts</h2></div>
                <Clock3 size={18} />
              </div>
              <div className="schedule-editor">
                <div>
                  <span className="picker-label">Jours de présence</span>
                  <div className="day-chips">
                    {DAY_ORDER.map(dayNum => (
                      <button
                        type="button"
                        key={dayNum}
                        className={activeManager.availableDays.includes(dayNum) ? "day-chip-active" : ""}
                        onClick={() => toggleManagerDay(activeManager.id, dayNum)}
                      >
                        {WEEKDAY_LABELS[dayNum]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="picker-label">Créneaux horaires disponibles</span>
                  <div className="slot-chips">
                    {DEFAULT_SLOTS.map(slot => (
                      <button
                        type="button"
                        key={slot}
                        className={activeManager.availableSlots.includes(slot) ? "slot-chip-active" : ""}
                        onClick={() => toggleManagerSlot(activeManager.id, slot)}
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {tab === "appointments" && (
            <section className="panel data-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">{currentRole === "Planning" ? "MES RENDEZ-VOUS" : "PLANNING DU SALON"}</span>
                  <h2>{currentRole === "Planning" ? `Rendez-vous de ${activeFirstName}` : "Vos rendez-vous"}</h2>
                </div>
                {canScan && (
                  <button className="button button-primary button-small" onClick={() => setScanOpen(true)}>
                    <ScanLine size={15} /> Scanner ticket
                  </button>
                )}
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>HEURE</th>
                      <th>CLIENT</th>
                      <th>PRESTATION</th>
                      <th>COIFFEUR</th>
                      <th>STATUT</th>
                      <th>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {scopedBookings.length === 0 ? (
                      <tr><td colSpan={6} style={{ textAlign: "center", padding: 20 }}>Aucun rendez-vous enregistré.</td></tr>
                    ) : (
                      [...scopedBookings].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(b => (
                        <tr key={b.id}>
                          <td><span className="table-time">{b.time}</span><small>{formatDate(b.date)}</small></td>
                          <td><b>{b.clientName}</b>{isPrincipal && <small>{b.clientPhone}</small>}</td>
                          <td>{b.serviceName}<small>{formatDuration(b.duration)}{isPrincipal ? ` · ${formatMoney(b.price)}` : ""}</small></td>
                          <td>{b.stylist}</td>
                          <td><span className={`booking-status ${b.status === "checked_in" ? "status-arrived" : ""}`}><i />{b.status === "checked_in" ? "Présent·e" : b.status === "cancelled" ? "Annulé" : "Confirmé"}</span></td>
                          <td>
                            {b.status === "confirmed" && (
                              <button type="button" className="checkin-button" onClick={() => confirmCheckIn(b.id)}>Pointer</button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {tab === "clients" && (isPrincipal || currentRole === "Clientèle") && (
            <section className="panel data-panel">
              <div className="panel-heading">
                <div><span className="eyebrow">VOTRE CARNET</span><h2>Une clientèle fidèle</h2></div>
                <div className="table-search"><Search size={15} /><input placeholder="Rechercher un client" value={clientSearch} onChange={e => setClientSearch(e.target.value)} /></div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>CLIENT</th><th>TÉLÉPHONE</th><th>DERNIÈRE PRESTATION</th><th>COIFFEUR</th><th>VISITES</th></tr></thead>
                  <tbody>
                    {filteredClients.length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: "center", padding: 20 }}>Aucun client enregistré pour le moment.</td></tr>
                    ) : (
                      filteredClients.map(b => {
                        const visits = bookings.filter(item => item.clientPhone === b.clientPhone && item.status !== "cancelled").length;
                        return (
                          <tr key={b.clientPhone}>
                            <td><span className="client-name"><span>{b.clientName.split(" ").map(n => n[0]).join("").slice(0, 2)}</span><b>{b.clientName}</b></span></td>
                            <td>{b.clientPhone}</td>
                            <td>{b.serviceName}</td>
                            <td>{b.stylist}</td>
                            <td>{visits} {visits > 1 ? "visites" : "visite"}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {tab === "services" && (isPrincipal || currentRole === "Catalogue") && (
            <section className="panel service-manager-panel">
              <div className="panel-heading">
                <div><span className="eyebrow">VOTRE SAVOIR-FAIRE</span><h2>Prestations & photos associées</h2></div>
                <span className="small-muted">{salon.services.length} prestations</span>
              </div>
              {salon.services.map(s => (
                <div className="managed-service" key={s.id}>
                  {s.photoUrl ? (
                    <img src={s.photoUrl} alt={s.name} className="service-thumb" />
                  ) : (
                    <span className="service-icon"><Scissors size={17} /></span>
                  )}
                  <div>
                    <b>{s.name}</b>
                    <small>{s.description} · {s.category === "maquillage" ? "Maquillage" : "Coiffure"}</small>
                  </div>
                  <span className="managed-duration"><Clock3 size={13} />{formatDuration(s.duration)}</span>
                  <strong>{formatMoney(s.price)}</strong>
                  <button type="button" className="remove-manager" onClick={() => removeService(s.id)} aria-label={`Supprimer ${s.name}`}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}

              <form className="invite-manager" onSubmit={addService}>
                <div className="invite-title"><Plus size={16} /> Ajouter une prestation (coiffure ou maquillage)</div>
                <div className="form-row">
                  <label>Nom<input required value={newServiceName} onChange={e => setNewServiceName(e.target.value)} placeholder="Ex. Tresses boho, Maquillage soirée…" /></label>
                  <label>Catégorie
                    <select value={newServiceCategory} onChange={e => setNewServiceCategory(e.target.value as ServiceCategory)}>
                      <option value="coiffure">Coiffure</option>
                      <option value="maquillage">Maquillage</option>
                    </select>
                  </label>
                </div>
                <div className="form-row">
                  <label>Tarif (FCFA)<input required type="number" min={0} step={500} value={newServicePrice} onChange={e => setNewServicePrice(e.target.value)} /></label>
                  <label>Durée (minutes)<input required type="number" min={15} step={15} value={newServiceDuration} onChange={e => setNewServiceDuration(e.target.value)} /></label>
                </div>
                <label>Description<input value={newServiceDesc} onChange={e => setNewServiceDesc(e.target.value)} placeholder="Détails de la prestation" /></label>
                <div className="service-photo-picker">
                  <label className={`button button-secondary button-small ${servicePhotoBusy ? "upload-disabled" : ""}`} htmlFor="new-service-photo">
                    <Upload size={14} /> {servicePhotoBusy ? "Traitement…" : newServicePhoto ? "Changer la photo" : "Ajouter la photo correspondante (optionnel)"}
                    <input id="new-service-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={handleServicePhotoPick} disabled={servicePhotoBusy} style={{ display: "none" }} />
                  </label>
                  {newServicePhoto && (
                    <div className="service-photo-preview">
                      <img src={newServicePhoto} alt="Aperçu" />
                      <button type="button" onClick={() => setNewServicePhoto("")} aria-label="Retirer l’aperçu"><X size={13} /></button>
                    </div>
                  )}
                </div>
                <button className="button button-primary button-small" type="submit" style={{ marginTop: 10 }}>
                  <Plus size={14} /> Enregistrer la prestation
                </button>
              </form>
            </section>
          )}

          {tab === "gallery" && (isPrincipal || currentRole === "Catalogue") && (
            <GalleryManager salon={salon} setData={setData} />
          )}

          {tab === "team" && isPrincipal && (
            <div className="team-layout">
              <section className="panel team-panel">
                <div className="panel-heading">
                  <div><span className="eyebrow">ÉQUIPE & ACCÈS PIN</span><h2>Gérants, rôles et disponibilités</h2></div>
                  <span className="manager-limit">{managerSlotsUsed} / {managerLimit}</span>
                </div>
                <p className="team-intro">
                  Seule la <b>Principale</b> a un accès complet. Chaque membre dispose d’une interface dédiée à son rôle protégée par code PIN.
                </p>

                <div className="manager-list">
                  {salonManagers.map(m => {
                    const isActive = activeManager?.id === m.id;
                    return (
                      <div className="manager-card-expand" key={m.id}>
                        <div className="manager-row">
                          <span className={`manager-avatar ${m.role === "Principale" ? "principal-avatar" : ""}`}>
                            {m.name.split(" ").map(n => n[0]).join("").slice(0, 2)}
                          </span>
                          <div className="manager-details">
                            <b>{m.name} {isActive && <span className="connected-chip">Actif</span>}</b>
                            <small>
                              {m.availableDays.length} jours · {m.availableSlots.length} créneaux · {m.pinHash ? "PIN actif" : "Sans PIN"}
                            </small>
                          </div>
                          <span className={`role-pill role-${m.role.toLowerCase()}`}>
                            {m.role === "Principale" && <Crown size={11} />} {m.role}
                          </span>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => { setResetPinTarget(m); setResetPinValue(""); }}
                          >
                            <KeyRound size={12} /> PIN
                          </button>
                          {!isActive && (
                            <button type="button" className="button button-secondary button-small" onClick={() => setProfileSwitcherOpen(true)}>
                              Ouvrir
                            </button>
                          )}
                          {m.role !== "Principale" && (
                            <button type="button" className="remove-manager" title="Retirer" onClick={() => removeManager(m.id)}>
                              <X size={15} />
                            </button>
                          )}
                        </div>

                        {isActive && (
                          <div className="schedule-editor">
                            <div>
                              <span className="picker-label">Jours de présence</span>
                              <div className="day-chips">
                                {DAY_ORDER.map(dayNum => (
                                  <button
                                    type="button"
                                    key={dayNum}
                                    className={m.availableDays.includes(dayNum) ? "day-chip-active" : ""}
                                    onClick={() => toggleManagerDay(m.id, dayNum)}
                                  >
                                    {WEEKDAY_LABELS[dayNum]}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div>
                              <span className="picker-label">Créneaux horaires ouverts</span>
                              <div className="slot-chips">
                                {DEFAULT_SLOTS.map(slot => (
                                  <button
                                    type="button"
                                    key={slot}
                                    className={m.availableSlots.includes(slot) ? "slot-chip-active" : ""}
                                    onClick={() => toggleManagerSlot(m.id, slot)}
                                  >
                                    {slot}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {managerSlotsUsed < managerLimit ? (
                  <form className="invite-manager" onSubmit={addManager}>
                    <div className="invite-title"><Plus size={16} /> Ajouter un membre d’équipe</div>
                    <div className="form-row">
                      <label>Nom<input required value={managerName} onChange={e => setManagerName(e.target.value)} placeholder="Prénom et nom" /></label>
                      <label>E-mail (optionnel)<input type="email" value={managerEmail} onChange={e => setManagerEmail(e.target.value)} placeholder="nom@salon.com" /></label>
                    </div>
                    <div className="form-row">
                      <label>Rôle & interface
                        <select value={managerRole} onChange={e => setManagerRole(e.target.value as Exclude<ManagerRole, "Principale">)}>
                          <option value="Planning">Planning (mes RDV & horaires)</option>
                          <option value="Accueil">Accueil (scan QR & pointage)</option>
                          <option value="Clientèle">Clientèle (carnet & visites)</option>
                          <option value="Catalogue">Catalogue (offres & galerie)</option>
                        </select>
                      </label>
                      <label>Code PIN (4–6 chiffres)
                        <input
                          required
                          type="password"
                          inputMode="numeric"
                          pattern="\d{4,6}"
                          maxLength={6}
                          placeholder="••••"
                          value={managerPin}
                          onChange={e => setManagerPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        />
                      </label>
                    </div>
                    <button className="button button-primary button-small" type="submit" style={{ marginTop: 8 }}>
                      <Plus size={15} /> Ajouter le membre
                    </button>
                  </form>
                ) : (
                  <div className="limit-reached">
                    <CheckCircle2 size={17} /> Plafond de {managerLimit} gérants atteint pour l’offre {PLAN_DETAILS[salon.plan].name}.
                  </div>
                )}
              </section>

              <aside className="role-guide">
                <span className="eyebrow">PERMISSIONS PAR RÔLE</span>
                <h3>Chaque rôle, son espace.</h3>
                <div className="role-guide-row"><span>Principale</span><small>Accès complet + gestion des PIN</small></div>
                <div className="role-guide-row"><span>Planning</span><small>Ses RDV et créneaux uniquement</small></div>
                <div className="role-guide-row"><span>Accueil</span><small>Scan QR & pointage du jour</small></div>
                <div className="role-guide-row"><span>Clientèle</span><small>Carnet clients & visites</small></div>
                <div className="role-guide-row"><span>Catalogue</span><small>Offres, galerie et durées</small></div>
              </aside>
            </div>
          )}
        </div>
      </main>

      {/* Adaptive mobile bottom nav matching active role */}
      <nav
        className="salon-bottom-nav"
        aria-label="Navigation espace salon"
        style={{ gridTemplateColumns: `repeat(${Math.max(2, visibleTabs.length + 1)}, minmax(0, 1fr))` }}
      >
        {visibleTabs.map(item => {
          const Icon = item.icon;
          const active = tab === item.id;
          const isOffersTab = item.id === "services";
          return (
            <button
              key={item.id}
              type="button"
              className={`${isOffersTab ? "bottom-nav-featured-btn" : ""} ${active ? "bottom-nav-active" : ""}`}
              onClick={() => setTab(item.id)}
            >
              <span className="salon-nav-icon">
                <Icon size={18} />
                {(item.id === "appointments" || item.id === "checkin") && todayBookings.length > 0 && (
                  <em className="salon-nav-badge">{todayBookings.length}</em>
                )}
              </span>
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => setProfileSwitcherOpen(true)}>
          <span className="salon-nav-icon"><Lock size={17} /></span>
          <span>Profil</span>
        </button>
      </nav>

      {salon.plan === "free" && (
        <SubscriptionFloat
          forceVisible
          planName={PLAN_DETAILS[salon.plan].name}
          onUpgradeClick={() => setUpgradeModalOpen(true)}
        />
      )}

      {upgradeModalOpen && (
        <UpgradePlanModal
          currentPlan={salon.plan}
          salonName={salon.name}
          onSelectPlan={plan => {
            setData(prev => ({
              ...prev,
              salons: prev.salons.map(item => (item.id === salon.id ? { ...item, plan } : item)),
            }));
            addNotification({
              title: `Offre ${PLAN_DETAILS[plan].name} sélectionnée`,
              body: `Votre salon ${salon.name} est passé sur la formule ${PLAN_DETAILS[plan].name} (${formatMoney(PLAN_DETAILS[plan].price)}${PLAN_DETAILS[plan].period}).`,
              audience: "salon",
              salonCode: salon.code,
              kind: "system",
              targetUrl: "/gestion",
            });
            setUpgradeModalOpen(false);
            showToast(`Formule ${PLAN_DETAILS[plan].name} activée !`);
          }}
          onClose={() => setUpgradeModalOpen(false)}
        />
      )}

      {profileSwitcherOpen && (
        <TeamPinModal
          managers={salonManagers}
          activeManagerId={activeManager?.id ?? ""}
          onSelect={managerId => {
            setData(prev => ({ ...prev, activeManagerId: managerId }));
            setProfileSwitcherOpen(false);
            const target = salonManagers.find(m => m.id === managerId);
            if (target) showToast(`Session ouverte : ${target.name} (${target.role})`);
          }}
          onClose={() => setProfileSwitcherOpen(false)}
        />
      )}

      {resetPinTarget && (
        <div className="modal-backdrop" role="presentation" onClick={() => setResetPinTarget(null)}>
          <section className="scan-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="scan-modal-head">
              <span className="eyebrow">MODIFIER LE PIN</span>
              <button type="button" onClick={() => setResetPinTarget(null)} aria-label="Fermer"><X size={19} /></button>
            </div>
            <h3>Nouveau PIN pour {resetPinTarget.name}</h3>
            <p className="small-muted">Le code PIN est haché avant enregistrement.</p>
            <form className="stacked-form" onSubmit={saveResetPin} style={{ marginTop: 12 }}>
              <label>
                Nouveau code PIN (4 à 6 chiffres)
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4,6}"
                  maxLength={6}
                  placeholder="••••"
                  className="otp-digit-input"
                  value={resetPinValue}
                  onChange={e => setResetPinValue(e.target.value.replace(/\D/g, "").slice(0, 6))}
                />
              </label>
              <button className="button button-primary button-wide" type="submit">Enregistrer le PIN</button>
            </form>
          </section>
        </div>
      )}

      {scanOpen && canScan && (
        <QrScannerModal
          title="Scanner un ticket client"
          subtitle="Scannez le QR code du ticket présenté par la cliente ou saisissez sa référence."
          placeholder="Ex. NL-82K4"
          onDetected={handleScanDetected}
          onClose={() => setScanOpen(false)}
        />
      )}

      {scanResult && (
        <div className="modal-backdrop" role="presentation" onClick={() => setScanResult(null)}>
          <section className="scan-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="scan-modal-head">
              <span className="eyebrow">VÉRIFICATION DU TICKET</span>
              <button type="button" onClick={() => setScanResult(null)} aria-label="Fermer"><X size={19} /></button>
            </div>
            {scanResult.booking ? (
              <>
                <div className={`scan-result ${scanResult.booking.status === "confirmed" ? "scan-valid" : "scan-invalid"}`}>
                  <span className="scan-result-icon">{scanResult.booking.status === "confirmed" ? <Check size={17} /> : <X size={17} />}</span>
                  <div>
                    <b>{scanResult.booking.clientName} · {scanResult.booking.serviceName}</b>
                    <small>{scanResult.booking.time} · {formatDate(scanResult.booking.date)} · {scanResult.booking.stylist}</small>
                    <small>{scanResult.booking.status === "confirmed" ? "Ticket valide !" : "Ce ticket a déjà été pointé ou annulé."}</small>
                  </div>
                </div>
                {scanResult.booking.status === "confirmed" && (
                  <button type="button" className="button button-primary button-wide" onClick={() => confirmCheckIn(scanResult.booking!.id)}>
                    Confirmer l’arrivée <Check size={16} />
                  </button>
                )}
              </>
            ) : (
              <div className="scan-result scan-invalid">
                <span className="scan-result-icon"><X size={17} /></span>
                <div><b>Ticket introuvable</b><small>Référence lue : {scanResult.raw}</small></div>
              </div>
            )}
          </section>
        </div>
      )}

      {qrModalOpen && isPrincipal && <SalonQrShareModal salon={salon} onClose={() => setQrModalOpen(false)} />}
      {toastMsg && <div className="copy-notice"><Check size={14} /> {toastMsg}</div>}
    </div>
  );
}

function UpgradePlanModal({
  currentPlan,
  salonName,
  onSelectPlan,
  onClose,
}: {
  currentPlan: SalonPlan;
  salonName: string;
  onSelectPlan: (plan: SalonPlan) => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<SalonPlan>(currentPlan === "free" ? "annual" : currentPlan);
  const [payMethod, setPayMethod] = useState<"Wave" | "Orange Money" | "Carte bancaire">("Wave");
  const plans: SalonPlan[] = ["free", "monthly", "annual"];

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="scan-modal upgrade-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="scan-modal-head">
          <span className="eyebrow">ABONNEMENT SALON</span>
          <button type="button" onClick={onClose} aria-label="Fermer"><X size={19} /></button>
        </div>
        <h3>Choisir la formule pour {salonName}</h3>
        <p className="small-muted">
          Le mode gratuit est actif par défaut. Passez à l’offre Mensuel ou Annuel (clients illimités) quand vous le souhaitez.
        </p>

        <div className="upgrade-plan-list">
          {plans.map(planId => {
            const detail = PLAN_DETAILS[planId];
            const isSelected = chosen === planId;
            return (
              <button
                key={planId}
                type="button"
                className={`upgrade-plan-option ${isSelected ? "upgrade-plan-selected" : ""}`}
                onClick={() => setChosen(planId)}
              >
                <div>
                  <strong>{detail.name} {detail.badge ? `· ${detail.badge}` : ""}</strong>
                  <small>{formatClientLimit(planId)} · {detail.managerLimit} gérants</small>
                </div>
                <span className="upgrade-plan-price">
                  {formatMoney(detail.price)}<small>{detail.period}</small>
                </span>
              </button>
            );
          })}
        </div>

        {chosen !== "free" && (
          <div className="upgrade-pay-methods">
            <span className="eyebrow">MOYEN DE PAIEMENT SOUHAITÉ</span>
            <div className="upgrade-pay-grid">
              {(["Wave", "Orange Money", "Carte bancaire"] as const).map(method => (
                <button
                  key={method}
                  type="button"
                  className={payMethod === method ? "upgrade-pay-active" : ""}
                  onClick={() => setPayMethod(method)}
                >
                  {method}
                </button>
              ))}
            </div>
            <small className="small-muted">
              Activation {payMethod} · votre formule est enregistrée immédiatement (paiement définitif confirmé lors de la mise en ligne).
            </small>
          </div>
        )}

        <div className="pin-modal-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Plus tard</button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => onSelectPlan(chosen)}
          >
            <Crown size={15} /> {chosen === "free" ? "Rester en Gratuit" : `Activer ${PLAN_DETAILS[chosen].name} (${payMethod})`}
          </button>
        </div>
      </section>
    </div>
  );
}

function TeamPinModal({
  managers,
  activeManagerId,
  onSelect,
  onClose,
}: {
  managers: Manager[];
  activeManagerId: string;
  onSelect: (managerId: string) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<Manager | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);

  const isLocked = Date.now() < lockedUntil;

  const submitPin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    if (Date.now() < lockedUntil) {
      setError("Trop d’essais. Patientez quelques secondes.");
      return;
    }
    if (!selected.pinHash) {
      onSelect(selected.id);
      return;
    }
    const ok = await verifyPin(pin, selected.pinHash);
    if (!ok) {
      const nextAttempts = attempts + 1;
      setAttempts(nextAttempts);
      setPin("");
      if (nextAttempts >= 5) {
        setLockedUntil(Date.now() + 60_000);
        setAttempts(0);
        setError("Profil verrouillé pendant 60 secondes après 5 erreurs.");
      } else {
        setError(`Code PIN incorrect (${5 - nextAttempts} essai${5 - nextAttempts > 1 ? "s" : ""} restant${5 - nextAttempts > 1 ? "s" : ""}).`);
      }
      return;
    }
    setAttempts(0);
    setError("");
    onSelect(selected.id);
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="scan-modal pin-switcher-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="scan-modal-head">
          <span className="eyebrow">ACCÈS ÉQUIPE PAR PIN</span>
          <button type="button" onClick={onClose} aria-label="Fermer"><X size={19} /></button>
        </div>

        {!selected ? (
          <>
            <h3>Choisissez votre profil</h3>
            <p className="small-muted">Chaque membre ouvre uniquement l’interface dédiée à son rôle.</p>
            <div className="pin-profile-grid">
              {managers.map(m => (
                <button
                  key={m.id}
                  type="button"
                  className={`pin-profile-card ${m.id === activeManagerId ? "pin-profile-active" : ""}`}
                  onClick={() => { setSelected(m); setPin(""); setError(""); }}
                >
                  <span className={`manager-avatar ${m.role === "Principale" ? "principal-avatar" : ""}`}>
                    {m.name.split(" ").map(n => n[0]).join("").slice(0, 2)}
                  </span>
                  <b>{m.name}</b>
                  <span className={`role-pill role-${m.role.toLowerCase()}`}>{m.role}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <form className="stacked-form" onSubmit={submitPin}>
            <div className="pin-selected-head">
              <span className={`manager-avatar ${selected.role === "Principale" ? "principal-avatar" : ""}`}>
                {selected.name.split(" ").map(n => n[0]).join("").slice(0, 2)}
              </span>
              <div>
                <b>{selected.name}</b>
                <small>{selected.role}</small>
              </div>
            </div>

            {selected.pinHash ? (
              <label>
                Entrez votre code PIN
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••"
                  className="otp-digit-input"
                  value={pin}
                  disabled={isLocked}
                  onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  autoFocus
                />
              </label>
            ) : (
              <p className="small-muted">Aucun PIN n’est encore défini pour ce profil. Demandez à la Principale d’en configurer un.</p>
            )}

            {error && <p className="form-message" role="alert">{error}</p>}

            <div className="pin-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setSelected(null)}>Retour</button>
              <button type="submit" className="button button-primary" disabled={isLocked || (Boolean(selected.pinHash) && pin.length < 4)}>
                Déverrouiller
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function StatCard({ label, value, note, icon: Icon, tone }: { label: string; value: string; note: string; icon: typeof CalendarDays; tone: string }) {
  return (
    <div className="stat-card">
      <span className={`stat-icon ${tone}`}><Icon size={17} /></span>
      <span className="stat-label">{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

function GalleryManager({
  salon,
  setData,
}: {
  salon: Salon;
  setData: (updater: DemoData | ((prev: DemoData) => DemoData)) => void;
}) {
  const [categoryName, setCategoryName] = useState("");
  const [serviceType, setServiceType] = useState<ServiceCategory>("coiffure");
  const [durationMode, setDurationMode] = useState<"linked" | "custom">("linked");
  const [linkedServiceId, setLinkedServiceId] = useState<string>(salon.services[0]?.id ?? "");
  const [photoTitle, setPhotoTitle] = useState("");
  const [photoCategory, setPhotoCategory] = useState(salon.portfolioCategories[0] ?? "Tresses");
  const [photoDuration, setPhotoDuration] = useState("90");
  const [activeCategory, setActiveCategory] = useState("Toutes");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const categories = salon.portfolioCategories;
  const visiblePhotos = activeCategory === "Toutes"
    ? salon.portfolioPhotos
    : salon.portfolioPhotos.filter(photo => photo.category === activeCategory);

  const selectedService = salon.services.find(s => s.id === linkedServiceId);

  const addCategory = (event: React.FormEvent) => {
    event.preventDefault();
    const value = categoryName.trim().replace(/\s+/g, " ");
    if (!value) return;
    if (categories.some(item => item.toLocaleLowerCase("fr") === value.toLocaleLowerCase("fr"))) {
      setMessage("Cette catégorie existe déjà.");
      return;
    }
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id ? { ...item, portfolioCategories: [...item.portfolioCategories, value] } : item,
      ),
    }));
    setPhotoCategory(value);
    setActiveCategory(value);
    setCategoryName("");
    setMessage(`Catégorie « ${value} » ajoutée.`);
  };

  const uploadPhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setMessage("");
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      setMessage("Choisissez une image JPG, PNG ou WebP.");
      return;
    }
    if (salon.portfolioPhotos.length >= MAX_GALLERY_PHOTOS) {
      setMessage(`Limite locale de ${MAX_GALLERY_PHOTOS} photos atteinte.`);
      return;
    }

    const useLinked = durationMode === "linked" && Boolean(selectedService);
    const effectiveType: ServiceCategory = useLinked ? selectedService!.category : serviceType;
    const effectiveDuration = useLinked ? selectedService!.duration : Math.max(15, Number(photoDuration) || 60);
    const effectiveTitle = photoTitle.trim() || (useLinked ? selectedService!.name : file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));
    const category = photoCategory || (effectiveType === "maquillage" ? "Maquillage" : "Coiffure");

    setBusy(true);
    try {
      const imageUrl = await compressImage(file);
      const photo = {
        id: `photo-${makeId().toLowerCase()}`,
        title: effectiveTitle,
        category,
        serviceType: effectiveType,
        linkedServiceId: useLinked ? selectedService!.id : undefined,
        imageUrl,
        durationMinutes: effectiveDuration,
      };
      setData(prev => ({
        ...prev,
        salons: prev.salons.map(item =>
          item.id === salon.id
            ? {
                ...item,
                portfolioCategories: item.portfolioCategories.includes(category) ? item.portfolioCategories : [...item.portfolioCategories, category],
                portfolioPhotos: [...item.portfolioPhotos, photo],
              }
            : item,
        ),
      }));
      setPhotoTitle("");
      setActiveCategory(category);
      setMessage(`« ${effectiveTitle} » (${effectiveType === "maquillage" ? "Maquillage" : "Coiffure"} · ${formatDuration(effectiveDuration)}) ajoutée.`);
    } catch {
      setMessage("Impossible de traiter cette image.");
    } finally {
      setBusy(false);
    }
  };

  const updatePhotoDuration = (photoId: string, durationMinutes: number) => {
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id
          ? {
              ...item,
              portfolioPhotos: item.portfolioPhotos.map(p => (p.id === photoId ? { ...p, durationMinutes } : p)),
            }
          : item,
      ),
    }));
  };

  const removePhoto = (id: string) => {
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id ? { ...item, portfolioPhotos: item.portfolioPhotos.filter(photo => photo.id !== id) } : item,
      ),
    }));
  };

  return (
    <section className="panel gallery-manager-panel">
      <div className="panel-heading">
        <div><span className="eyebrow">COIFFURE & MAQUILLAGE</span><h2>Galerie liée aux prestations & durées</h2></div>
        <span className="small-muted">{salon.portfolioPhotos.length} / {MAX_GALLERY_PHOTOS} photos</span>
      </div>
      <p className="gallery-manager-intro">
        Importez la photo correspondant exactement à la coiffure ou au maquillage. Choisissez soit une prestation existante (durée et tarif hérités), soit une durée libre.
      </p>

      <div className="gallery-tools">
        <form className="gallery-category-form" onSubmit={addCategory}>
          <label htmlFor="new-hairstyle-category">Créer une catégorie</label>
          <div>
            <input id="new-hairstyle-category" value={categoryName} onChange={e => setCategoryName(e.target.value)} placeholder="Ex. Knotless, Mariée…" maxLength={40} />
            <button className="button button-secondary button-small" type="submit"><Plus size={14} /> Ajouter</button>
          </div>
        </form>

        <div className="gallery-mode-toggle" role="tablist" aria-label="Mode de durée">
          <button
            type="button"
            className={durationMode === "linked" ? "auth-tab-active" : ""}
            onClick={() => setDurationMode("linked")}
          >
            <Link2 size={14} /> Lier à une prestation
          </button>
          <button
            type="button"
            className={durationMode === "custom" ? "auth-tab-active" : ""}
            onClick={() => setDurationMode("custom")}
          >
            <Clock3 size={14} /> Durée libre
          </button>
        </div>

        <div className="gallery-upload-form gallery-upload-form-duration">
          {durationMode === "linked" ? (
            <div>
              <label htmlFor="linked-service">Prestation liée</label>
              <select id="linked-service" value={linkedServiceId} onChange={e => setLinkedServiceId(e.target.value)}>
                {salon.services.length === 0 ? (
                  <option value="">Aucune prestation</option>
                ) : (
                  salon.services.map(srv => (
                    <option key={srv.id} value={srv.id}>
                      {srv.name} ({srv.category === "maquillage" ? "Maquillage" : "Coiffure"} · {formatDuration(srv.duration)})
                    </option>
                  ))
                )}
              </select>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="gallery-service-type">Type</label>
                <select id="gallery-service-type" value={serviceType} onChange={e => setServiceType(e.target.value as ServiceCategory)}>
                  <option value="coiffure">Coiffure</option>
                  <option value="maquillage">Maquillage</option>
                </select>
              </div>
              <div>
                <label htmlFor="hairstyle-duration">Durée</label>
                <select id="hairstyle-duration" value={photoDuration} onChange={e => setPhotoDuration(e.target.value)}>
                  {[30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map(min => (
                    <option key={min} value={min}>{formatDuration(min)}</option>
                  ))}
                </select>
              </div>
            </>
          )}
          <div>
            <label htmlFor="hairstyle-title">Titre du modèle</label>
            <input id="hairstyle-title" value={photoTitle} onChange={e => setPhotoTitle(e.target.value)} placeholder={durationMode === "linked" && selectedService ? selectedService.name : "Nom du modèle"} maxLength={60} />
          </div>
          <div>
            <label htmlFor="hairstyle-category">Catégorie</label>
            <select id="hairstyle-category" value={photoCategory} onChange={e => setPhotoCategory(e.target.value)}>
              {categories.map(category => <option key={category} value={category}>{category}</option>)}
            </select>
          </div>
          <label className={`button button-primary gallery-upload-btn-inline ${busy ? "upload-disabled" : ""}`} htmlFor="hairstyle-file">
            <Upload size={15} /> {busy ? "Import…" : "Importer photo"}
            <input id="hairstyle-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} disabled={busy} />
          </label>
        </div>
      </div>

      {message && <p className="gallery-feedback" role="status">{message}</p>}

      <div className="gallery-admin-filters">
        <button className={activeCategory === "Toutes" ? "gallery-filter-active" : ""} onClick={() => setActiveCategory("Toutes")}>
          Toutes <span>{salon.portfolioPhotos.length}</span>
        </button>
        {categories.map(category => (
          <button key={category} className={activeCategory === category ? "gallery-filter-active" : ""} onClick={() => setActiveCategory(category)}>
            {category} <span>{salon.portfolioPhotos.filter(p => p.category === category).length}</span>
          </button>
        ))}
      </div>

      {visiblePhotos.length ? (
        <div className="gallery-admin-grid">
          {visiblePhotos.map(photo => {
            const linked = photo.linkedServiceId ? salon.services.find(s => s.id === photo.linkedServiceId) : undefined;
            return (
              <article className="gallery-admin-card" key={photo.id}>
                <img src={photo.imageUrl} alt={photo.title} loading="lazy" />
                <div className="gallery-admin-card-copy">
                  <div>
                    <span className="gallery-type-chip">
                      {photo.serviceType === "maquillage" ? "Maquillage" : "Coiffure"} · {linked ? "Liée" : "Libre"}
                    </span>
                    <b>{photo.title}</b>
                    <small>{photo.category}{linked ? ` · ${formatMoney(linked.price)}` : ""}</small>
                    <select
                      className="mini-duration-select"
                      aria-label={`Durée pour ${photo.title}`}
                      value={linked?.duration ?? photo.durationMinutes}
                      disabled={Boolean(linked)}
                      onChange={e => updatePhotoDuration(photo.id, Number(e.target.value))}
                    >
                      {[30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map(min => (
                        <option key={min} value={min}>{formatDuration(min)}</option>
                      ))}
                    </select>
                  </div>
                  <button className="remove-photo" onClick={() => removePhoto(photo.id)} aria-label={`Retirer ${photo.title}`}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="gallery-empty"><ImageIcon size={21} /><b>Aucune photo publiée</b><span>Ajoutez une image de coiffure ou maquillage avec sa durée.</span></div>
      )}
    </section>
  );
}

async function compressImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1200;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) { bitmap.close(); throw new Error("Canvas indisponible"); }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.78));
  if (!blob) throw new Error("Compression impossible");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Lecture impossible"));
    reader.onerror = () => reject(reader.error ?? new Error("Lecture impossible"));
    reader.readAsDataURL(blob);
  });
}
