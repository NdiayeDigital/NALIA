import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type ServiceCategory = "coiffure" | "maquillage";
export type Service = { id: string; name: string; description: string; duration: number; price: number; category: ServiceCategory; photoUrl?: string };
export const normalizeServiceCategory = (value: unknown): ServiceCategory => value === "maquillage" ? "maquillage" : "coiffure";

export type SalonPlan = "free" | "monthly" | "annual";
export type SalonPlanDetails = {
  id: SalonPlan;
  name: string;
  price: number;
  period: "/mois" | "/an";
  /** null means unlimited clients */
  clientLimit: number | null;
  managerLimit: number;
  featured: boolean;
  badge?: string;
};

export const PLAN_DETAILS: Record<SalonPlan, SalonPlanDetails> = {
  free: {
    id: "free",
    name: "Gratuit",
    price: 0,
    period: "/mois",
    clientLimit: 10,
    managerLimit: 2,
    featured: false,
    badge: "Pour démarrer",
  },
  monthly: {
    id: "monthly",
    name: "Mensuel",
    price: 4900,
    period: "/mois",
    clientLimit: 100,
    managerLimit: 5,
    featured: true,
    badge: "Populaire",
  },
  annual: {
    id: "annual",
    name: "Annuel",
    price: 39900,
    period: "/an",
    clientLimit: null,
    managerLimit: 10,
    featured: true,
    badge: "Clients illimités",
  },
};

export const managerLimitForPlan = (plan: SalonPlan) => PLAN_DETAILS[plan].managerLimit;
export const clientLimitForPlan = (plan: SalonPlan) => PLAN_DETAILS[plan].clientLimit;
export const isSalonPlan = (value: unknown): value is SalonPlan => value === "free" || value === "monthly" || value === "annual";
export const formatClientLimit = (plan: SalonPlan) => {
  const limit = PLAN_DETAILS[plan].clientLimit;
  return limit === null ? "Clients illimités" : `Jusqu’à ${limit} nouveaux clients / mois`;
};

export const DEFAULT_SLOTS = ["09:00", "09:45", "10:30", "11:15", "13:00", "14:30", "16:00", "17:30"];
export const WEEKDAY_LABELS: Record<number, string> = { 1: "Lun", 2: "Mar", 3: "Mer", 4: "Jeu", 5: "Ven", 6: "Sam", 0: "Dim" };

export type PortfolioPhoto = {
  id: string;
  title: string;
  category: string;
  serviceType: ServiceCategory;
  linkedServiceId?: string;
  imageUrl: string;
  durationMinutes: number;
};

export type Salon = {
  id: string;
  name: string;
  code: string;
  city: string;
  address: string;
  phone: string;
  ownerOpenId?: string;
  status: "pending" | "approved" | "rejected" | "suspended";
  submittedAt: string;
  description: string;
  services: Service[];
  plan: SalonPlan;
  portfolioCategories: string[];
  portfolioPhotos: PortfolioPhoto[];
};

export type Booking = {
  id: string;
  ticketToken: string;
  salonCode: string;
  salonName: string;
  serviceId: string;
  serviceName: string;
  duration: number;
  price: number;
  stylist: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  clientOpenId?: string;
  status: "confirmed" | "checked_in" | "cancelled";
  remindedAt?: string;
};

export type ManagerRole = "Principale" | "Planning" | "Accueil" | "Clientèle" | "Catalogue";
export type Manager = {
  id: string;
  salonCode: string;
  name: string;
  email: string;
  phone?: string;
  role: ManagerRole;
  pinHash?: string;
  availableDays: number[]; // 0 = Sun ... 6 = Sat
  availableSlots: string[];
};

export type PlatformNotification = {
  id: string;
  title: string;
  body: string;
  audience: "all" | "salons" | "clients" | "salon";
  salonCode?: string;
  kind: "announcement" | "booking_reminder" | "system";
  createdAt: string;
  read?: boolean;
  targetUrl?: string;
};

export type AppData = {
  salons: Salon[];
  bookings: Booking[];
  managers: Manager[];
  notifications: PlatformNotification[];
  activeSalonCode?: string;
  activeManagerId?: string;
};

// Alias kept for type compatibility across components
export type DemoData = AppData;

const emptyData: AppData = {
  salons: [],
  bookings: [],
  managers: [],
  notifications: [],
};

const STORAGE_KEY = "nalia-app-v3";

