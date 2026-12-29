import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { ArrowRight, BadgeCheck, CalendarDays, Check, CheckCircle2, ChevronDown, Clock3, Copy, Crown, ExternalLink, Image as ImageIcon, LayoutDashboard, LogOut, Menu, MoreHorizontal, Plus, QrCode, ScanLine, Scissors, Search, ShieldCheck, Sparkles, Trash2, Upload, Users, X } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { DemoNote } from "@/components/Site";
import { formatDate, formatMoney, makeId, managerLimitForPlan, useDemo, type Booking, type DemoData, type Manager, type Salon } from "@/lib/demoStore";
import { enablePushNotifications } from "@/lib/push";
import { trpc } from "@/lib/trpc";

type Tab = "overview" | "appointments" | "clients" | "team" | "services" | "gallery";
const tabs: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "Vue d’ensemble", icon: LayoutDashboard },
  { id: "appointments", label: "Réservations", icon: CalendarDays },
  { id: "clients", label: "Clientèle", icon: Users },
  { id: "team", label: "Équipe & accès", icon: ShieldCheck },
  { id: "services", label: "Prestations", icon: Scissors },
  { id: "gallery", label: "Portfolio beauté", icon: ImageIcon },
];
const today = () => new Date().toISOString().slice(0, 10);
const daysAgoIso = (days: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};
const MAX_DEMO_PHOTOS = 8;

