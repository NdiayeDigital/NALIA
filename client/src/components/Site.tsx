import { Link, useLocation } from "wouter";
import {
  ArrowUpRight,
  CalendarDays,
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
import BackgroundRefreshButton from "./BackgroundRefreshButton";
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
  const [isIos, setIsIos] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);

  useEffect(() => {
    const capture = (event: Event) => { event.preventDefault(); setInstallPrompt(event as BeforeInstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); setShowIosGuide(false); };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (standalone) setInstalled(true);
    const ua = (navigator.userAgent || "").toLowerCase();
    const isIosDevice = /iphone|ipad|ipod/.test(ua);
    const isSafari = /safari/.test(ua) && !/crios|fxios|edgios|opios/.test(ua);
    setIsIos(isIosDevice && isSafari);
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
    <>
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
          {!installed && installPrompt && (
            <button type="button" className="icon-label install-button" onClick={install} aria-label="Installer l’application NALIA">
              <Download size={15} /> <span>Installer</span>
            </button>
          )}
          {!installed && !installPrompt && isIos && (
            <button type="button" className="icon-label install-button" onClick={() => setShowIosGuide(true)} aria-label="Installer NALIA sur iPhone">
              <Download size={15} /> <span>Installer</span>
            </button>
          )}
          {installed && <span className="icon-label installed-pill"><Smartphone size={15} /> <span>Installée</span></span>}
          <BackgroundRefreshButton />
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
    {showIosGuide && (
      <div className="modal-backdrop" role="presentation" onClick={() => setShowIosGuide(false)}>
        <section
          className="scan-modal ios-install-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          onClick={e => e.stopPropagation()}
        >
          <span className="eyebrow">Application mobile · iPhone</span>
          <h3 id="ios-install-title">Installer NALIA sur votre écran d’accueil</h3>
          <ol className="ios-install-steps">
            <li>Touchez le bouton <b>Partager</b> en bas de Safari.</li>
            <li>Faites défiler puis choisissez <b>Sur l’écran d’accueil</b>.</li>
            <li>Appuyez sur <b>Ajouter</b> : NALIA s’ouvrira comme une vraie application.</li>
          </ol>
          <button
            type="button"
            className="button button-primary button-wide"
            onClick={() => setShowIosGuide(false)}
          >
            Compris
          </button>
        </section>
      </div>
    )}
    </>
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
  const isProfile = path === "/profil";

  return (
    <nav className="client-bottom-nav client-bottom-nav-4" aria-label="Navigation principale mobile">
      <Link href="/" className={isHome ? "bottom-nav-active" : ""}>
        <HomeIcon size={20} aria-hidden="true" />
        <span>Scanner</span>
      </Link>
      <Link href="/salon" className={isSearch ? "bottom-nav-active" : ""}>
        <Search size={20} aria-hidden="true" />
        <span>Salons</span>
      </Link>
      <Link href={lastTicketUrl} className={isTicket ? "bottom-nav-active" : ""}>
        <Ticket size={20} aria-hidden="true" />
        <span>Ticket</span>
      </Link>
      <Link href="/profil" className={isProfile ? "bottom-nav-active" : ""}>
        <User size={20} aria-hidden="true" />
        <span>Profil</span>
      </Link>
    </nav>
  );
}

export function Footer({ hideMobileNav = false }: { hideMobileNav?: boolean }) {
  return (
    <>
      <footer className="site-footer">
        <div className="footer-inner footer-extended">
          <div className="footer-brand-col">
            <Brand />
            <p>La beauté du créneau bien organisé.</p>
          </div>
          <nav className="footer-legal-links" aria-label="Informations légales">
            <Link href="/mentions-legales">Mentions légales</Link>
            <Link href="/confidentialite">Confidentialité</Link>
            <Link href="/cgu">CGU</Link>
            <Link href="/cookies">Cookies</Link>
            <a href="mailto:contact@nalia.app">Contact</a>
          </nav>
          <span className="footer-copy">© 2027 NALIA — Tous droits réservés</span>
        </div>
      </footer>
      <SubscriptionFloat />
      {!hideMobileNav && <ClientBottomNav />}
    </>
  );
}

export function PageFrame({ children, active, hideMobileNav }: { children: ReactNode; active?: string; hideMobileNav?: boolean }) {
  return <div className="page-frame"><Header active={active} />{children}<Footer hideMobileNav={hideMobileNav} /></div>;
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