export function sanitizeSafeUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) {
    return trimmed;
  }
  if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function normalizeAppData(value: unknown): AppData {
  if (!value || typeof value !== "object") return emptyData;
  const candidate = value as Partial<AppData>;
  const salons = Array.isArray(candidate.salons)
    ? candidate.salons.map(rawSalon => {
        const salon = rawSalon as Salon;
        const source = rawSalon as unknown as Record<string, unknown>;
        const rawServices = Array.isArray(source.services) ? (source.services as Service[]) : [];
        const services = rawServices.map(service => ({
          ...service,
          category: normalizeServiceCategory((service as Service & { category?: unknown }).category),
          photoUrl: sanitizeSafeUrl(service.photoUrl),
        }));
        const portfolioCategories = Array.isArray(source.portfolioCategories) ? (source.portfolioCategories as string[]) : [];
        const portfolioPhotos = (Array.isArray(source.portfolioPhotos) ? (source.portfolioPhotos as Partial<PortfolioPhoto>[]) : [])
          .map(photo => ({
            safeUrl: sanitizeSafeUrl(photo.imageUrl),
            photo,
          }))
          .filter((entry): entry is { safeUrl: string; photo: Partial<PortfolioPhoto> } => Boolean(entry.safeUrl))
          .map(({ photo, safeUrl }) => ({
            id: photo.id ?? `photo-${makeId().toLowerCase()}`,
            title: photo.title ?? "Coiffure",
            category: photo.category ?? "Tresses",
            serviceType: normalizeServiceCategory(photo.serviceType),
            linkedServiceId: typeof photo.linkedServiceId === "string" && photo.linkedServiceId ? photo.linkedServiceId : undefined,
            imageUrl: safeUrl,
            durationMinutes: typeof photo.durationMinutes === "number" && photo.durationMinutes >= 15 ? photo.durationMinutes : 60,
          }));
        return {
          ...salon,
          services,
          plan: isSalonPlan(salon.plan) ? salon.plan : "free",
          portfolioCategories,
          portfolioPhotos,
        };
      })
    : [];

  const managers = Array.isArray(candidate.managers)
    ? candidate.managers.map(raw => {
        const item = raw as Partial<Manager>;
        return {
          id: item.id ?? `m-${makeId().toLowerCase()}`,
          salonCode: item.salonCode ?? "",
          name: item.name ?? "Gérant",
          email: item.email ?? "",
          phone: item.phone ?? "",
          role: (item.role ?? "Planning") as ManagerRole,
          pinHash: typeof item.pinHash === "string" && item.pinHash.includes(":") ? item.pinHash : undefined,
          availableDays: Array.isArray(item.availableDays) ? item.availableDays : [1, 2, 3, 4, 5, 6],
          availableSlots: Array.isArray(item.availableSlots) ? item.availableSlots : DEFAULT_SLOTS.slice(0, 6),
        };
      })
    : [];

  const notifications = Array.isArray(candidate.notifications)
    ? candidate.notifications.map(raw => {
        const item = raw as PlatformNotification;
        return {
          ...item,
          targetUrl: sanitizeSafeUrl(item.targetUrl),
        };
      })
    : [];

  return {
    salons,
    bookings: Array.isArray(candidate.bookings) ? candidate.bookings : [],
    managers,
    notifications,
    activeSalonCode: typeof candidate.activeSalonCode === "string" ? candidate.activeSalonCode : salons[0]?.code,
    activeManagerId: typeof candidate.activeManagerId === "string" ? candidate.activeManagerId : managers[0]?.id,
  };
}

function loadInitial(): AppData {
  if (typeof window === "undefined") return emptyData;
  try {
    // Purge old pre-production cache keys containing test data
    localStorage.removeItem("nalia-app-v2");
    localStorage.removeItem("nalia-demo-v1");
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizeAppData(JSON.parse(raw) as unknown);
  } catch {
    // Ignore storage errors
  }
  return emptyData;
}

type Store = {
  data: AppData;
  setData: (updater: AppData | ((prev: AppData) => AppData)) => void;
  reset: () => void;
  addNotification: (item: Omit<PlatformNotification, "id" | "createdAt" | "read">) => PlatformNotification;
  markAllNotificationsRead: () => void;
};

const AppDataContext = createContext<Store | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [data, setDataState] = useState<AppData>(loadInitial);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Optional local persistence
    }
  }, [data]);

  const value = useMemo<Store>(() => ({
    data,
    setData: updater => setDataState(prev => typeof updater === "function" ? updater(prev) : updater),
    reset: () => {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      setDataState(emptyData);
    },
    addNotification: item => {
      const created: PlatformNotification = {
        ...item,
        id: `notif-${makeId().toLowerCase()}-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
        read: false,
      };
      setDataState(prev => ({
        ...prev,
        notifications: [created, ...prev.notifications].slice(0, 100),
      }));
      return created;
    },
    markAllNotificationsRead: () => {
      setDataState(prev => ({
        ...prev,
        notifications: prev.notifications.map(n => ({ ...n, read: true })),
      }));
    },
  }), [data]);

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useDemo() {
  const value = useContext(AppDataContext);
  if (!value) throw new Error("useDemo doit être utilisé dans DemoProvider");
  return value;
}

export const formatMoney = (amount: number) => new Intl.NumberFormat("fr-FR").format(amount) + " FCFA";
export const formatDate = (value: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(new Date(value + "T12:00:00"));
export const formatDuration = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m.toString().padStart(2, "0")}`;
};
export const makeId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(36).toUpperCase()).join("").slice(0, 6).padEnd(6, "X");
  }
  return Math.random().toString(36).slice(2, 8).toUpperCase();
};

export const LAST_TICKET_KEY = "nalia-last-ticket";
export function getLastTicketUrl(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LAST_TICKET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { reference?: string; token?: string };
    if (!parsed.reference) return null;
    return parsed.token
      ? `/ticket/${encodeURIComponent(parsed.reference)}?token=${encodeURIComponent(parsed.token)}`
      : `/ticket/${encodeURIComponent(parsed.reference)}`;
  } catch {
    return null;
  }
}
