import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { formatDateFr, formatDuration as formatDurationLocale, formatMoney as formatMoneyLocale } from "./locale";
import { trpcClient } from "./trpcClient";

export type ServiceCategory = "coiffure" | "maquillage";
export type Service = { id: string; name: string; description: string; duration: number; price: number; category: ServiceCategory; photoUrl?: string; active?: boolean };
export const normalizeServiceCategory = (value: unknown): ServiceCategory => value === "maquillage" ? "maquillage" : "coiffure";

export type SalonPlan = "free" | "monthly" | "annual";
export type SalonPlanDetails = {
  id: SalonPlan;
  name: string;
  price: number;
  period: "/1er mois" | "/mois" | "/an";
  /** null means unlimited clients */
  clientLimit: number | null;
  managerLimit: number;
  featured: boolean;
  badge?: string;
  paymentUrl?: string;
};

export const PLAN_DETAILS: Record<SalonPlan, SalonPlanDetails> = {
  free: {
    id: "free",
    name: "1 mois gratuit",
    price: 0,
    period: "/1er mois",
    clientLimit: 10,
    managerLimit: 2,
    featured: false,
    badge: "Essai offert",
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
    paymentUrl: "https://link.saspay.me/tvlyb8mcu8y",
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
    paymentUrl: "https://link.saspay.me/3oyokesxbg0",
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
  dbId?: number;
  name: string;
  code: string;
  city: string;
  address: string;
  phone: string;
  ownerOpenId?: string;
  status: "pending" | "approved" | "rejected" | "suspended";
  submittedAt: string;
  subscriptionExpiresAt?: string;
  description: string;
  services: Service[];
  plan: SalonPlan;
  requestedPlan?: SalonPlan;
  trialEndsAt?: string;
  trialActive?: boolean;
  trialDaysRemaining?: number;
  subscriptionExpired?: boolean;
  canAcceptBookings?: boolean;
  canAdminChangePlan?: boolean;
  portfolioCategories: string[];
  portfolioPhotos: PortfolioPhoto[];
  logoUrl?: string;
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
  staffId?: string;
  stylist: string;
  date: string;
  time: string;
  clientName: string;
  clientPhone: string;
  clientOpenId?: string;
  status: "confirmed" | "checked_in" | "completed" | "cancelled";
  reminderEnabled?: boolean;
  whatsappOptIn?: boolean;
  reminderMinutesBefore?: number;
  reminderStatus?: "scheduled" | "sent_push" | "sent_whatsapp" | "sent_both" | "pending_manual" | "failed" | "cancelled";
  remindedAt?: string;
};

export type BlockedRange = {
  id: string;
  salonCode: string;
  managerName: string; // "all" or manager.name
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  reason?: string;
};

export type PaymentRecord = {
  id: string;
  salonCode: string;
  salonName: string;
  plan: SalonPlan;
  amountXof: number;
  status: "validated" | "pending" | "failed";
  method: "Wave" | "Orange Money" | "Carte bancaire";
  paidAt: string; // ISO string
};

export type ReminderSettings = {
  autoEnabled: boolean;
  hoursBefore: number;
  minutesBefore?: number;
  channel: "push" | "whatsapp" | "both";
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
  blockedRanges: BlockedRange[];
  payments: PaymentRecord[];
  reminderSettings: ReminderSettings;
  notifications: PlatformNotification[];
  activeSalonCode?: string;
  activeManagerId?: string;
};

// Alias kept for type compatibility across components
export type DemoData = AppData;

const defaultReminderSettings: ReminderSettings = {
  autoEnabled: true,
  hoursBefore: 0.5,
  minutesBefore: 30,
  channel: "both",
};

const emptyData: AppData = {
  salons: [],
  bookings: [],
  managers: [],
  blockedRanges: [],
  payments: [],
  reminderSettings: defaultReminderSettings,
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
          active: service.active !== false,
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
          logoUrl: sanitizeSafeUrl(salon.logoUrl),
        };
      })
    : [];

  const managers = Array.isArray(candidate.managers)
    ? candidate.managers.map(raw => {
        const item = raw as Partial<Manager>;
        return {
          id: item.id ?? `m-${makeId().toLowerCase()}`,
          salonCode: item.salonCode ?? "",
          name: item.name ?? "Gérante",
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

  const blockedRanges = Array.isArray(candidate.blockedRanges) ? candidate.blockedRanges : [];
  const payments = Array.isArray(candidate.payments) ? candidate.payments : [];
  const rawHoursBefore = typeof candidate.reminderSettings?.hoursBefore === "number" ? candidate.reminderSettings.hoursBefore : 0.5;
  const rawMinutesBefore =
    typeof candidate.reminderSettings?.minutesBefore === "number"
      ? candidate.reminderSettings.minutesBefore
      : Math.max(15, Math.round(rawHoursBefore * 60));
  const reminderSettings: ReminderSettings = {
    autoEnabled: typeof candidate.reminderSettings?.autoEnabled === "boolean" ? candidate.reminderSettings.autoEnabled : true,
    hoursBefore: rawMinutesBefore / 60,
    minutesBefore: rawMinutesBefore,
    channel: candidate.reminderSettings?.channel === "push" || candidate.reminderSettings?.channel === "whatsapp" ? candidate.reminderSettings.channel : "both",
  };

  return {
    salons,
    bookings: Array.isArray(candidate.bookings) ? candidate.bookings : [],
    managers,
    blockedRanges,
    payments,
    reminderSettings,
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
  isReady: boolean;
  storageError: string | null;
  setData: (updater: AppData | ((prev: AppData) => AppData)) => void;
  reset: () => void;
  refreshPublicSalons: () => Promise<void>;
  addNotification: (item: Omit<PlatformNotification, "id" | "createdAt" | "read"> & { id?: string; createdAt?: string }) => PlatformNotification;
  markAllNotificationsRead: () => void;
};

const AppDataContext = createContext<Store | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [data, setDataState] = useState<AppData>(loadInitial);
  const [isReady, setIsReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);

  const refreshPublicSalons = useCallback(async () => {
    try {
      const remote = await trpcClient.publicSalon.list.query();
      if (!Array.isArray(remote) || remote.length === 0) return;
      setDataState(prev => {
        const localByCode = new Map(prev.salons.map(s => [s.code.toUpperCase(), s]));
        const remoteCodes = new Set(remote.map(s => s.code.toUpperCase()));
        const localManagersById = new Map(prev.managers.map(m => [m.id, m]));
        const mergedRemote: Salon[] = remote.map(r => {
          const existing = localByCode.get(r.code.toUpperCase());
          const remotePhotos: PortfolioPhoto[] = Array.isArray(r.portfolioPhotos)
            ? r.portfolioPhotos
                .map(p => ({ safeUrl: sanitizeSafeUrl(p.imageUrl), p }))
                .filter((entry): entry is { safeUrl: string; p: (typeof r.portfolioPhotos)[number] } => Boolean(entry.safeUrl))
                .map(({ safeUrl, p }) => ({
                  id: p.id,
                  title: p.title,
                  category: p.category,
                  serviceType: normalizeServiceCategory(p.serviceType),
                  linkedServiceId: p.linkedServiceId || undefined,
                  imageUrl: safeUrl,
                  durationMinutes: p.durationMinutes,
                }))
            : [];
          return {
            id: existing?.id ?? `salon-${r.id}`,
            dbId: r.id,
            name: r.name,
            code: r.code,
            city: r.city,
            address: r.address,
            phone: r.phone,
            ownerOpenId: existing?.ownerOpenId,
            status: "approved",
            submittedAt: existing?.submittedAt ?? new Date().toISOString().slice(0, 10),
            subscriptionExpiresAt: existing?.subscriptionExpiresAt,
            description: r.description || existing?.description || "",
            plan: isSalonPlan(r.plan) ? r.plan : (existing?.plan ?? "free"),
            trialEndsAt: existing?.trialEndsAt,
            trialActive: existing?.trialActive,
            trialDaysRemaining: existing?.trialDaysRemaining,
            logoUrl: sanitizeSafeUrl(r.logoUrl),
            portfolioCategories: Array.isArray(r.portfolioCategories) ? r.portfolioCategories : [],
            portfolioPhotos: remotePhotos,
            services: r.services.map(srv => ({
              id: String(srv.id),
              name: srv.name,
              description: srv.description || "Prestation réalisée sur rendez-vous.",
              duration: srv.duration,
              price: srv.price,
              category: normalizeServiceCategory(srv.category),
              photoUrl: sanitizeSafeUrl(srv.photoUrl),
              active: true,
            })),
          };
        });
        const mergedManagers: Manager[] = [
          ...remote.flatMap(r =>
            (Array.isArray(r.staff) ? r.staff : []).map(member => {
              const localMatch = localManagersById.get(member.id);
              return {
                id: member.id,
                salonCode: r.code,
                name: member.name,
                email: localMatch?.email ?? "",
                phone: localMatch?.phone ?? "",
                role: member.role,
                pinHash: localMatch?.pinHash,
                availableDays: member.availableDays,
                availableSlots: member.availableSlots,
              };
            }),
          ),
          ...prev.managers.filter(m => !remoteCodes.has(m.salonCode.toUpperCase())),
        ];
        const mergedBlockedRanges: BlockedRange[] = [
          ...remote.flatMap(r =>
            (Array.isArray(r.blockedRanges) ? r.blockedRanges : []).map(range => ({
              id: range.id,
              salonCode: r.code,
              managerName: range.managerName,
              date: range.date,
              startTime: range.startTime,
              endTime: range.endTime,
              reason: range.reason,
            })),
          ),
          ...prev.blockedRanges.filter(b => !remoteCodes.has(b.salonCode.toUpperCase())),
        ];
        const keptLocal = prev.salons.filter(s => !remoteCodes.has(s.code.toUpperCase()));
        return {
          ...prev,
          salons: [...mergedRemote, ...keptLocal],
          managers: mergedManagers,
          blockedRanges: mergedBlockedRanges,
          activeSalonCode: prev.activeSalonCode ?? mergedRemote[0]?.code,
        };
      });
    } catch {
      // Offline or DB not configured in local preview — keep local cache
    }
  }, []);

  useEffect(() => {
    setIsReady(true);
    void refreshPublicSalons();
  }, [refreshPublicSalons]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      if (storageError) setStorageError(null);
    } catch {
      setStorageError("Impossible d’enregistrer vos modifications sur ce téléphone. Libérez un peu d’espace puis réessayez.");
    }
  }, [data, storageError]);

  // Real-time synchronization across browser tabs/windows
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        setDataState(normalizeAppData(JSON.parse(event.newValue) as unknown));
      } catch {
        // ignore malformed external updates
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const value = useMemo<Store>(() => ({
    data,
    isReady,
    storageError,
    setData: updater => setDataState(prev => typeof updater === "function" ? updater(prev) : updater),
    reset: () => {
      try {
        localStorage.removeItem(STORAGE_KEY);
        setStorageError(null);
      } catch {
        setStorageError("Impossible de réinitialiser les données locales. Fermez puis rouvrez l’application.");
      }
      setDataState(emptyData);
    },
    refreshPublicSalons,
    addNotification: item => {
      const targetId = item.id || `notif-${makeId().toLowerCase()}-${Date.now().toString(36)}`;
      const created: PlatformNotification = {
        ...item,
        id: targetId,
        createdAt: item.createdAt || new Date().toISOString(),
        read: false,
      };
      setDataState(prev => {
        if (prev.notifications.some(n => n.id === targetId)) return prev;
        return {
          ...prev,
          notifications: [created, ...prev.notifications].slice(0, 100),
        };
      });
      return created;
    },
    markAllNotificationsRead: () => {
      setDataState(prev => ({
        ...prev,
        notifications: prev.notifications.map(n => ({ ...n, read: true })),
      }));
    },
  }), [data, isReady, storageError, refreshPublicSalons]);

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useDemo() {
  const value = useContext(AppDataContext);
  if (!value) throw new Error("useDemo doit être utilisé dans DemoProvider");
  return value;
}

export const formatMoney = formatMoneyLocale;
export const formatDate = (value: string) => formatDateFr(value);
export const formatDuration = formatDurationLocale;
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

export const RECENT_SALONS_KEY = "nalia-recent-salons";
export type RecentSalonEntry = {
  code: string;
  name: string;
  city: string;
  logoUrl?: string;
  visitedAt: number;
};

export function readRecentSalons(): RecentSalonEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(RECENT_SALONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RecentSalonEntry =>
          Boolean(item) && typeof item.code === "string" && typeof item.name === "string",
      )
      .slice(0, 4)
      .map(item => ({
        code: item.code.toUpperCase(),
        name: item.name,
        city: typeof item.city === "string" ? item.city : "",
        logoUrl: sanitizeSafeUrl(item.logoUrl),
        visitedAt: typeof item.visitedAt === "number" ? item.visitedAt : 0,
      }));
  } catch {
    return [];
  }
}

export function recordRecentSalon(salon: {
  code: string;
  name: string;
  city: string;
  logoUrl?: string;
}) {
  if (typeof window === "undefined" || !salon.code) return;
  try {
    const upper = salon.code.toUpperCase();
    const prev = readRecentSalons().filter(item => item.code !== upper);
    const next: RecentSalonEntry[] = [
      {
        code: upper,
        name: salon.name,
        city: salon.city,
        logoUrl: sanitizeSafeUrl(salon.logoUrl),
        visitedAt: Date.now(),
      },
      ...prev,
    ].slice(0, 4);
    localStorage.setItem(RECENT_SALONS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

