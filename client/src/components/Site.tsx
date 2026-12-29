import { Link } from "wouter";
import { ArrowUpRight, CalendarDays, Smartphone } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

export function Brand({ light = false }: { light?: boolean }) {
  return <Link href="/" className={`brand ${light ? "brand-light" : ""}`} aria-label="NALIA, accueil"><img className="brand-logo" src="/brand/nalia-wordmark.png" alt="NALIA" /></Link>;
}
export function Header({ active = "" }: { active?: string }) {
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  useEffect(() => {
    const capture = (event: Event) => { event.preventDefault(); setInstallPrompt(event); };
    window.addEventListener("beforeinstallprompt", capture);
    return () => window.removeEventListener("beforeinstallprompt", capture);
  }, []);
  const install = async () => { await installPrompt?.prompt?.(); setInstallPrompt(null); };
  return <header className="site-header"><div className="header-inner"><Brand/><nav className="main-nav"><Link className={active === "find" ? "nav-active" : ""} href="/salon">Trouver un salon</Link><Link className={active === "register" ? "nav-active" : ""} href="/inscrire">Pour les salons</Link></nav><div className="header-actions">{installPrompt && <button className="icon-label" onClick={install}><Smartphone size={16}/> Installer</button>}<Link className="header-dashboard" href="/gestion">Mon espace <ArrowUpRight size={15}/></Link></div></div></header>;
}
export function Footer() { return <footer className="site-footer"><div className="footer-inner"><Brand/><p>La beauté du rendez-vous bien organisé.</p><span>© 2026 NALIA</span></div></footer>; }
export function PageFrame({ children, active }: { children: ReactNode; active?: string }) { return <div className="page-frame"><Header active={active}/>{children}<Footer/></div>; }
export function PageHeading({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) { return <div className="page-heading"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1>{body && <p>{body}</p>}</div>; }
export function DemoNote() { return <div className="demo-note"><span className="demo-dot"/> Prototype interactif · données enregistrées sur cet appareil</div>; }
export function CodeTag({ children }: { children: ReactNode }) { return <span className="code-tag">{children}</span>; }
export function BrandMark() { return <div className="brand-mark brand-mark-large"><img className="brand-icon" src="/brand/nalia-app-icon.png" alt="" /></div>; }
export function DateBadge({ date }: { date: string }) { return <div className="date-badge"><CalendarDays size={14}/>{date}</div>; }
