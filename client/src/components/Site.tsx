import { Link, useLocation } from "wouter";
import {
  ArrowUpRight,
  CalendarDays,
  Crown,
  Download,
  Home as HomeIcon,
  LogIn,
  LogOut,
  Search,
  Smartphone,
  Ticket,
  User,
  WifiOff,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useAuthSession } from "@/contexts/AuthContext";
import { getLastTicketUrl } from "@/lib/demoStore";
import NotificationsBell from "./NotificationsBell";
import SubscriptionFloat from "./SubscriptionFloat";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link href="/" className={`brand ${light ? "brand-light" : ""}`} aria-label="NALIA, accueil">
      <img className="brand-logo" src="/brand/nalia-wordmark.png" alt="NALIA" />
    </Link>
  );
}

export function Header({ active = "" }: { active?: string }) {
  const [, navigate] = useLocation();
  const { isAuthenticated, user, logout } = useAuthSession();
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);

  useEffect(() => {
    const capture = (event: Event) => { event.preventDefault(); setInstallPrompt(event as BeforeInstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone;
    if (standalone) setInstalled(true);
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const install = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    try { await installPrompt.userChoice; } catch { /* no-op */ }
    setInstallPrompt(null);
  };

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <nav className="main-nav" aria-label="Navigation">
          <Link className={active === "find" ? "nav-active" : ""} href="/salon">Trouver un salon</Link>
          <Link className={active === "register" ? "nav-active" : ""} href="/inscrire">Espace Pro</Link>
          <Link className={active === "gallery" ? "nav-active" : ""} href="/galerie">Galerie</Link>
          <Link className={active === "team" ? "nav-active" : ""} href="/equipe">Équipe</Link>
        </nav>
        <div className="header-actions">
          {!online && <span className="offline-pill" aria-live="polite"><WifiOff size={14} /> <span>Hors ligne</span></span>}
          {installPrompt && !installed && <button type="button" className="icon-label install-button" onClick={install}><Download size={15} /> <span>Installer</span></button>}
          {installed && <span className="icon-label installed-pill"><Smartphone size={15} /> <span>Installée</span></span>}
          <NotificationsBell audience="client" />
          {isAuthenticated && user ? (
            <>
              <Link className="header-profile-link" href="/profil" title="Mon profil">
                <User size={14} />
                <span className="header-user-label">Profil</span>
              </Link>
              <Link className="header-dashboard" href="/gestion">
                <span className="header-user-label">Mon espace</span> <ArrowUpRight size={15} />
              </Link>
              <button
                type="button"
                className="header-logout-btn"
                onClick={handleLogout}
                title={`Déconnecter ${user.name}`}
                aria-label="Se déconnecter"
              >
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <Link className="header-dashboard" href="/connexion">
              <LogIn size={14} /> <span>Connexion</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

export function ClientBottomNav() {
  const [location] = useLocation();
  const path = location.split("?")[0] || "/";
  const savedTicketUrl = getLastTicketUrl();
  const lastTicketUrl = savedTicketUrl ?? "/ticket";

  const isHome = path === "/";
  const isSearch = path === "/salon" || path.startsWith("/salon/");
  const isTicket = path === "/ticket" || path.startsWith("/ticket/");
  const isOffers = path === "/inscrire";
  const isProfile = path === "/profil" || path === "/connexion";
  const inSalonMode = isOffers || path.startsWith("/gestion");

  return (
    <nav className="client-bottom-nav client-bottom-nav-5" aria-label="Navigation principale mobile">
      <Link href="/" className={isHome ? "bottom-nav-active" : ""}>
        <HomeIcon size={18} />
        <span>Accueil</span>
      </Link>
      <Link href="/salon" className={isSearch ? "bottom-nav-active" : ""}>
        <Search size={18} />
        <span>Chercher</span>
      </Link>
      <Link
        href={lastTicketUrl}
        className={`bottom-nav-cta-slot ${!inSalonMode ? "bottom-nav-featured" : ""} ${isTicket ? "bottom-nav-active" : ""}`}
      >
        <span className="bottom-nav-icon-wrap">
          <Ticket size={19} />
          {savedTicketUrl && <i className="bottom-nav-dot" aria-hidden="true" />}
        </span>
        <span>Mon ticket</span>
      </Link>
      <Link
        href="/inscrire"
        className={`bottom-nav-cta-slot ${inSalonMode ? "bottom-nav-featured" : ""} ${isOffers ? "bottom-nav-active" : ""}`}
      >
        <span className="bottom-nav-icon-wrap">
          <Crown size={18} />
        </span>
        <span>Espace Pro</span>
      </Link>
      <Link href="/profil" className={isProfile ? "bottom-nav-active" : ""}>
        <User size={18} />
        <span>Profil</span>
      </Link>
    </nav>
  );
}

export function Footer() {
  return (
    <>
      <footer className="site-footer">
        <div className="footer-inner footer-extended">
          <div className="footer-brand-col">
            <Brand />
            <p>La beauté du rendez-vous bien organisé.</p>
          </div>
          <nav className="footer-legal-links" aria-label="Informations légales">
            <Link href="/mentions-legales">Mentions légales</Link>
            <Link href="/confidentialite">Politique de confidentialité</Link>
            <Link href="/cgu">CGU</Link>
            <Link href="/cookies">Cookies</Link>
            <a href="mailto:contact@nalia.app">Contact</a>
          </nav>
          <span className="footer-copy">© 2027 NALIA — Tous droits réservés</span>
        </div>
      </footer>
      <SubscriptionFloat />
      <ClientBottomNav />
    </>
  );
}

export function PageFrame({ children, active }: { children: ReactNode; active?: string }) {
  return <div className="page-frame"><Header active={active} />{children}<Footer /></div>;
}
export function PageHeading({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return <div className="page-heading"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1>{body && <p>{body}</p>}</div>;
}
export function CodeTag({ children }: { children: ReactNode }) {
  return <span className="code-tag">{children}</span>;
}
export function BrandMark() {
  return <div className="brand-mark brand-mark-large"><img className="brand-icon" src="/brand/nalia-app-icon.png" alt="" /></div>;
}
export function DateBadge({ date }: { date: string }) {
  return <div className="date-badge"><CalendarDays size={14} />{date}</div>;
}