export default function Dashboard() {
  const { user, isAuthenticated } = useAuth();
  const { data: localData, setData } = useDemo();
  const dashboardQuery = trpc.salonDashboard.summary.useQuery(undefined, { enabled: isAuthenticated, retry: false });
  const isServerMode = Boolean(dashboardQuery.data);
  const dashboardUtils = trpc.useUtils();
  const checkInMutation = trpc.salonDashboard.checkIn.useMutation({ onSuccess: () => dashboardUtils.salonDashboard.summary.invalidate() });
  const data = dashboardQuery.data
    ? ({ salons: [dashboardQuery.data.salon], bookings: dashboardQuery.data.bookings, managers: dashboardQuery.data.managers } as unknown as DemoData)
    : localData;
  const salon = data.salons.find(s => s.status === "approved") ?? data.salons[0];
  const [tab, setTab] = useState<Tab>("overview");
  const [scanOpen, setScanOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [managerName, setManagerName] = useState("");
  const [managerEmail, setManagerEmail] = useState("");
  const [managerRole, setManagerRole] = useState<Manager["role"]>("Planning");
  const [copyNotice, setCopyNotice] = useState(false);
  const [pushNotice, setPushNotice] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const bookings = useMemo(() => data.bookings.filter(b => b.salonCode === salon?.code), [data.bookings, salon?.code]);
  const todayStr = today();
  const todayBookings = useMemo(() => bookings.filter(b => b.date === todayStr && b.status !== "cancelled"), [bookings, todayStr]);
  const clients = useMemo(() => Array.from(new Map(bookings.map(b => [b.clientPhone, b])).values()), [bookings]);
  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLocaleLowerCase("fr");
    if (!q) return clients;
    return clients.filter(c => c.clientName.toLocaleLowerCase("fr").includes(q) || c.clientPhone.toLocaleLowerCase("fr").includes(q));
  }, [clients, clientSearch]);
  const weeklyClientsCount = useMemo(() => {
    const cutoff = daysAgoIso(7);
    const phones = new Set(bookings.filter(b => b.status !== "cancelled" && b.date >= cutoff && b.date <= todayStr).map(b => b.clientPhone));
    return phones.size;
  }, [bookings, todayStr]);
  const attendanceStats = useMemo(() => {
    const cutoff = daysAgoIso(30);
    const recent = bookings.filter(b => b.status !== "cancelled" && b.date >= cutoff && b.date <= todayStr);
    const checkedIn = recent.filter(b => b.status === "checked_in").length;
    return { total: recent.length, checkedIn, rate: recent.length ? `${Math.round((checkedIn / recent.length) * 100)}%` : "—" };
  }, [bookings, todayStr]);
  const principalName = isAuthenticated ? (user?.name || "Responsable salon") : "Ndeye Ndiaye";
  const principalFirstName = principalName.split(" ")[0] || principalName;
  const principalInitial = (principalName.trim()[0] || "N").toUpperCase();
  const principalEmail = isAuthenticated ? (user?.email || "") : "ndeye@maisomnia.sn";
  const managerLimit = salon ? managerLimitForPlan(salon.plan) : 0;
  const managerSlotsUsed = data.managers.length + 1;
  const scanCandidate = useMemo(() => {
    const cleaned = query.trim();
    const qrMatch = cleaned.match(/ticket\/([^?/#]+)/i);
    const tokenMatch = cleaned.match(/[?&]token=([^&]+)/i);
    const ref = qrMatch?.[1] ?? cleaned;
    const token = tokenMatch?.[1] ? decodeURIComponent(tokenMatch[1]) : cleaned;
    return bookings.find(b => b.id.toLowerCase() === ref.toLowerCase() || (b.ticketToken && b.ticketToken === token));
  }, [bookings, query]);
  const scannedToken = useMemo(() => {
    const match = query.trim().match(/[?&]token=([^&]+)/i);
    return match?.[1] ? decodeURIComponent(match[1]) : undefined;
  }, [query]);
  const addManager = (event: React.FormEvent) => {
    event.preventDefault();
    if (!managerName.trim() || managerSlotsUsed >= managerLimit) return;
    setData(prev => ({ ...prev, managers: [...prev.managers, { id: `m-${makeId().toLowerCase()}`, name: managerName.trim(), email: managerEmail.trim(), role: managerRole }] }));
    setManagerName("");
    setManagerEmail("");
  };
  const removeManager = (id: string) => setData(prev => ({ ...prev, managers: prev.managers.filter(m => m.id !== id) }));
  const checkIn = () => {
    if (!scanCandidate || scanCandidate.date !== today() || scanCandidate.status !== "confirmed") return;
    if (isServerMode) {
      checkInMutation.mutate({ reference: scanCandidate.id, token: scannedToken && scannedToken.length >= 20 ? scannedToken : undefined });
    } else {
      setData(prev => ({ ...prev, bookings: prev.bookings.map(b => b.id === scanCandidate.id ? { ...b, status: "checked_in" } : b) }));
    }
  };
  const shareCode = async () => {
    if (!salon) return;
    await navigator.clipboard?.writeText(`${window.location.origin}/salon/${salon.code}`);
    setCopyNotice(true);
    window.setTimeout(() => setCopyNotice(false), 1800);
  };
  const enableSalonPush = async () => {
    setPushNotice("");
    try {
      const result = await enablePushNotifications({ salonCode: salon?.code });
      setPushNotice(result.enabled ? "Notifications activées" : result.reason === "denied" ? "Permission refusée" : "Notifications indisponibles ici");
    } catch {
      setPushNotice("Activation impossible pour le moment");
    }
    window.setTimeout(() => setPushNotice(""), 3000);
  };
  if (!salon) return <div className="dashboard-empty"><span className="eyebrow">Espace salon</span><h1>Inscrivez d’abord votre salon.</h1><p>Après validation, votre espace de gestion sera disponible ici.</p><Link href="/inscrire" className="button button-primary">Inscrire mon salon <ArrowRight size={16}/></Link></div>;

  return <div className="dashboard-shell">
    <aside className={`dashboard-sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
      <div className="sidebar-brand"><Link href="/" className="brand" aria-label="NALIA, accueil"><img className="brand-logo" src="/brand/nalia-wordmark.png" alt="NALIA"/></Link><button className="mobile-close" onClick={() => setMobileNavOpen(false)} aria-label="Fermer le menu"><X size={18}/></button></div>
      <div className="sidebar-salon"><span className="salon-avatar">{salon.name.slice(0, 1)}</span><span><b>{salon.name}</b><small><i/> {salon.status === "approved" ? "Salon validé" : "En attente"}</small></span><ChevronDown size={15}/></div>
      <span className="sidebar-section-label">VOTRE ACTIVITÉ</span>
      <nav className="dashboard-nav">{tabs.map(item => { const Icon = item.icon; return <button key={item.id} className={tab === item.id ? "dashboard-nav-active" : ""} onClick={() => { setTab(item.id); setMobileNavOpen(false); }}><Icon size={17}/>{item.label}{item.id === "appointments" && todayBookings.length > 0 && <span className="nav-count">{todayBookings.length}</span>}</button>; })}</nav>
      <div className="sidebar-bottom"><Link href={`/salon/${salon.code}`} className="sidebar-public"><span><ExternalLink size={16}/></span><span><b>Voir mon espace public</b><small>Code {salon.code}</small></span><ArrowRight size={14}/></Link><div className="sidebar-user"><span className="user-avatar">{principalInitial}</span><span><b>{principalName}</b><small>Gestionnaire principal</small></span><button title="Retour à l’accueil" onClick={() => window.location.href = "/"}><LogOut size={15}/></button></div></div>
    </aside>
    <main className="dashboard-main">
      <header className="dashboard-topbar"><button className="mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Ouvrir le menu"><Menu size={20}/></button><div className="breadcrumb"><span>Mon salon</span><ArrowRight size={13}/><b>{tabs.find(t => t.id === tab)?.label}</b></div><div className="topbar-right"><button className="button button-secondary button-small" onClick={enableSalonPush}><BadgeCheck size={14}/> Activer les notifications</button>{pushNotice && <span className="live-indicator">{pushNotice}</span>}<button className="topbar-avatar" aria-label="Profil">{principalInitial}</button></div></header>
      <div className="dashboard-content">
        <div className="dash-welcome"><div><span className="eyebrow">{new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date())}</span><h1>{tab === "overview" ? <>Bonjour {principalFirstName} <span>✳</span></> : tabs.find(t => t.id === tab)?.label}</h1><p>{tab === "overview" ? "Voici ce qui se passe chez vous aujourd’hui." : `Gérez ${tab === "team" ? "les accès de votre équipe" : tab === "appointments" ? "les rendez-vous de votre salon" : tab === "clients" ? "les fiches et visites de vos clients" : tab === "gallery" ? "les photos de coiffures, de maquillage et leurs catégories" : "votre catalogue de prestations"}.`}</p></div><button className="button button-secondary share-public" onClick={shareCode}><Copy size={15}/>{copyNotice ? "Lien copié" : "Partager mon code"}</button></div>
        {tab === "overview" && <>
          <div className="stats-grid"><StatCard label="Rendez-vous aujourd’hui" value={String(todayBookings.length).padStart(2, "0")} note="sur votre planning" icon={CalendarDays} tone="peach"/><StatCard label="Clients (7 jours)" value={String(weeklyClientsCount).padStart(2, "0")} note={isServerMode ? "données serveur" : "calculé sur la démo"} icon={Users} tone="sage"/><StatCard label="Taux de présence" value={attendanceStats.rate} note={`${attendanceStats.checkedIn} / ${attendanceStats.total} pointés (30 j)`} icon={BadgeCheck} tone="lilac"/><StatCard label="Chiffre du jour" value={formatMoney(todayBookings.reduce((sum, b) => sum + b.price, 0))} note="prévisionnel" icon={Sparkles} tone="cream"/></div>
          <div className="dashboard-columns"><section className="panel appointments-panel"><div className="panel-heading"><div><span className="eyebrow">VOTRE PLANNING</span><h2>Les prochains rendez-vous</h2></div><button className="button button-quiet button-small" onClick={() => setTab("appointments")}>Tout voir <ArrowRight size={14}/></button></div>{todayBookings.length ? <div className="appointment-list">{todayBookings.map(b => <AppointmentRow key={b.id} booking={b} onCheck={() => { setQuery(b.id); setScanOpen(true); }}/>)}</div> : <EmptyPanel message="Aucun rendez-vous aujourd’hui."/>}<button className="scan-shortcut" onClick={() => setScanOpen(true)}><span><ScanLine size={17}/></span><div><b>Scanner un ticket QR</b><small>Confirmez l’arrivée de votre client.</small></div><ArrowRight size={15}/></button></section>
            <section className="panel quick-panel"><div className="panel-heading"><div><span className="eyebrow">RACCOURCIS</span><h2>Tout à portée de main</h2></div><MoreHorizontal size={19}/></div><div className="quick-actions"><button onClick={() => setTab("appointments")}><span className="quick-icon quick-peach"><CalendarDays size={18}/></span><span><b>Voir le planning</b><small>{todayBookings.length} rendez-vous aujourd’hui</small></span><ArrowRight size={14}/></button><button onClick={() => setTab("team")}><span className="quick-icon quick-lilac"><Users size={18}/></span><span><b>Gérer mon équipe</b><small>{managerSlotsUsed} / {managerLimit} places utilisées</small></span><ArrowRight size={14}/></button><button onClick={() => setTab("gallery")}><span className="quick-icon quick-sage"><ImageIcon size={18}/></span><span><b>Portfolio beauté</b><small>{salon.portfolioPhotos.length} exemples disponibles</small></span><ArrowRight size={14}/></button></div><div className="weekly-note"><span className="weekly-spark">✳</span><div><b>Le saviez-vous ?</b><p>Votre code salon <strong>{salon.code}</strong> est prêt à être partagé sur vos réseaux.</p><button onClick={shareCode}>Copier le lien public <ArrowRight size={13}/></button></div></div></section></div>
          <div className="dashboard-footer-note">{!isServerMode && <DemoNote/>}<Link href="/admin">Console de validation <ArrowRight size={13}/></Link></div>
        </>}
        {tab === "appointments" && <section className="panel data-panel"><div className="panel-heading"><div><span className="eyebrow">PLANNING DU SALON</span><h2>Vos rendez-vous</h2></div><button className="button button-primary button-small" onClick={() => setScanOpen(true)}><ScanLine size={15}/> Scanner un ticket</button></div><div className="table-wrap"><table><thead><tr><th>HEURE</th><th>CLIENT</th><th>PRESTATION</th><th>COIFFEUR</th><th>STATUT</th></tr></thead><tbody>{[...bookings].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(b => <tr key={b.id}><td><span className="table-time">{b.time}</span><small>{formatDate(b.date)}</small></td><td><b>{b.clientName}</b><small>{b.clientPhone}</small></td><td>{b.serviceName}<small>{b.duration} min · {formatMoney(b.price)}</small></td><td>{b.stylist}</td><td><span className={`booking-status ${b.status === "checked_in" ? "status-arrived" : ""}`}><i/>{b.status === "checked_in" ? "Présent·e" : b.status === "cancelled" ? "Annulé" : "Confirmé"}</span></td></tr>)}</tbody></table></div>{!isServerMode && <DemoNote/>}</section>}
        {tab === "clients" && <section className="panel data-panel"><div className="panel-heading"><div><span className="eyebrow">VOTRE CARNET</span><h2>Une clientèle fidèle</h2></div><div className="table-search"><Search size={15}/><input placeholder="Rechercher un client" value={clientSearch} onChange={e => setClientSearch(e.target.value)}/></div></div><div className="table-wrap"><table><thead><tr><th>CLIENT</th><th>TÉLÉPHONE</th><th>DERNIÈRE PRESTATION</th><th>RENDEZ-VOUS</th><th>HISTORIQUE</th></tr></thead><tbody>{filteredClients.map(b => { const visits = bookings.filter(item => item.clientPhone === b.clientPhone && item.status !== "cancelled").length; return <tr key={b.clientPhone}><td><span className="client-name"><span>{b.clientName.split(" ").map(n => n[0]).join("").slice(0, 2)}</span><b>{b.clientName}</b></span></td><td>{b.clientPhone}</td><td>{b.serviceName}</td><td>{formatDate(b.date)}</td><td>{visits} {visits > 1 ? "visites" : "visite"}</td></tr>; })}</tbody></table></div>{!isServerMode && <DemoNote/>}</section>}
        {tab === "team" && <div className="team-layout"><section className="panel team-panel"><div className="panel-heading"><div><span className="eyebrow">GESTION DES ACCÈS</span><h2>Les personnes de confiance.</h2></div><span className="manager-limit">{managerSlotsUsed} / {managerLimit}</span></div><p className="team-intro">Le gestionnaire principal conserve le contrôle des accès. Le plafond de cette offre est de {managerLimit} places, responsable principal inclus.</p><div className="manager-list"><div className="manager-row principal-row"><span className="manager-avatar principal-avatar">{principalInitial}</span><div className="manager-details"><b>{principalName}</b><small>{principalEmail || "Compte principal"}</small></div><span className="role-pill role-principal"><Crown size={12}/> Principale</span><span className="principal-lock">Tous les droits</span></div>{data.managers.map(m => <div className="manager-row" key={m.id}><span className="manager-avatar">{m.name.split(" ").map(n => n[0]).join("").slice(0, 2)}</span><div className="manager-details"><b>{m.name}</b><small>{m.email}</small></div><span className={`role-pill role-${m.role.toLowerCase()}`}>{m.role}</span><button className="remove-manager" title="Retirer ce gestionnaire" onClick={() => removeManager(m.id)}><X size={15}/></button></div>)}</div>{managerSlotsUsed < managerLimit ? <form className="invite-manager" onSubmit={addManager}><div className="invite-title"><Plus size={16}/> Ajouter un gestionnaire</div><div className="form-row"><label>Nom<input required value={managerName} onChange={e => setManagerName(e.target.value)} placeholder="Prénom et nom"/></label><label>Email<input required type="email" value={managerEmail} onChange={e => setManagerEmail(e.target.value)} placeholder="nom@salon.sn"/></label></div><div className="form-row"><label>Rôle<select value={managerRole} onChange={e => setManagerRole(e.target.value as Manager["role"])}><option>Planning</option><option>Accueil</option><option>Clientèle</option><option>Catalogue</option></select></label><button className="button button-primary" type="submit"><Plus size={15}/> Inviter</button></div><small className="permission-help">Planning : rendez-vous · Accueil : pointage QR · Clientèle : fiches clients · Catalogue : prestations.</small></form> : <div className="limit-reached"><CheckCircle2 size={17}/> Plafond de {managerLimit} places atteint pour l’offre {salon.plan === "free" ? "Gratuit" : salon.plan === "monthly" ? "Mensuel" : "Annuel"} (principal inclus).</div>}{!isServerMode && <DemoNote/>}</section>
            <aside className="role-guide"><span className="eyebrow">QUI PEUT FAIRE QUOI ?</span><h3>Le bon accès,<br/>pour chaque rôle.</h3><p>La gestionnaire principale garde toujours la maîtrise de l’équipe.</p>{[{ role: "Planning", text: "Voir et organiser les rendez-vous." }, { role: "Accueil", text: "Accueillir et scanner les tickets." }, { role: "Clientèle", text: "Consulter les fiches des clients." }, { role: "Catalogue", text: "Mettre à jour les prestations." }].map(r => <div className="role-guide-row" key={r.role}><span>{r.role}</span><small>{r.text}</small></div>)}</aside></div>}
        {tab === "services" && <section className="panel service-manager-panel"><div className="panel-heading"><div><span className="eyebrow">VOTRE SAVOIR-FAIRE</span><h2>Prestations à la carte</h2></div><span className="small-muted">{salon.services.length} prestations actives</span></div>{salon.services.map(s => <div className="managed-service" key={s.id}><span className="service-icon"><Scissors size={17}/></span><div><b>{s.name}</b><small>{s.description}</small></div><span className="managed-duration"><Clock3 size={13}/>{s.duration} min</span><strong>{formatMoney(s.price)}</strong><span className="active-tag"><i/> Active</span></div>)}<div className="demo-warning">La modification du catalogue sera connectée au compte authentifié lors de l’intégration serveur.</div>{!isServerMode && <DemoNote/>}</section>}
        {tab === "gallery" && <GalleryManager salon={salon} setData={setData}/>}
      </div>
    </main>
    {scanOpen && <ScanDialog value={query} onChange={setQuery} booking={scanCandidate} onClose={() => { setScanOpen(false); setQuery(""); }} onConfirm={checkIn} salonCode={salon.code} serverMode={isServerMode}/>}
  </div>;
}

function StatCard({ label, value, note, icon: Icon, tone }: { label: string; value: string; note: string; icon: typeof CalendarDays; tone: string }) { return <div className="stat-card"><span className={`stat-icon ${tone}`}><Icon size={17}/></span><span className="stat-label">{label}</span><strong>{value}</strong><small>{note}</small></div>; }
function AppointmentRow({ booking, onCheck }: { booking: Booking; onCheck: () => void }) { return <div className="appointment-row"><div className="appointment-time"><b>{booking.time}</b><span>{booking.duration} min</span></div><span className="appointment-avatar">{booking.clientName.split(" ").map(n => n[0]).join("").slice(0, 2)}</span><div className="appointment-person"><b>{booking.clientName}</b><small>{booking.serviceName} · {booking.stylist}</small></div>{booking.status === "checked_in" ? <span className="arrived-pill"><Check size={12}/> Présent·e</span> : <button className="checkin-button" onClick={onCheck}>Pointer <ArrowRight size={13}/></button>}</div>; }
function EmptyPanel({ message }: { message: string }) { return <div className="empty-panel"><CalendarDays size={20}/><p>{message}</p></div>; }

function GalleryManager({ salon, setData }: { salon: Salon; setData: (updater: DemoData | ((prev: DemoData) => DemoData)) => void }) {
  const [categoryName, setCategoryName] = useState("");
  const [photoTitle, setPhotoTitle] = useState("");
  const [photoCategory, setPhotoCategory] = useState(salon.portfolioCategories[0] ?? "");
  const [activeCategory, setActiveCategory] = useState("Toutes");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const categories = salon.portfolioCategories;
  const visiblePhotos = activeCategory === "Toutes" ? salon.portfolioPhotos : salon.portfolioPhotos.filter(photo => photo.category === activeCategory);

  const addCategory = (event: React.FormEvent) => {
    event.preventDefault();
    const value = categoryName.trim().replace(/\s+/g, " ");
    if (!value) return;
    if (categories.some(item => item.toLocaleLowerCase("fr") === value.toLocaleLowerCase("fr"))) {
      setMessage("Cette catégorie existe déjà.");
      return;
    }
    setData(prev => ({ ...prev, salons: prev.salons.map(item => item.id === salon.id ? { ...item, portfolioCategories: [...item.portfolioCategories, value] } : item) }));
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
    if (file.size > 12 * 1024 * 1024) {
      setMessage("Le fichier d’origine dépasse 12 Mo. Choisissez une image plus légère.");
      return;
    }
    if (salon.portfolioPhotos.length >= MAX_DEMO_PHOTOS) {
      setMessage(`Cette maquette locale peut conserver jusqu’à ${MAX_DEMO_PHOTOS} photos pour ce salon. Ce n’est pas une limite commerciale.`);
      return;
    }
    const category = photoCategory || categories[0] || "Tresses";
    setBusy(true);
    try {
      const imageUrl = await compressImage(file);
      const title = photoTitle.trim() || file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
      const photo = { id: `photo-${makeId().toLowerCase()}`, title, category, imageUrl };
      setData(prev => ({ ...prev, salons: prev.salons.map(item => item.id === salon.id ? { ...item, portfolioCategories: item.portfolioCategories.includes(category) ? item.portfolioCategories : [...item.portfolioCategories, category], portfolioPhotos: [...item.portfolioPhotos, photo] } : item) }));
      setPhotoTitle("");
      setActiveCategory(category);
      setMessage(`« ${title} » a été ajouté à la galerie.`);
    } catch {
      setMessage("Cette image n’a pas pu être traitée. Essayez un fichier JPG, PNG ou WebP.");
    } finally {
      setBusy(false);
    }
  };

  const removePhoto = (id: string) => {
    setData(prev => ({ ...prev, salons: prev.salons.map(item => item.id === salon.id ? { ...item, portfolioPhotos: item.portfolioPhotos.filter(photo => photo.id !== id) } : item) }));
    setMessage("La photo a été retirée de la galerie de démonstration.");
  };

  return <section className="panel gallery-manager-panel">
    <div className="panel-heading"><div><span className="eyebrow">VOTRE INSPIRATION</span><h2>Coiffures disponibles</h2></div><span className="small-muted">{salon.portfolioPhotos.length} / {MAX_DEMO_PHOTOS} photos de démo</span></div>
    <p className="gallery-manager-intro">Ajoutez des exemples de coiffures et classez-les par catégories. Les photos seront visibles sur la page publique de votre salon dans cette maquette.</p>
    <div className="gallery-tools">
      <form className="gallery-category-form" onSubmit={addCategory}><label htmlFor="new-hairstyle-category">Créer une catégorie</label><div><input id="new-hairstyle-category" value={categoryName} onChange={event => setCategoryName(event.target.value)} placeholder="Ex. Locks, tresses…" maxLength={40}/><button className="button button-secondary button-small" type="submit"><Plus size={14}/> Ajouter</button></div></form>
      <form className="gallery-upload-form" onSubmit={event => event.preventDefault()}><label htmlFor="hairstyle-title">Titre de la photo <span>(facultatif)</span></label><input id="hairstyle-title" value={photoTitle} onChange={event => setPhotoTitle(event.target.value)} placeholder="Ex. Tresses fines avec motifs" maxLength={60}/><label htmlFor="hairstyle-category">Catégorie</label><select id="hairstyle-category" value={photoCategory} onChange={event => setPhotoCategory(event.target.value)}>{categories.map(category => <option key={category} value={category}>{category}</option>)}{categories.length === 0 && <option value="Tresses">Tresses</option>}</select><label className={`button button-primary gallery-upload-button ${busy || salon.portfolioPhotos.length >= MAX_DEMO_PHOTOS ? "upload-disabled" : ""}`} htmlFor="hairstyle-file"><Upload size={15}/>{busy ? "Traitement…" : "Ajouter une photo"}<input id="hairstyle-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} disabled={busy || salon.portfolioPhotos.length >= MAX_DEMO_PHOTOS}/></label></form>
    </div>
    <div className="gallery-demo-limit"><ShieldCheck size={14}/><span>Prototype local : photos compressées et conservées dans ce navigateur (jusqu’à {MAX_DEMO_PHOTOS} images, 12 Mo maximum à l’import). En production, elles devront être hébergées dans un stockage partagé sécurisé.</span></div>
    {message && <p className="gallery-feedback" role="status">{message}</p>}
    <div className="gallery-admin-filters" aria-label="Filtrer les photos par catégorie"><button className={activeCategory === "Toutes" ? "gallery-filter-active" : ""} onClick={() => setActiveCategory("Toutes")}>Toutes <span>{salon.portfolioPhotos.length}</span></button>{categories.map(category => <button key={category} className={activeCategory === category ? "gallery-filter-active" : ""} onClick={() => setActiveCategory(category)}>{category}<span>{salon.portfolioPhotos.filter(photo => photo.category === category).length}</span></button>)}</div>
    {visiblePhotos.length ? <div className="gallery-admin-grid">{visiblePhotos.map(photo => <article className="gallery-admin-card" key={photo.id}><img src={photo.imageUrl} alt={photo.title} loading="lazy"/><div className="gallery-admin-card-copy"><div><b>{photo.title}</b><small>{photo.category}</small></div><button className="remove-photo" onClick={() => removePhoto(photo.id)} aria-label={`Retirer ${photo.title}`} title="Retirer la photo"><Trash2 size={15}/></button></div></article>)}</div> : <div className="gallery-empty"><ImageIcon size={21}/><b>Aucune photo dans cette catégorie</b><span>Ajoutez une image pour présenter vos coiffures.</span></div>}
    <div className="demo-warning">La sélection et l’affichage des photos fonctionnent dans la démo. Les fichiers ne sont pas encore partagés entre appareils ni reliés à un compte authentifié.</div>
  </section>;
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
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Lecture impossible"));
    reader.onerror = () => reject(new Error("Lecture impossible"));
    reader.readAsDataURL(blob);
  });
}

function ScanDialog({ value, onChange, booking, onClose, onConfirm, salonCode, serverMode = false }: { value: string; onChange: (v: string) => void; booking: Booking | undefined; onClose: () => void; onConfirm: () => void; salonCode: string; serverMode?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraMessage, setCameraMessage] = useState("");
  useEffect(() => {
    let stream: MediaStream | undefined;
    let active = true;
    let timer: number | undefined;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setCameraMessage("La caméra n’est pas disponible ici. Saisissez la référence du ticket ci-dessous."); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } });
        if (videoRef.current) videoRef.current.srcObject = stream;
        const Detector = (window as Window & { BarcodeDetector?: new (options: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
        if (!Detector) { setCameraMessage("La lecture caméra n’est pas prise en charge par ce navigateur. Vous pouvez saisir la référence."); return; }
        const detector = new Detector({ formats: ["qr_code"] });
        const scan = async () => {
          if (!active || !videoRef.current) return;
          try { const codes = await detector.detect(videoRef.current); if (codes[0]?.rawValue) { onChange(codes[0].rawValue); return; } } catch { /* le scan continue jusqu’à la fermeture */ }
          timer = window.setTimeout(scan, 450);
        };
        void scan();
      } catch { setCameraMessage("Autorisez l’accès caméra, ou saisissez la référence du ticket."); }
    };
    void start();
    return () => { active = false; if (timer) clearTimeout(timer); stream?.getTracks().forEach(track => track.stop()); };
  }, [onChange]);
  const matching = booking?.salonCode === salonCode;
  const todayMatch = booking?.date === today();
  const canCheck = Boolean(matching && todayMatch && booking?.status === "confirmed");
  return <div className="modal-backdrop" role="presentation" onClick={onClose}><section className="scan-modal" role="dialog" aria-modal="true" aria-labelledby="scan-title" onClick={event => event.stopPropagation()}><div className="scan-modal-head"><span className="scan-modal-icon"><ScanLine size={19}/></span><button onClick={onClose} aria-label="Fermer"><X size={19}/></button></div><span className="eyebrow">ACCUEIL · {salonCode}</span><h2 id="scan-title">Vérifier un ticket.</h2><p>Scannez le QR code ou saisissez la référence pour confirmer l’arrivée.</p><div className="camera-box"><video ref={videoRef} autoPlay muted playsInline/><div className="camera-corners"><i/><i/><i/><i/></div><span className="camera-label"><QrCode size={14}/> Placez le QR dans le cadre</span></div>{cameraMessage && <div className="camera-help">{cameraMessage}</div>}<label className="ticket-lookup">Référence ou contenu QR<input autoComplete="off" value={value} onChange={event => onChange(event.target.value)} placeholder="Ex. NL-82K4A1"/></label>{value.trim() && <div className={`scan-result ${canCheck ? "scan-valid" : "scan-invalid"}`}>{booking ? <><span className="scan-result-icon">{canCheck ? <Check size={17}/> : <X size={17}/>}</span><div><b>{booking.clientName} · {booking.serviceName}</b><small>{booking.time} · {formatDate(booking.date)} · {booking.id}</small><small>{!matching ? "Ce ticket ne concerne pas ce salon." : booking.date !== today() ? "Ce ticket n’est pas prévu aujourd’hui." : booking.status !== "confirmed" ? "Ce ticket a déjà été pointé ou annulé." : "Ticket valide pour aujourd’hui."}</small></div></> : <><span className="scan-result-icon"><X size={17}/></span><div><b>Ticket introuvable</b><small>Vérifiez la référence ou le QR.</small></div></>}</div>}<button disabled={!canCheck} className="button button-primary button-wide" onClick={onConfirm}>{booking?.status === "checked_in" ? "Déjà pointé" : "Confirmer l’arrivée"} <Check size={16}/></button><span className="scanner-note"><ShieldCheck size={13}/> {serverMode ? "Vérification sécurisée côté serveur" : "Vérification simulée sur cet appareil"}</span></section></div>;
}
