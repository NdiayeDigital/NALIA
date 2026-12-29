import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type ServiceCategory = "coiffure" | "maquillage";
export type Service = { id: string; name: string; description: string; duration: number; price: number; category: ServiceCategory };
export const normalizeServiceCategory = (value: unknown): ServiceCategory => value === "maquillage" ? "maquillage" : "coiffure";
export type SalonPlan = "free" | "monthly" | "annual";
export type SalonPlanDetails = {
  id: SalonPlan;
  name: string;
  price: number;
  period: "/mois" | "/an";
  clientLimit: number;
  managerLimit: number;
  featured: boolean;
  badge?: string;
};
export const PLAN_DETAILS: Record<SalonPlan, SalonPlanDetails> = {
  free: { id: "free", name: "Gratuit", price: 0, period: "/mois", clientLimit: 10, managerLimit: 2, featured: false, badge: "Pour démarrer" },
  monthly: { id: "monthly", name: "Mensuel", price: 10000, period: "/mois", clientLimit: 100, managerLimit: 5, featured: true, badge: "Mise en avant" },
  annual: { id: "annual", name: "Annuel", price: 90900, period: "/an", clientLimit: 100, managerLimit: 5, featured: true, badge: "Un an de visibilité" },
};
export const managerLimitForPlan = (plan: SalonPlan) => PLAN_DETAILS[plan].managerLimit;
export const clientLimitForPlan = (plan: SalonPlan) => PLAN_DETAILS[plan].clientLimit;
export const isSalonPlan = (value: unknown): value is SalonPlan => value === "free" || value === "monthly" || value === "annual";

export type PortfolioPhoto = { id: string; title: string; category: string; imageUrl: string };
export type Salon = {
  id: string; name: string; code: string; city: string; address: string; phone: string;
  status: "pending" | "approved" | "rejected"; submittedAt: string; description: string;
  services: Service[]; plan: SalonPlan; portfolioCategories: string[]; portfolioPhotos: PortfolioPhoto[];
};
export type Booking = {
  id: string; ticketToken: string; salonCode: string; salonName: string; serviceId: string;
  serviceName: string; duration: number; price: number; stylist: string; date: string; time: string;
  clientName: string; clientPhone: string; status: "confirmed" | "checked_in" | "cancelled";
};
export type Manager = { id: string; name: string; email: string; role: "Planning" | "Accueil" | "Clientèle" | "Catalogue" };
export type DemoData = { salons: Salon[]; bookings: Booking[]; managers: Manager[] };

