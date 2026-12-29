import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { lazy, Suspense, useEffect } from "react";
import { toast } from "sonner";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { loginErrorMessage } from "./const";
import { ThemeProvider } from "./contexts/ThemeContext";
import { DemoProvider, useDemo } from "./lib/demoStore";
import { setPageMetadata } from "./lib/seo";

const Home = lazy(() => import("./pages/Home"));
const Register = lazy(() => import("./pages/Register"));
const SalonSearch = lazy(() => import("./pages/Salon").then(module => ({ default: module.SalonSearch })));
const SalonPublic = lazy(() => import("./pages/Salon").then(module => ({ default: module.SalonPublic })));
const TicketPage = lazy(() => import("./pages/Ticket"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const AdminPage = lazy(() => import("./pages/Admin"));

function PageLoader() { return <div className="page-loader"><img className="loader-brand-icon" src="/brand/nalia-app-icon.png" alt=""/><span>NALIA</span></div>; }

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

    if (path === "/inscrire") {
      metadata = {
        title: "Inscrire mon salon | NALIA",
        description: "Comparez les offres de NALIA puis inscrivez votre salon pour organiser les réservations, l’équipe et le catalogue de coiffures.",
        noindex: false,
      };
    } else if (path === "/salon") {
      metadata = {
        title: "Trouver un salon de coiffure | NALIA",
        description: "Recherchez un salon grâce au code partagé, consultez ses prestations et choisissez votre prochain rendez-vous coiffure.",
        noindex: false,
      };
    } else if (path.startsWith("/salon/")) {
      let code = path.slice("/salon/".length).split("/")[0];
      try { code = decodeURIComponent(code); } catch { /* le code mal formé sera classé introuvable */ }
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
    } else if (path.startsWith("/ticket/")) {
      metadata = {
        title: "Ticket de rendez-vous | NALIA",
        description: "Consultez votre ticket de rendez-vous NALIA.",
        noindex: true,
      };
    } else if (path === "/gestion" || path.startsWith("/gestion/") || path === "/admin" || path.startsWith("/admin/") || path === "/404") {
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
  return <Suspense fallback={<PageLoader/>}><Switch>
    <Route path="/" component={Home}/>
    <Route path="/inscrire" component={Register}/>
    <Route path="/salon" component={SalonSearch}/>
    <Route path="/salon/:code" component={SalonPublic}/>
    <Route path="/ticket/:id" component={TicketPage}/>
    <Route path="/gestion" component={Dashboard}/>
    <Route path="/admin" component={AdminPage}/>
    <Route path="/404" component={NotFound}/>
    <Route component={NotFound}/>
  </Switch></Suspense>;
}

export default function App() {
  useEffect(() => { const message = loginErrorMessage(); if (message) toast.error(message); }, []);
  return <ErrorBoundary><ThemeProvider defaultTheme="light"><TooltipProvider><Toaster/><DemoProvider><SeoManager/><Router/></DemoProvider></TooltipProvider></ThemeProvider></ErrorBoundary>;
}
