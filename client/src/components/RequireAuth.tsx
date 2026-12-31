import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { useAuthSession } from "@/contexts/AuthContext";
import { Footer, Header } from "./Site";

export function RequireAuth({
  children,
  title = "Connexion requise",
  subtitle = "Connectez-vous pour accéder à cet espace.",
  requireAdmin = false,
}: {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  requireAdmin?: boolean;
}) {
  const [location] = useLocation();
  const { isAuthenticated, user } = useAuthSession();

  if (!isAuthenticated || !user) {
    const nextUrl = `/connexion?next=${encodeURIComponent(location)}`;
    return (
      <div className="page-frame">
        <Header />
        <main className="auth-gate-page">
          <section className="auth-card auth-gate-card">
            <span className="empty-mark"><Lock size={24} /></span>
            <span className="eyebrow">ESPACE MEMBRE</span>
            <h1>{title}</h1>
            <p>{subtitle}</p>
            <Link href={nextUrl} className="button button-primary button-wide">
              Me connecter / m’inscrire <ArrowRight size={16} />
            </Link>
            <div className="auth-gate-links">
              <Link href="/salon" className="text-link">Explorer les salons</Link>
              <Link href="/galerie" className="text-link">Voir la galerie</Link>
              <Link href="/" className="text-link">Accueil</Link>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    );
  }

  if (requireAdmin && user.role !== "admin") {
    return (
      <div className="page-frame">
        <Header />
        <main className="auth-gate-page">
          <section className="auth-card auth-gate-card">
            <span className="empty-mark"><ShieldCheck size={24} /></span>
            <span className="eyebrow">ACCÈS RESTREINT</span>
            <h1>Autorisation requise</h1>
            <p>
              Votre compte ne dispose pas des droits nécessaires pour accéder à cette page.
            </p>
            <Link href="/" className="button button-primary button-wide">Retour à l’accueil</Link>
          </section>
        </main>
        <Footer />
      </div>
    );
  }

  return <>{children}</>;
}