const today = new Date();
const day = (offset: number) => { const d = new Date(today); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
const initialData: DemoData = {
  salons: [{
    id: "salon-nia", name: "Maison Nia", code: "NIA247", city: "Dakar", address: "12, rue Félix-Faure, Dakar",
    phone: "+221 77 000 24 70", status: "approved", submittedAt: day(0), plan: "monthly",
    description: "Un espace de beauté où coiffure, soins et maquillage sont pensés pour vous.",
    services: [
      { id: "s-coupe", name: "Coupe & mise en forme", description: "Diagnostic, coupe et coiffage personnalisé.", duration: 45, price: 12000, category: "coiffure" },
      { id: "s-tresses", name: "Nattes collées", description: "Un style précis, réalisé avec soin.", duration: 90, price: 18000, category: "coiffure" },
      { id: "s-soin", name: "Soin profond", description: "Rituel nourrissant et massage du cuir chevelu.", duration: 60, price: 15000, category: "coiffure" },
      { id: "s-makeup-naturel", name: "Maquillage naturel", description: "Teint léger et mise en beauté personnalisée.", duration: 45, price: 10000, category: "maquillage" },
      { id: "s-makeup-evenement", name: "Maquillage de cérémonie", description: "Une mise en beauté pour votre événement.", duration: 75, price: 20000, category: "maquillage" },
    ],
    portfolioCategories: ["Tresses", "Nattes collées", "Coiffure événement", "Maquillage cérémonie"],
    portfolioPhotos: [
      { id: "demo-style-1", title: "Le geste de l’artisan", category: "Tresses", imageUrl: "/gallery/demo/salon-braiding.webp" },
      { id: "demo-style-2", title: "Longues tresses", category: "Nattes collées", imageUrl: "/gallery/demo/long-braids.webp" },
      { id: "demo-style-3", title: "Tresses travaillées", category: "Coiffure événement", imageUrl: "/gallery/demo/braid-style.webp" },
    ],
  }],
  bookings: [
    { id: "SP-82K4", ticketToken: "nia-demo-82k4", salonCode: "NIA247", salonName: "Maison Nia", serviceId: "s-coupe", serviceName: "Coupe & mise en forme", duration: 45, price: 12000, stylist: "Awa Diop", date: day(0), time: "10:30", clientName: "Fatou Ndiaye", clientPhone: "+221 77 123 45 67", status: "confirmed" },
    { id: "SP-19M2", ticketToken: "nia-demo-19m2", salonCode: "NIA247", salonName: "Maison Nia", serviceId: "s-tresses", serviceName: "Nattes collées", duration: 90, price: 18000, stylist: "Mariam Fall", date: day(0), time: "13:00", clientName: "Aminata Cissé", clientPhone: "+221 76 234 56 78", status: "confirmed" },
    { id: "SP-64Q1", ticketToken: "nia-demo-64q1", salonCode: "NIA247", salonName: "Maison Nia", serviceId: "s-soin", serviceName: "Soin profond", duration: 60, price: 15000, stylist: "Awa Diop", date: day(1), time: "11:00", clientName: "Marième Sarr", clientPhone: "+221 78 345 67 89", status: "confirmed" },
    { id: "SP-73K9", ticketToken: "nia-demo-73k9", salonCode: "NIA247", salonName: "Maison Nia", serviceId: "s-makeup-evenement", serviceName: "Maquillage de cérémonie", duration: 75, price: 20000, stylist: "Ndeye Fall", date: day(0), time: "16:00", clientName: "Sokhna Ba", clientPhone: "+221 77 456 78 90", status: "confirmed" },
  ],
  managers: [
    { id: "m-1", name: "Awa Diop", email: "awa@maisomnia.sn", role: "Planning" },
    { id: "m-2", name: "Mariam Fall", email: "mariam@maisomnia.sn", role: "Accueil" },
  ],
};

const STORAGE_KEY = "salonpro-demo-v1";
export function normalizeDemoData(value: unknown): DemoData {
  if (!value || typeof value !== "object") return initialData;
  const candidate = value as Partial<DemoData>;
  const storedSalons = Array.isArray(candidate.salons) ? candidate.salons : initialData.salons;
  const salons = storedSalons.map(rawSalon => {
    const salon = rawSalon as Salon;
    const source = rawSalon as unknown as Record<string, unknown>;
    const seeded = initialData.salons.find(item => item.id === salon.id);
    const rawServices = Array.isArray(source.services) ? source.services as Service[] : seeded?.services ?? [];
    let services = rawServices.map(service => ({ ...service, category: normalizeServiceCategory((service as Service & { category?: unknown }).category) }));
    if (salon.id === "salon-nia" && !services.some(service => service.category === "maquillage")) {
      services = [...services, ...(seeded?.services.filter(service => service.category === "maquillage") ?? [])];
    }
    const portfolioCategories = Array.isArray(source.portfolioCategories)
      ? source.portfolioCategories as string[]
      : Array.isArray(source.portfolioCategories) ? source.portfolioCategories as string[] : seeded?.portfolioCategories ?? [];
    const portfolioPhotos = Array.isArray(source.portfolioPhotos)
      ? source.portfolioPhotos as PortfolioPhoto[]
      : Array.isArray(source.portfolioPhotos) ? source.portfolioPhotos as PortfolioPhoto[] : seeded?.portfolioPhotos ?? [];
    return {
      ...salon,
      services,
      plan: isSalonPlan(salon.plan) ? salon.plan : seeded?.plan ?? "free",
      portfolioCategories,
      portfolioPhotos,
    };
  });
  let bookings = Array.isArray(candidate.bookings) ? candidate.bookings : initialData.bookings;
  const makeupBooking = initialData.bookings.find(booking => booking.id === "SP-73K9");
  if (makeupBooking && salons.some(salon => salon.id === "salon-nia") && !bookings.some(booking => booking.id === makeupBooking.id)) {
    bookings = [...bookings, makeupBooking];
  }
  return {
    salons,
    bookings,
    managers: Array.isArray(candidate.managers) ? candidate.managers : initialData.managers,
  };
}
function loadInitial(): DemoData {
  if (typeof window === "undefined") return initialData;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeDemoData(JSON.parse(raw) as unknown);
  } catch { /* la démo locale peut être réinitialisée si le stockage navigateur est indisponible */ }
  return initialData;
}

type Store = { data: DemoData; setData: (updater: DemoData | ((prev: DemoData) => DemoData)) => void; reset: () => void };
const DemoContext = createContext<Store | null>(null);
export function DemoProvider({ children }: { children: ReactNode }) {
  const [data, setDataState] = useState<DemoData>(loadInitial);
  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* le stockage reste local et facultatif dans le prototype */ } }, [data]);
  const value = useMemo<Store>(() => ({
    data,
    setData: updater => setDataState(prev => typeof updater === "function" ? updater(prev) : updater),
    reset: () => { try { localStorage.removeItem(STORAGE_KEY); } catch {} setDataState(initialData); },
  }), [data]);
  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}
export function useDemo() {
  const value = useContext(DemoContext);
  if (!value) throw new Error("useDemo doit être utilisé dans DemoProvider");
  return value;
}
export const formatMoney = (amount: number) => new Intl.NumberFormat("fr-FR").format(amount) + " FCFA";
export const formatDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date(value + "T12:00:00"));
export const makeId = () => Math.random().toString(36).slice(2, 8).toUpperCase();
