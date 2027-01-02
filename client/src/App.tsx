import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { lazy, Suspense, useEffect, useState } from "react";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import RealtimeNotifications from "./components/RealtimeNotifications";
import { AuthProvider } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { DemoProvider, useDemo } from "./lib/demoStore";
import { setPageMetadata } from "./lib/seo";

const Home = lazy(() => import("./pages/Home"));
const LoginPage = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const SalonSearch = lazy(() => import("./pages/Salon").then(module => ({ default: module.SalonSearch })));
const SalonPublic = lazy(() => import("./pages/Salon").then(module => ({ default: module.SalonPublic })));
const TicketPage = lazy(() => import("./pages/Ticket"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const AdminPage = lazy(() => import("./pages/Admin"));
const LegalPage = lazy(() => import("./pages/Legal"));
const ProfilePage = lazy(() => import("./pages/Profile"));
const GalleryPublic = lazy(() => import("./pages/GalleryPublic"));
const TeamPublic = lazy(() => import("./pages/TeamPublic"));
const Onboarding = lazy(() => import("./pages/Onboarding"));

function PageLoader() {
  return <div className="page-loader"><img className="loader-brand-icon" src="/brand/nalia-app-icon.png" alt="" /><span>NALIA</span></div>;
}

function SeoManager() {
  const [location] = useLocation();
  const { data } = useDemo();

  useEffect(() => {
    const path = (location.split("?")[0].replace(/\/+$/, "") || "/");
    let metadata = {
      title: "NALIA — Réservation et gestion de salons",
      description: "Trouvez un salon, explorez ses coiffures et réservez un rendez-vous. Les salons présentent leurs offres et gèrent leurs réservations avec NALIA.",
      noindex: false,
    };

    if (path === "/connexion") {
      metadata = {
        title: "Connexion | NALIA",
        description: "Connectez-vous ou créez votre compte NALIA pour gérer vos rendez-vous et votre salon.",
        noindex: true,
      };
    } else if (path === "/inscrire") {
      metadata = {
        title: "Inscrire mon salon | NALIA",
        description: "Profitez de 1 mois gratuit puis activez votre forfait NALIA (4 900 FCFA/mois ou 39 900 FCFA/an clients illimités).",
        noindex: false,
      };
    } else if (path === "/salon") {
      metadata = {
        title: "Trouver un salon de coiffure | NALIA",
        description: "Recherchez un salon par nom, coiffeur, ville ou scannez son QR code pour réserver votre rendez-vous coiffure.",
        noindex: false,
      };
    } else if (path === "/galerie") {
      metadata = {
        title: "Galerie coiffure & maquillage | NALIA",
        description: "Parcourez librement les inspirations et réalisations coiffure et maquillage avec durées estimées sur NALIA.",
        noindex: false,
      };
    } else if (path === "/equipe") {
      metadata = {
        title: "Équipe & rôles salon | NALIA",
        description: "Découvrez les équipes des salons et les 5 rôles de gestion sur NALIA.",
        noindex: false,
      };
    } else if (path.startsWith("/salon/")) {
      let code = path.slice("/salon/".length).split("/")[0];
      try { code = decodeURIComponent(code); } catch { /* malformed */ }
      const salon = data.salons.find(item => item.code.toUpperCase() === code.trim().toUpperCase() && item.status === "approved");
      metadata = salon
        ? {
            title: `${salon.name} — Coiffures et rendez-vous | NALIA`,
            description: `${salon.description} Réservez auprès de ${salon.name} à ${salon.city}.`.slice(0, 157),
            noindex: false,
          }
        : {
            title: "Salon introuvable | NALIA",
            description: "Ce code ne correspond pas à un salon validé. Recherchez un autre salon avec NALIA.",
            noindex: true,
          };
    } else if (path === "/mentions-legales" || path === "/confidentialite" || path === "/cgu" || path === "/cookies") {
      metadata = {
        title: "Informations légales | NALIA 2027",
        description: "Mentions légales, politique de confidentialité, CGU et cookies de la plateforme NALIA.",
        noindex: false,
      };
    } else if (path === "/ticket" || path.startsWith("/ticket/")) {
      metadata = {
        title: "Mon ticket de rendez-vous | NALIA",
        description: "Consultez votre ticket de rendez-vous NALIA.",
        noindex: true,
      };
    } else if (path === "/profil") {
      metadata = {
        title: "Mon profil | NALIA",
        description: "Gérez vos informations client, vos réservations et vos tickets QR NALIA.",
        noindex: true,
      };
    } else if (path.startsWith("/gestion") || path === "/404") {
      metadata = {
        title: "Espace privé | NALIA",
        description: "Espace de gestion NALIA.",
        noindex: true,
      };
    } else if (path !== "/") {
      metadata = {
        title: "Page introuvable | NALIA",
        description: "Cette page n’existe pas. Revenez à l’accueil de NALIA pour trouver un salon.",
        noindex: true,
      };
    }

    setPageMetadata(metadata);
  }, [location, data.salons]);

  return null;
}

function Router() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/bienvenue">{() => <Onboarding initialStep="role" />}</Route>
        <Route path="/connexion" component={LoginPage} />
        <Route path="/inscrire" component={Register} />
        <Route path="/salon" component={SalonSearch} />
        <Route path="/salon/:code" component={SalonPublic} />
        <Route path="/galerie" component={GalleryPublic} />
        <Route path="/equipe" component={TeamPublic} />
        <Route path="/ticket" component={TicketPage} />
        <Route path="/ticket/:id" component={TicketPage} />
        <Route path="/gestion" component={Dashboard} />
        <Route path="/profil" component={ProfilePage} />
        <Route path="/mentions-legales" component={LegalPage} />
        <Route path="/confidentialite" component={LegalPage} />
        <Route path="/cgu" component={LegalPage} />
        <Route path="/cookies" component={LegalPage} />
        <Route path="/404" component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function isAdminHashActive() {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash.toLowerCase();
  return hash === "#admin" || hash.startsWith("#admin/") || hash.startsWith("#admin?");
}

function HashAdminGate() {
  const [adminActive, setAdminActive] = useState(isAdminHashActive);

  useEffect(() => {
    const onHashChange = () => setAdminActive(isAdminHashActive());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  if (adminActive) {
    return (
      <Suspense fallback={<PageLoader />}>
        <AdminPage />
      </Suspense>
    );
  }

  return (
    <>
      <SeoManager />
      <Router />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster />
          <AuthProvider>
            <DemoProvider>
              <RealtimeNotifications />
              <HashAdminGate />
            </DemoProvider>
          </AuthProvider>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
