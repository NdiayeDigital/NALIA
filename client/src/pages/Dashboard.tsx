import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowRight,
  BadgeCheck,
  Ban,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Home as HomeIcon,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  User,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { RequireAuth } from "@/components/RequireAuth";
import { OfflineBanner, ScreenStatePanel } from "@/components/ScreenState";
import NotificationsBell from "@/components/NotificationsBell";
import BackgroundRefreshButton, { NALIA_REFRESH_EVENT } from "@/components/BackgroundRefreshButton";
import PinResetBanner from "@/components/PinResetBanner";
import { computeSubscriptionState, formatSubscriptionDateFr } from "@shared/subscription";
import QrScannerModal from "@/components/QrScannerModal";
import SalonQrShareModal from "@/components/SalonQrShareModal";
import SalonQrSwipeCard from "@/components/SalonQrSwipeCard";
import SubscriptionFloat from "@/components/SubscriptionFloat";
import { useAuthSession } from "@/contexts/AuthContext";
import { clearOnboardingChoice } from "@/lib/onboarding";
import { hashPin, validateStrictSixDigitPin, verifyPin } from "@/lib/pinSecurity";
import { formatDateFr, getDakarTodayIso, hhmmToMinutes } from "@/lib/locale";
import { findFirstFreeManager, isSlotBlocked } from "@/lib/availability";
import {
  DEFAULT_SLOTS,
  formatClientLimit,
  formatDate,
  formatDuration,
  formatMoney,
  makeId,
  managerLimitForPlan,
  PLAN_DETAILS,
  sanitizeSafeUrl,
  useDemo,
  WEEKDAY_LABELS,
  type BlockedRange,
  type Booking,
  type DemoData,
  type Manager,
  type ManagerRole,
  type Salon,
  type SalonPlan,
  type Service,
  type ServiceCategory,
} from "@/lib/demoStore";
import { trpcClient } from "@/lib/trpcClient";

type Tab = "overview" | "planning" | "services" | "profile" | "clients" | "team" | "checkin";

type TabMeta = { id: Tab; label: string; shortLabel: string; icon: typeof HomeIcon };

const ALL_TABS: Record<Tab, TabMeta> = {
  overview: { id: "overview", label: "Dashboard", shortLabel: "Dashboard", icon: HomeIcon },
  planning: { id: "planning", label: "Planning", shortLabel: "Planning", icon: CalendarDays },
  services: { id: "services", label: "Offres", shortLabel: "Offres", icon: Scissors },
  profile: { id: "profile", label: "Profil", shortLabel: "Profil", icon: User },
  clients: { id: "clients", label: "Clients", shortLabel: "Clients", icon: Users },
  team: { id: "team", label: "Équipe", shortLabel: "Équipe", icon: ShieldCheck },
  checkin: { id: "checkin", label: "Accueil & scan", shortLabel: "Scan", icon: ScanLine },
};

// Navigation principale salon : exactement 4 onglets (Dashboard · Planning · Offres · Profil).
const ROLE_PRIMARY_TABS: Record<ManagerRole, Tab[]> = {
  Principale: ["overview", "planning", "services", "profile"],
  Planning: ["planning"],
  Accueil: ["checkin"],
  "Clientèle": ["clients"],
  Catalogue: ["services"],
};

const ROLE_TABS: Record<ManagerRole, Tab[]> = {
  Principale: ["overview", "planning", "services", "profile", "clients", "team"],
  Planning: ["planning"],
  Accueil: ["checkin"],
  "Clientèle": ["clients"],
  Catalogue: ["services"],
};

const ROLE_DESCRIPTIONS: Record<ManagerRole, string> = {
  Principale: "Chiffres clés du jour, rendez-vous à traiter et carte QR.",
  Planning: "Vos créneaux personnels, vos plages bloquées et vos RDV du jour.",
  Accueil: "Arrivées du jour, scan des tickets et pointage des clientes.",
  "Clientèle": "Carnet clients, visites, dernière prestation et total dépensé.",
  Catalogue: "Offres coiffure, maquillage et portfolio photo avec durées.",
};

const today = () => getDakarTodayIso();
const MAX_GALLERY_PHOTOS = 18;
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export default function Dashboard() {
  return (
    <RequireAuth
      title="Connectez-vous pour gérer votre salon"
      subtitle="Connectez-vous pour accéder à votre espace salon."
    >
      <DashboardInner />
    </RequireAuth>
  );
}

function DashboardInner() {
  const { data, isReady, storageError, setData, addNotification } = useDemo();
  const { user, logout } = useAuthSession();
  const [, navigate] = useLocation();

  const handleSalonLogout = async () => {
    await logout();
    navigate("/connexion?next=%2Fgestion");
  };

  const ownedSalons = useMemo(() => {
    const strict = data.salons.filter(item => item.ownerOpenId && item.ownerOpenId === user?.openId);
    if (user?.role === "admin" && strict.length > 0) return strict;
    return data.salons.filter(item => !item.ownerOpenId || item.ownerOpenId === user?.openId);
  }, [data.salons, user?.openId, user?.role]);

  const salon = useMemo(() => {
    const active = data.activeSalonCode
      ? ownedSalons.find(item => item.code === data.activeSalonCode)
      : undefined;
    return active ?? ownedSalons.find(s => s.status === "approved") ?? ownedSalons[0];
  }, [data.activeSalonCode, ownedSalons]);

  const salonManagers = useMemo(
    () => (salon ? data.managers.filter(m => m.salonCode === salon.code) : []),
    [data.managers, salon],
  );

  const activeManager = useMemo(() => {
    const found = salonManagers.find(m => m.id === data.activeManagerId);
    return found ?? salonManagers[0] ?? null;
  }, [data.activeManagerId, salonManagers]);

  const currentRole: ManagerRole = activeManager?.role ?? "Principale";
  const isPrincipal = currentRole === "Principale";
  const allowedTabIds = ROLE_TABS[currentRole];
  const visibleTabs = ROLE_PRIMARY_TABS[currentRole].map(id => ALL_TABS[id]);

  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window !== "undefined") {
      const requested = new URLSearchParams(window.location.search).get("tab");
      if (requested === "appointments" || requested === "schedule") {
        if (allowedTabIds.includes("planning")) return "planning";
      }
      if (requested === "gallery") {
        if (allowedTabIds.includes("services")) return "services";
      }
      if (requested && allowedTabIds.includes(requested as Tab)) return requested as Tab;
    }
    return allowedTabIds[0] ?? "overview";
  });
  const [offersSubTab, setOffersSubTab] = useState<"coiffure" | "maquillage" | "portfolio">(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "gallery") {
      return "portfolio";
    }
    return "coiffure";
  });
  const [planningDate, setPlanningDate] = useState<string>(() => today());
  const [planningManagerFilter, setPlanningManagerFilter] = useState<string>("all");
  const [addBookingOpen, setAddBookingOpen] = useState(false);
  const [blockRangeOpen, setBlockRangeOpen] = useState(false);
  const [manualBookingError, setManualBookingError] = useState("");
  const [manualClientName, setManualClientName] = useState("");
  const [manualClientPhone, setManualClientPhone] = useState("");
  const [manualServiceId, setManualServiceId] = useState("");
  const [manualStylist, setManualStylist] = useState("any");
  const [manualTime, setManualTime] = useState(DEFAULT_SLOTS[0]);

  const [blockManager, setBlockManager] = useState("all");
  const [blockStart, setBlockStart] = useState("12:00");
  const [blockEnd, setBlockEnd] = useState("14:00");
  const [blockReason, setBlockReason] = useState("");
  const [blockError, setBlockError] = useState("");

  const [scanOpen, setScanOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [profileSwitcherOpen, setProfileSwitcherOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("upgrade") === "1";
  });
  const [scanResult, setScanResult] = useState<{ booking?: Booking; raw: string } | null>(null);
  const [clientSearch, setClientSearch] = useState("");
  const [managerName, setManagerName] = useState("");
  const [managerEmail, setManagerEmail] = useState("");
  const [managerRole, setManagerRole] = useState<Exclude<ManagerRole, "Principale">>("Planning");
  const [managerPin, setManagerPin] = useState("");
  const [expandedManagerId, setExpandedManagerId] = useState<string | null>(null);
  const [resetPinTarget, setResetPinTarget] = useState<Manager | null>(null);
  const [resetPinValue, setResetPinValue] = useState("");

  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [newServiceName, setNewServiceName] = useState("");
  const [newServiceDesc, setNewServiceDesc] = useState("");
  const [newServicePrice, setNewServicePrice] = useState("15000");
  const [newServiceDuration, setNewServiceDuration] = useState("60");
  const [newServiceCategory, setNewServiceCategory] = useState<ServiceCategory>("coiffure");
  const [newServicePhoto, setNewServicePhoto] = useState<string>("");
  const [servicePhotoBusy, setServicePhotoBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState("");
  const [serverReminderMap, setServerReminderMap] = useState<
    Record<string, { status: string; minutesBefore: number }>
  >({});

  // Ensure active tab is strictly allowed whenever active role changes
  useEffect(() => {
    if (!allowedTabIds.includes(tab)) {
      setTab(allowedTabIds[0] ?? "overview");
    }
  }, [allowedTabIds, tab]);

  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const onRefresh = () => setRefreshTick(t => t + 1);
    window.addEventListener(NALIA_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(NALIA_REFRESH_EVENT, onRefresh);
  }, []);

  useEffect(() => {
    if (!user?.openId) return;
    let active = true;
    trpcClient.salonDashboard.summary
      .query()
      .then(summary => {
        if (!active || !summary?.salon) return;
        const dbId = Number(summary.salon.id);
        setData(prev => {
          const upperCode = summary.salon.code.toUpperCase();
          const existing = prev.salons.find(
            s => s.code.toUpperCase() === upperCode,
          );
          const mergedPhotos = (Array.isArray(summary.salon.portfolioPhotos) ? summary.salon.portfolioPhotos : [])
            .map(p => ({ safeUrl: sanitizeSafeUrl(p.imageUrl), p }))
            .filter((entry): entry is { safeUrl: string; p: (typeof summary.salon.portfolioPhotos)[number] } => Boolean(entry.safeUrl))
            .map(({ safeUrl, p }) => ({
              id: p.id,
              title: p.title,
              category: p.category,
              serviceType: p.serviceType === "maquillage" ? ("maquillage" as const) : ("coiffure" as const),
              linkedServiceId: p.linkedServiceId || undefined,
              imageUrl: safeUrl,
              durationMinutes: p.durationMinutes,
            }));
          const mergedSalon = {
            id: existing?.id ?? `salon-${summary.salon.id}`,
            dbId: Number.isFinite(dbId) ? dbId : existing?.dbId,
            name: summary.salon.name,
            code: summary.salon.code,
            city: summary.salon.city,
            address: summary.salon.address,
            phone: summary.salon.phone,
            ownerOpenId: user.openId,
            status: summary.salon.status,
            submittedAt: summary.salon.submittedAt,
            subscriptionExpiresAt: summary.salon.subscriptionExpiresAt ?? existing?.subscriptionExpiresAt,
            description: summary.salon.description || existing?.description || "",
            plan: summary.salon.plan,
            requestedPlan: summary.salon.requestedPlan ?? summary.salon.plan,
            trialEndsAt: summary.salon.trialEndsAt ?? existing?.trialEndsAt,
            trialActive: summary.salon.trialActive ?? existing?.trialActive,
            trialDaysRemaining: summary.salon.trialDaysRemaining ?? existing?.trialDaysRemaining,
            subscriptionExpired: summary.salon.subscriptionExpired,
            canAcceptBookings: summary.salon.canAcceptBookings,
            canAdminChangePlan: summary.salon.canAdminChangePlan,
            portfolioCategories: Array.isArray(summary.salon.portfolioCategories)
              ? summary.salon.portfolioCategories
              : [],
            portfolioPhotos: mergedPhotos,
            logoUrl: sanitizeSafeUrl(summary.salon.logoUrl),
            services: summary.salon.services.map(srv => ({
              id: srv.id,
              name: srv.name,
              description: srv.description || "Prestation réalisée sur rendez-vous.",
              duration: srv.duration,
              price: srv.price,
              category: srv.category,
              photoUrl: sanitizeSafeUrl(srv.photoUrl),
              active: srv.active !== false,
            })),
          };
          const otherSalons = prev.salons.filter(
            s => s.code.toUpperCase() !== upperCode,
          );
          const remoteBookingIds = new Set(summary.bookings.map(b => b.id.toUpperCase()));
          const mergedBookings: Booking[] = [
            ...summary.bookings.map(b => {
              const localBooking = prev.bookings.find(lb => lb.id.toUpperCase() === b.id.toUpperCase());
              return {
                ...localBooking,
                id: b.id,
                ticketToken: localBooking?.ticketToken ?? b.ticketToken,
                salonCode: b.salonCode,
                salonName: b.salonName,
                serviceId: b.serviceId,
                serviceName: b.serviceName,
                duration: b.duration,
                price: b.price,
                staffId: b.staffId,
                stylist: b.stylist || localBooking?.stylist || "Équipe principale",
                date: b.date,
                time: b.time,
                clientName: b.clientName,
                clientPhone: b.clientPhone,
                status: localBooking?.status === "completed" && b.status === "checked_in" ? ("completed" as const) : b.status,
              };
            }),
            ...prev.bookings.filter(b => !remoteBookingIds.has(b.id.toUpperCase())),
          ];
          const mergedManagers: Manager[] = [
            ...(Array.isArray(summary.managers) ? summary.managers : []).map(m => ({
              id: m.id,
              salonCode: m.salonCode,
              name: m.name,
              email: m.email ?? "",
              phone: m.phone ?? "",
              role: m.role as ManagerRole,
              pinHash: m.pinHash,
              availableDays: Array.isArray(m.availableDays) ? m.availableDays : [1, 2, 3, 4, 5, 6],
              availableSlots: Array.isArray(m.availableSlots) ? m.availableSlots : DEFAULT_SLOTS.slice(0, 6),
            })),
            ...prev.managers.filter(m => m.salonCode.toUpperCase() !== upperCode),
          ];
          const mergedBlockedRanges: BlockedRange[] = [
            ...(Array.isArray(summary.blockedRanges) ? summary.blockedRanges : []).map(r => ({
              id: r.id,
              salonCode: r.salonCode,
              managerName: r.managerName,
              date: r.date,
              startTime: r.startTime,
              endTime: r.endTime,
              reason: r.reason,
            })),
            ...prev.blockedRanges.filter(r => r.salonCode.toUpperCase() !== upperCode),
          ];
          return {
            ...prev,
            salons: [mergedSalon, ...otherSalons],
            bookings: mergedBookings,
            managers: mergedManagers,
            blockedRanges: mergedBlockedRanges,
            activeSalonCode: prev.activeSalonCode ?? summary.salon.code,
          };
        });
      })
      .catch(() => {
        // DB not configured or no salon owned yet: stay on local store
      });
    return () => {
      active = false;
    };
  }, [user?.openId, setData, refreshTick]);

  useEffect(() => {
    if (!salon?.code) return;
    let active = true;
    trpcClient.notifications.listReminders
      .query({ salonCode: salon.code })
      .then(items => {
        if (!active || !Array.isArray(items)) return;
        const map: Record<string, { status: string; minutesBefore: number }> = {};
        for (const r of items) {
          map[r.reference.toUpperCase()] = { status: r.status, minutesBefore: r.minutesBefore };
        }
        setServerReminderMap(map);
      })
      .catch(() => {
        // Offline or unauthenticated session: keep local booking status
      });
    return () => {
      active = false;
    };
  }, [salon?.code, tab, refreshTick]);

  const getReminderChipMeta = (b: Booking): { label: string; cls: string } | null => {
    const serverEntry = serverReminderMap[b.id.toUpperCase()];
    const status = serverEntry?.status || b.reminderStatus;
    const mins = serverEntry?.minutesBefore ?? b.reminderMinutesBefore ?? 30;
    const delayShort = mins < 60 ? `${mins} min` : `${Math.round(mins / 60)} h`;
    if (status === "sent_both") return { label: "Push & WhatsApp envoyé", cls: "is-sent" };
    if (status === "sent_whatsapp") return { label: "WhatsApp envoyé", cls: "is-sent" };
    if (status === "sent_push") return { label: "Alerte push envoyée", cls: "is-sent" };
    if (status === "pending_manual") return { label: "Bouton WhatsApp prêt", cls: "is-scheduled" };
    if (status === "failed") return { label: "Échec envoi auto", cls: "is-failed" };
    if (status === "scheduled" || (b.reminderEnabled && b.status === "confirmed")) {
      return { label: `Rappel auto ${delayShort}`, cls: "is-scheduled" };
    }
    return null;
  };

  const showToast = (text: string) => {
    setToastMsg(text);
    window.setTimeout(() => setToastMsg(""), 2500);
  };

  const bookings = useMemo(
    () => (salon ? data.bookings.filter(b => b.salonCode === salon.code) : []),
    [data.bookings, salon],
  );
  // Planning role sees ONLY their own assigned appointments
  const scopedBookings = useMemo(() => {
    if (currentRole === "Planning" && activeManager) {
      return bookings.filter(b => b.stylist === activeManager.name);
    }
    return bookings;
  }, [activeManager, bookings, currentRole]);

  const todayStr = today();
  const todayBookings = useMemo(
    () => scopedBookings.filter(b => b.date === todayStr && b.status !== "cancelled"),
    [scopedBookings, todayStr],
  );

  const planningBookings = useMemo(() => {
    return scopedBookings
      .filter(b => {
        if (b.date !== planningDate) return false;
        if (currentRole === "Principale" && planningManagerFilter !== "all" && b.stylist !== planningManagerFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.time.localeCompare(b.time));
  }, [currentRole, planningDate, planningManagerFilter, scopedBookings]);

  const planningBlockedRanges = useMemo(() => {
    if (!salon) return [];
    return (data.blockedRanges ?? []).filter(r => {
      if (r.salonCode !== salon.code || r.date !== planningDate) return false;
      if (currentRole === "Planning" && activeManager) {
        return r.managerName === "all" || r.managerName === activeManager.name;
      }
      if (planningManagerFilter !== "all") {
        return r.managerName === "all" || r.managerName === planningManagerFilter;
      }
      return true;
    });
  }, [activeManager, currentRole, data.blockedRanges, planningDate, planningManagerFilter, salon]);

  const clientRecords = useMemo(() => {
    const map = new Map<
      string,
      {
        phone: string;
        name: string;
        visits: number;
        completedVisits: number;
        totalSpent: number;
        lastService: string;
        lastStylist: string;
        lastDate: string;
      }
    >();
    const sorted = [...bookings].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    for (const b of sorted) {
      const existing = map.get(b.clientPhone);
      const isCountedVisit = b.status !== "cancelled";
      const isPaidVisit = b.status === "checked_in" || b.status === "completed";
      if (!existing) {
        map.set(b.clientPhone, {
          phone: b.clientPhone,
          name: b.clientName,
          visits: isCountedVisit ? 1 : 0,
          completedVisits: b.status === "completed" ? 1 : 0,
          totalSpent: isPaidVisit ? b.price : 0,
          lastService: b.serviceName,
          lastStylist: b.stylist,
          lastDate: b.date,
        });
      } else {
        if (isCountedVisit) existing.visits += 1;
        if (b.status === "completed") existing.completedVisits += 1;
        if (isPaidVisit) existing.totalSpent += b.price;
      }
    }
    return Array.from(map.values());
  }, [bookings]);

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLocaleLowerCase("fr");
    if (!q) return clientRecords;
    return clientRecords.filter(
      c => c.name.toLocaleLowerCase("fr").includes(q) || c.phone.toLocaleLowerCase("fr").includes(q),
    );
  }, [clientRecords, clientSearch]);

  const sortedTodayBookings = useMemo(
    () => [...todayBookings].sort((a, b) => a.time.localeCompare(b.time)),
    [todayBookings],
  );
  const nextClient = useMemo(
    () => sortedTodayBookings.find(b => b.status === "confirmed") ?? null,
    [sortedTodayBookings],
  );
  const checkedInToday = useMemo(
    () => sortedTodayBookings.filter(b => b.status === "checked_in" || b.status === "completed").length,
    [sortedTodayBookings],
  );
  const completedToday = useMemo(
    () => sortedTodayBookings.filter(b => b.status === "completed").length,
    [sortedTodayBookings],
  );
  const waitingToday = sortedTodayBookings.length - checkedInToday;
  const todayRevenue = useMemo(
    () => sortedTodayBookings.reduce((sum, b) => sum + b.price, 0),
    [sortedTodayBookings],
  );

  if (!isReady) {
    return (
      <div className="dashboard-empty nalia-mobile-main">
        <ScreenStatePanel
          kind="loading"
          title="Chargement de votre journée"
          message="Nous préparons vos tickets et vos créneaux."
        />
      </div>
    );
  }

  if (storageError) {
    return (
      <div className="dashboard-empty nalia-mobile-main">
        <ScreenStatePanel
          kind="error"
          title="Impossible d’ouvrir votre espace"
          message={storageError}
          actionLabel="Recharger la page"
          onAction={() => window.location.reload()}
        />
      </div>
    );
  }

  if (!salon) {
    return (
      <div className="dashboard-empty nalia-mobile-main">
        <OfflineBanner />
        <ScreenStatePanel
          kind="empty"
          title="Aucun salon associé à ce compte"
          message="Inscrivez votre salon pour publier vos prestations, ouvrir vos créneaux et suivre vos tickets."
          actionLabel="Inscrire mon salon"
          onAction={() => navigate("/inscrire")}
          secondaryAction={
            <button type="button" className="button button-secondary nalia-touch-btn" onClick={handleSalonLogout}>
              <LogOut size={16} aria-hidden="true" /> Se déconnecter
            </button>
          }
        />
      </div>
    );
  }

  const effectivePlan = salon.status === "approved" ? salon.plan : "free";
  const requestedPlan = salon.requestedPlan ?? salon.plan;
  const managerLimit = managerLimitForPlan(effectivePlan);
  const managerSlotsUsed = salonManagers.length;
  const activeName = activeManager?.name || "Responsable salon";
  const activeFirstName = activeName.split(" ")[0] || activeName;
  const activeInitial = (activeName.trim()[0] || "N").toUpperCase();
  const canScan = isPrincipal || currentRole === "Accueil";

  const handleScanDetected = (raw: string) => {
    if (!canScan) return;
    const cleaned = raw.trim();
    const ticketMatch = cleaned.match(/\/ticket\/([^?/#]+)/i);
    const tokenMatch = cleaned.match(/[?&]token=([^&]+)/i);
    const ref = ticketMatch?.[1] ?? cleaned;
    const token = tokenMatch?.[1] ? decodeURIComponent(tokenMatch[1]) : cleaned;
    const match = bookings.find(
      b => b.id.toLowerCase() === ref.toLowerCase() || (b.ticketToken && b.ticketToken === token),
    );
    setScanOpen(false);
    setScanResult({ booking: match, raw: ref });
  };

  const confirmCheckIn = (bookingId: string) => {
    if (!canScan && currentRole !== "Planning") return;
    if (bookingId.toUpperCase().startsWith("NL-")) {
      void trpcClient.salonDashboard.checkIn
        .mutate({ reference: bookingId })
        .catch(() => {
          // Offline or non-DB booking fallback
        });
    }
    setData(prev => ({
      ...prev,
      bookings: prev.bookings.map(b => (b.id === bookingId ? { ...b, status: "checked_in" } : b)),
    }));
    const booking = bookings.find(b => b.id === bookingId);
    if (booking) {
      addNotification({
        title: "Arrivée confirmée",
        body: `${booking.clientName} (${booking.id}) a été pointé·e chez ${salon.name}.`,
        audience: "salon",
        salonCode: salon.code,
        kind: "system",
      });
    }
    setScanResult(null);
    showToast("Client·e pointé·e présent·e !");
  };

  const markBookingCompleted = (bookingId: string) => {
    if (!isPrincipal && currentRole !== "Planning" && currentRole !== "Accueil") return;
    if (salon.dbId && bookingId.toUpperCase().startsWith("NL-")) {
      void trpcClient.salonDashboard.updateBookingStatus
        .mutate({ reference: bookingId, status: "checked_in" })
        .catch(() => showToast("Synchronisation serveur impossible — réessayez."));
    }
    setData(prev => ({
      ...prev,
      bookings: prev.bookings.map(b => (b.id === bookingId ? { ...b, status: "completed" } : b)),
    }));
    showToast("RDV marqué terminé — carnet client mis à jour !");
  };

  const cancelBookingBySalon = (bookingId: string) => {
    if (!isPrincipal && currentRole !== "Planning") return;
    if (salon.dbId && bookingId.toUpperCase().startsWith("NL-")) {
      void trpcClient.salonDashboard.updateBookingStatus
        .mutate({ reference: bookingId, status: "cancelled" })
        .catch(() => showToast("Synchronisation serveur impossible — réessayez."));
    }
    setData(prev => ({
      ...prev,
      bookings: prev.bookings.map(b => (b.id === bookingId ? { ...b, status: "cancelled" } : b)),
    }));
    showToast("RDV annulé — le créneau est libéré.");
  };

  const addManualBooking = async (event: React.FormEvent) => {
    event.preventDefault();
    setManualBookingError("");
    const activeServices = salon.services.filter(s => s.active !== false);
    const service = activeServices.find(s => s.id === manualServiceId) ?? activeServices[0];
    if (!service) {
      setManualBookingError("Ajoutez d’abord une prestation active dans l’onglet Offres.");
      return;
    }
    if (!manualClientName.trim() || !manualClientPhone.trim()) {
      setManualBookingError("Renseignez le nom et le téléphone de la cliente.");
      return;
    }
    const bookingsForDate = bookings.filter(b => b.date === planningDate && b.status !== "cancelled");
    const chosenStylist = currentRole === "Planning" && activeManager ? activeManager.name : manualStylist;
    const blocked = isSlotBlocked({
      slot: manualTime,
      duration: service.duration,
      date: planningDate,
      selectedStylist: chosenStylist,
      salonCode: salon.code,
      salonManagers,
      bookingsForDate,
      blockedRanges: data.blockedRanges ?? [],
    });
    if (blocked) {
      setManualBookingError("Ce créneau est déjà occupé ou bloqué. Choisissez-en un autre.");
      return;
    }
    const assignedStylist =
      chosenStylist === "any"
        ? findFirstFreeManager({
            slot: manualTime,
            duration: service.duration,
            date: planningDate,
            salonCode: salon.code,
            salonManagers,
            bookingsForDate,
            blockedRanges: data.blockedRanges ?? [],
          })
        : chosenStylist;

    const assignedManagerObj =
      chosenStylist === "any"
        ? salonManagers.find(m => m.name === assignedStylist)
        : salonManagers.find(m => m.id === chosenStylist || m.name === chosenStylist);
    const assignedStaffId = assignedManagerObj?.id ?? "any";

    const defaultMinutesBefore = data.reminderSettings.minutesBefore ?? Math.max(15, Math.round((data.reminderSettings.hoursBefore || 0.5) * 60));
    let reference = `NL-${makeId()}`;
    let ticketToken = `${makeId()}-${makeId()}`.toLowerCase();
    let finalStylistName = assignedManagerObj?.name ?? assignedStylist;
    let finalStaffId = assignedManagerObj?.id;
    let finalDuration = service.duration;
    let persistedOnServer = false;

    if (salon.dbId && salon.status === "approved" && /^\d+$/.test(service.id)) {
      try {
        const created = await trpcClient.booking.create.mutate({
          salonCode: salon.code,
          serviceId: Number(service.id),
          date: planningDate,
          time: manualTime,
          clientName: manualClientName.trim(),
          clientPhone: manualClientPhone.trim(),
          staffId: chosenStylist === "any" ? "any" : assignedStaffId,
          whatsappOptIn: true,
          reminderMinutesBefore: defaultMinutesBefore,
        });
        reference = created.reference;
        ticketToken = created.ticketToken;
        finalStylistName = created.stylist;
        finalStaffId = created.staffId;
        finalDuration = created.durationMinutes;
        persistedOnServer = true;
      } catch (err) {
        const trpcCode = (err as { data?: { code?: string } })?.data?.code;
        if (trpcCode === "CONFLICT" || trpcCode === "BAD_REQUEST" || trpcCode === "NOT_FOUND") {
          setManualBookingError(
            err instanceof Error ? err.message : "Ce créneau vient d’être pris.",
          );
          return;
        }
        // Offline / preview fallback
      }
    }

    const newBooking: Booking = {
      id: reference,
      ticketToken,
      salonCode: salon.code,
      salonName: salon.name,
      serviceId: service.id,
      serviceName: service.name,
      duration: finalDuration,
      price: service.price,
      staffId: finalStaffId,
      stylist: finalStylistName,
      date: planningDate,
      time: manualTime,
      clientName: manualClientName.trim(),
      clientPhone: manualClientPhone.trim(),
      status: "confirmed",
      reminderEnabled: true,
      whatsappOptIn: true,
      reminderMinutesBefore: defaultMinutesBefore,
      reminderStatus: "scheduled",
    };
    setData(prev => ({ ...prev, bookings: [newBooking, ...prev.bookings] }));
    if (!persistedOnServer && newBooking.clientPhone.replace(/\D/g, "").length >= 8) {
      void trpcClient.notifications.scheduleReminder
        .mutate({
          reference: newBooking.id,
          salonCode: salon.code,
          salonName: salon.name,
          serviceName: service.name,
          clientName: newBooking.clientName,
          clientPhone: newBooking.clientPhone,
          startsAt: `${planningDate}T${manualTime}:00.000Z`,
          minutesBefore: defaultMinutesBefore,
          channel: data.reminderSettings.channel,
          whatsappOptIn: true,
        })
        .catch(() => undefined);
    }
    setAddBookingOpen(false);
    setManualClientName("");
    setManualClientPhone("");
    showToast(`RDV ajouté pour ${newBooking.clientName} à ${newBooking.time}.`);
  };

  const addBlockedRange = async (event: React.FormEvent) => {
    event.preventDefault();
    setBlockError("");
    if (hhmmToMinutes(blockEnd) <= hhmmToMinutes(blockStart)) {
      setBlockError("L’heure de fin doit être après l’heure de début.");
      return;
    }
    const targetManagerName = currentRole === "Planning" && activeManager ? activeManager.name : blockManager;
    const reason = blockReason.trim() || "Plage indisponible";
    let rangeId = `blk-${makeId().toLowerCase()}`;
    if (salon.dbId) {
      try {
        const saved = await trpcClient.salonDashboard.addBlockedRange.mutate({
          salonId: salon.dbId,
          id: rangeId,
          managerName: targetManagerName,
          date: planningDate,
          startTime: blockStart,
          endTime: blockEnd,
          reason,
        });
        rangeId = saved.id;
      } catch {
        setBlockError("Impossible d’enregistrer cette plage sur le serveur.");
        return;
      }
    }
    const range: BlockedRange = {
      id: rangeId,
      salonCode: salon.code,
      managerName: targetManagerName,
      date: planningDate,
      startTime: blockStart,
      endTime: blockEnd,
      reason,
    };
    setData(prev => ({ ...prev, blockedRanges: [...(prev.blockedRanges ?? []), range] }));
    setBlockRangeOpen(false);
    setBlockReason("");
    showToast("Plage horaire bloquée.");
  };

  const removeBlockedRange = async (id: string) => {
    if (salon.dbId) {
      try {
        await trpcClient.salonDashboard.deleteBlockedRange.mutate({
          salonId: salon.dbId,
          id,
        });
      } catch {
        showToast("Impossible de débloquer cette plage sur le serveur.");
        return;
      }
    }
    setData(prev => ({
      ...prev,
      blockedRanges: (prev.blockedRanges ?? []).filter(r => r.id !== id),
    }));
    showToast("Plage débloquée.");
  };

  const addManager = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isPrincipal || !managerName.trim() || managerSlotsUsed >= managerLimit) return;
    const pinCheck = validateStrictSixDigitPin(managerPin);
    if (!pinCheck.ok) {
      showToast(pinCheck.error || "Définissez un PIN sécurisé de 6 chiffres.");
      return;
    }
    const pinHash = await hashPin(pinCheck.clean);
    const defaultDays = [1, 2, 3, 4, 5, 6];
    const defaultSlots = DEFAULT_SLOTS.slice(0, 6);
    let staffId = `m-${makeId().toLowerCase()}`;
    if (salon.dbId) {
      try {
        const saved = await trpcClient.salonDashboard.upsertStaff.mutate({
          salonId: salon.dbId,
          id: staffId,
          name: managerName.trim(),
          email: managerEmail.trim(),
          role: managerRole,
          pinHash,
          availableDays: defaultDays,
          availableSlots: defaultSlots,
        });
        staffId = saved.id;
      } catch {
        showToast("Impossible d’enregistrer cette gérante sur le serveur.");
        return;
      }
    }
    const newManager: Manager = {
      id: staffId,
      salonCode: salon.code,
      name: managerName.trim(),
      email: managerEmail.trim(),
      role: managerRole,
      pinHash,
      availableDays: defaultDays,
      availableSlots: defaultSlots,
    };
    setData(prev => ({ ...prev, managers: [...prev.managers, newManager] }));
    setManagerName("");
    setManagerEmail("");
    setManagerPin("");
    showToast(`${newManager.name} (${managerRole}) ajouté·e avec PIN sécurisé`);
  };

  const saveResetPin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isPrincipal || !resetPinTarget) return;
    const pinCheck = validateStrictSixDigitPin(resetPinValue);
    if (!pinCheck.ok) {
      showToast(pinCheck.error || "Le code PIN doit contenir 6 chiffres sécurisés.");
      return;
    }
    const pinHash = await hashPin(pinCheck.clean);
    if (salon.dbId && !resetPinTarget.id.startsWith("member-")) {
      try {
        await trpcClient.salonDashboard.updateStaff.mutate({
          salonId: salon.dbId,
          id: resetPinTarget.id,
          pinHash,
        });
      } catch {
        showToast("Impossible de mettre à jour le PIN sur le serveur.");
        return;
      }
    }
    setData(prev => ({
      ...prev,
      managers: prev.managers.map(m => (m.id === resetPinTarget.id ? { ...m, pinHash } : m)),
    }));
    showToast(`PIN mis à jour pour ${resetPinTarget.name}`);
    setResetPinTarget(null);
    setResetPinValue("");
  };

  const removeManager = async (id: string) => {
    if (!isPrincipal) return;
    if (salon.dbId && !id.startsWith("member-")) {
      try {
        await trpcClient.salonDashboard.deleteStaff.mutate({
          salonId: salon.dbId,
          id,
        });
      } catch {
        showToast("Impossible de retirer cette gérante sur le serveur.");
        return;
      }
    }
    setData(prev => ({
      ...prev,
      managers: prev.managers.filter(m => m.id !== id),
      activeManagerId: prev.activeManagerId === id ? prev.managers.find(m => m.salonCode === salon.code && m.id !== id)?.id : prev.activeManagerId,
    }));
  };

  const toggleManagerDay = (managerId: string, dayNum: number) => {
    if (!isPrincipal && activeManager?.id !== managerId) return;
    const target = data.managers.find(m => m.id === managerId);
    if (!target) return;
    const exists = target.availableDays.includes(dayNum);
    const nextDays = exists ? target.availableDays.filter(d => d !== dayNum) : [...target.availableDays, dayNum];
    setData(prev => ({
      ...prev,
      managers: prev.managers.map(m => (m.id === managerId ? { ...m, availableDays: nextDays } : m)),
    }));
    if (salon.dbId && !managerId.startsWith("member-")) {
      void trpcClient.salonDashboard.updateStaff
        .mutate({ salonId: salon.dbId, id: managerId, availableDays: nextDays })
        .catch(() => showToast("Impossible d’enregistrer les jours sur le serveur."));
    }
  };

  const toggleManagerSlot = (managerId: string, slot: string) => {
    if (!isPrincipal && activeManager?.id !== managerId) return;
    const target = data.managers.find(m => m.id === managerId);
    if (!target) return;
    const exists = target.availableSlots.includes(slot);
    const nextSlots = exists
      ? target.availableSlots.filter(s => s !== slot)
      : [...target.availableSlots, slot].sort();
    setData(prev => ({
      ...prev,
      managers: prev.managers.map(m => (m.id === managerId ? { ...m, availableSlots: nextSlots } : m)),
    }));
    if (salon.dbId && !managerId.startsWith("member-")) {
      void trpcClient.salonDashboard.updateStaff
        .mutate({ salonId: salon.dbId, id: managerId, availableSlots: nextSlots })
        .catch(() => showToast("Impossible d’enregistrer les créneaux sur le serveur."));
    }
  };

  const handleServicePhotoPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      showToast("Format requis : JPG, PNG ou WebP.");
      return;
    }
    setServicePhotoBusy(true);
    try {
      const compressed = await compressImage(file);
      setNewServicePhoto(compressed);
    } catch {
      showToast("Impossible de lire cette image.");
    } finally {
      setServicePhotoBusy(false);
    }
  };

  const handleSalonLogoPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      showToast("Format requis pour le logo : JPG, PNG ou WebP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast("Logo trop lourd (maximum 5 Mo).");
      return;
    }
    setLogoBusy(true);
    try {
      const logoDataUrl = await compressLogo(file);
      if (salon.dbId) {
        await trpcClient.salonDashboard.updateLogo.mutate({
          salonId: salon.dbId,
          logoUrl: logoDataUrl,
        });
      }
      setData(prev => ({
        ...prev,
        salons: prev.salons.map(item =>
          item.id === salon.id ? { ...item, logoUrl: logoDataUrl } : item,
        ),
      }));
      showToast("Logo du salon enregistré ! Il s’affiche sur votre page code et QR.");
    } catch {
      showToast("Impossible d’enregistrer ce logo.");
    } finally {
      setLogoBusy(false);
    }
  };

  const removeSalonLogo = async () => {
    if (salon.dbId) {
      try {
        await trpcClient.salonDashboard.updateLogo.mutate({
          salonId: salon.dbId,
          logoUrl: null,
        });
      } catch {
        showToast("Impossible de retirer le logo sur le serveur.");
        return;
      }
    }
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id ? { ...item, logoUrl: undefined } : item,
      ),
    }));
    showToast("Logo retiré — les initiales du salon s’affichent à nouveau.");
  };

  const resetServiceForm = (categoryOverride?: ServiceCategory) => {
    setEditingServiceId(null);
    setNewServiceName("");
    setNewServiceDesc("");
    setNewServicePrice("15000");
    setNewServiceDuration("60");
    if (categoryOverride) setNewServiceCategory(categoryOverride);
    setNewServicePhoto("");
  };

  const startEditService = (service: Service) => {
    setEditingServiceId(service.id);
    setNewServiceName(service.name);
    setNewServiceDesc(service.description);
    setNewServicePrice(String(service.price));
    setNewServiceDuration(String(service.duration));
    setNewServiceCategory(service.category);
    setNewServicePhoto(service.photoUrl ?? "");
    setOffersSubTab(service.category);
  };

  const toggleServiceActive = (serviceId: string) => {
    if (!isPrincipal && currentRole !== "Catalogue") return;
    const target = salon.services.find(s => s.id === serviceId);
    if (!target) return;
    const nextActive = target.active === false ? true : false;
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id
          ? {
              ...item,
              services: item.services.map(s =>
                s.id === serviceId ? { ...s, active: nextActive } : s,
              ),
            }
          : item,
      ),
    }));
    if (/^\d+$/.test(serviceId)) {
      void trpcClient.salonDashboard.updateService
        .mutate({
          id: Number(serviceId),
          name: target.name,
          description: target.description || "Prestation réalisée sur rendez-vous.",
          category: target.category,
          priceXof: target.price,
          durationMinutes: target.duration,
          active: nextActive,
        })
        .catch(() => showToast("Synchronisation serveur impossible — réessayez."));
    }
    showToast("Disponibilité de la prestation mise à jour.");
  };

  const updateManagerRole = (managerId: string, nextRole: Exclude<ManagerRole, "Principale">) => {
    if (!isPrincipal) return;
    setData(prev => ({
      ...prev,
      managers: prev.managers.map(m => (m.id === managerId && m.role !== "Principale" ? { ...m, role: nextRole } : m)),
    }));
    if (salon.dbId && !managerId.startsWith("member-")) {
      void trpcClient.salonDashboard.updateStaff
        .mutate({ salonId: salon.dbId, id: managerId, role: nextRole })
        .catch(() => showToast("Impossible d’enregistrer ce rôle sur le serveur."));
    }
    showToast("Rôle de la gérante mis à jour.");
  };

  const saveService = async (event: React.FormEvent) => {
    event.preventDefault();
    if ((!isPrincipal && currentRole !== "Catalogue") || !newServiceName.trim()) return;
    const duration = Math.max(15, Number(newServiceDuration) || 45);
    const price = Math.max(0, Number(newServicePrice) || 0);
    const targetCategory: ServiceCategory =
      offersSubTab === "maquillage" ? "maquillage" : offersSubTab === "coiffure" ? "coiffure" : newServiceCategory;

    if (editingServiceId) {
      const existingSrv = salon.services.find(s => s.id === editingServiceId);
      if (/^\d+$/.test(editingServiceId)) {
        try {
          await trpcClient.salonDashboard.updateService.mutate({
            id: Number(editingServiceId),
            name: newServiceName.trim(),
            description: newServiceDesc.trim() || "Prestation réalisée sur rendez-vous.",
            category: targetCategory,
            priceXof: price,
            durationMinutes: duration,
            active: existingSrv ? existingSrv.active !== false : true,
            photoUrl: newServicePhoto || null,
          });
        } catch {
          showToast("Impossible de modifier cette prestation sur le serveur.");
          return;
        }
      }
      setData(prev => ({
        ...prev,
        salons: prev.salons.map(item =>
          item.id === salon.id
            ? {
                ...item,
                services: item.services.map(s =>
                  s.id === editingServiceId
                    ? {
                        ...s,
                        name: newServiceName.trim(),
                        description: newServiceDesc.trim() || "Prestation réalisée sur rendez-vous.",
                        price,
                        duration,
                        category: targetCategory,
                        photoUrl: newServicePhoto || undefined,
                      }
                    : s,
                ),
              }
            : item,
        ),
      }));
      resetServiceForm(targetCategory);
      showToast("Prestation modifiée !");
      return;
    }

    let serviceId = `srv-${makeId().toLowerCase()}`;
    if (salon.dbId) {
      try {
        const created = await trpcClient.salonDashboard.createService.mutate({
          salonId: salon.dbId,
          name: newServiceName.trim(),
          description: newServiceDesc.trim() || "Prestation réalisée sur rendez-vous.",
          category: targetCategory,
          priceXof: price,
          durationMinutes: duration,
          photoUrl: newServicePhoto || null,
        });
        serviceId = String(created.id);
      } catch {
        showToast("Impossible d’ajouter cette prestation sur le serveur.");
        return;
      }
    }
    const srv: Service = {
      id: serviceId,
      name: newServiceName.trim(),
      description: newServiceDesc.trim() || "Prestation réalisée sur rendez-vous.",
      price,
      duration,
      category: targetCategory,
      photoUrl: newServicePhoto || undefined,
      active: true,
    };

    const categoryLabel = targetCategory === "maquillage" ? "Maquillage" : "Coiffure";
    const nextCategories = salon.portfolioCategories.includes(categoryLabel)
      ? salon.portfolioCategories
      : [...salon.portfolioCategories, categoryLabel];
    let savedPhotoId = `photo-${makeId().toLowerCase()}`;

    if (salon.dbId && newServicePhoto) {
      if (!salon.portfolioCategories.includes(categoryLabel)) {
        await trpcClient.salonDashboard.setPortfolioCategories
          .mutate({ salonId: salon.dbId, categories: nextCategories })
          .catch(() => undefined);
      }
      try {
        const savedPhoto = await trpcClient.salonDashboard.addPortfolioPhoto.mutate({
          salonId: salon.dbId,
          id: savedPhotoId,
          title: srv.name,
          category: categoryLabel,
          serviceType: targetCategory,
          linkedServiceId: /^\d+$/.test(serviceId) ? Number(serviceId) : null,
          imageUrl: newServicePhoto,
          durationMinutes: duration,
        });
        savedPhotoId = savedPhoto.id;
      } catch {
        // Keep service even if portfolio insert fails
      }
    }

    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item => {
        if (item.id !== salon.id) return item;
        const mergedCategories = item.portfolioCategories.includes(categoryLabel)
          ? item.portfolioCategories
          : [...item.portfolioCategories, categoryLabel];
        const nextPhotos = newServicePhoto
          ? [
              ...item.portfolioPhotos,
              {
                id: savedPhotoId,
                title: srv.name,
                category: categoryLabel,
                serviceType: targetCategory,
                linkedServiceId: serviceId,
                imageUrl: newServicePhoto,
                durationMinutes: duration,
              },
            ]
          : item.portfolioPhotos;
        return {
          ...item,
          services: [...item.services, srv],
          portfolioCategories: mergedCategories,
          portfolioPhotos: nextPhotos,
        };
      }),
    }));

    resetServiceForm(targetCategory);
    showToast(newServicePhoto ? "Prestation et photo ajoutées au portfolio !" : "Prestation ajoutée !");
  };

  const removeService = async (serviceId: string) => {
    if (!isPrincipal && currentRole !== "Catalogue") return;
    let archived = false;
    if (/^\d+$/.test(serviceId)) {
      try {
        const res = await trpcClient.salonDashboard.deleteService.mutate({
          id: Number(serviceId),
        });
        archived = Boolean(res.archived);
      } catch {
        showToast("Impossible de supprimer cette prestation sur le serveur.");
        return;
      }
    }
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id
          ? {
              ...item,
              services: archived
                ? item.services.map(s => (s.id === serviceId ? { ...s, active: false } : s))
                : item.services.filter(s => s.id !== serviceId),
              portfolioPhotos: archived
                ? item.portfolioPhotos
                : item.portfolioPhotos.map(p =>
                    p.linkedServiceId === serviceId ? { ...p, linkedServiceId: undefined } : p,
                  ),
            }
          : item,
      ),
    }));
    showToast(
      archived
        ? "Prestation archivée (liée à des réservations existantes)."
        : "Prestation supprimée.",
    );
  };

  const salonBookingUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/salon/${salon.code}`
      : `https://nalia.app/salon/${salon.code}`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Réservez votre prochain rendez-vous chez ${salon.name} (code ${salon.code}) sans créer de compte : ${salonBookingUrl}`,
  )}`;

  const getBookingWhatsAppReminderUrl = (b: { clientPhone: string; clientName: string; serviceName: string; date: string; time: string; id: string }) => {
    const raw = (b.clientPhone || "").replace(/\D/g, "");
    if (raw.length < 8) return "";
    const normalized = raw.length === 9 ? `221${raw}` : raw;
    const msg = encodeURIComponent(
      `Bonjour ${b.clientName}, petit rappel de ${salon.name} pour votre rendez-vous « ${b.serviceName} » le ${formatDateFr(b.date)} à ${b.time} (réf. ${b.id}). Adresse : ${salon.address || salon.city}. À très bientôt !`,
    );
    return `https://wa.me/${normalized}?text=${msg}`;
  };

  const showDashStickyCta = false;
  const bottomNavTabs = visibleTabs.slice(0, 4);
  const hasOverflowTabs = visibleTabs.length > 4;

  const subscriptionState = computeSubscriptionState({
    plan: effectivePlan,
    createdAt: salon.submittedAt,
    subscriptionExpiresAt: salon.subscriptionExpiresAt,
  });
  const isSubscriptionExpired =
    user?.role !== "admin" &&
    (salon.subscriptionExpired === true || subscriptionState.subscriptionExpired);

  const handleRequestRenewal = async (plan: "monthly" | "annual") => {
    try {
      await trpcClient.salonDashboard.requestPlanActivation.mutate({ plan });
    } catch {
      // Fall back to local notification if offline
    }
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id ? { ...item, requestedPlan: plan } : item,
      ),
    }));
    addNotification({
      title: `Demande de renouvellement ${PLAN_DETAILS[plan].name}`,
      body: `${salon.name} (${salon.code}) signale avoir réglé le renouvellement (${formatMoney(PLAN_DETAILS[plan].price)}${PLAN_DETAILS[plan].period}).`,
      audience: "salon",
      salonCode: salon.code,
      kind: "system",
      targetUrl: "/gestion",
    });
    showToast("Demande envoyée ! L’administrateur réactivera votre espace après vérification.");
  };

  return (
    <div className={isSubscriptionExpired ? "salon-expired-wrapper" : undefined}>
    <div
      className={`dashboard-shell dashboard-with-bottom-nav ${showDashStickyCta ? "nalia-has-dash-cta" : ""} ${isSubscriptionExpired ? "salon-expired-blur" : ""}`}
      aria-hidden={isSubscriptionExpired || undefined}
    >
      <aside className={`dashboard-sidebar ${mobileNavOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <Link href="/" className="brand" aria-label="NALIA, accueil">
            <img className="brand-logo" src="/brand/nalia-wordmark.png" alt="NALIA" />
          </Link>
          <button className="mobile-close" onClick={() => setMobileNavOpen(false)} aria-label="Fermer le menu">
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-salon">
          <span className="salon-avatar">{salon.name.slice(0, 1)}</span>
          <span>
            <b>{salon.name}</b>
            <small>
              <i style={{ background: salon.status === "approved" ? "#7f9b70" : "#c18b55" }} />
              {salon.status === "approved" ? "Salon validé" : "En attente"}
            </small>
          </span>
        </div>

        {isPrincipal && data.salons.length > 1 && (
          <>
            <span className="sidebar-section-label">MES SALONS</span>
            <div className="sidebar-salon-switch">
              {data.salons.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={item.code === salon.code ? "salon-switch-active" : ""}
                  onClick={() => {
                    setData(prev => ({ ...prev, activeSalonCode: item.code }));
                    setMobileNavOpen(false);
                  }}
                >
                  {item.name} <span>{item.code}</span>
                </button>
              ))}
            </div>
          </>
        )}

        <span className="sidebar-section-label">RÔLE · {currentRole.toUpperCase()}</span>
        <nav className="dashboard-nav">
          {visibleTabs.map(item => {
            const Icon = item.icon;
            const isNavActive =
              tab === item.id ||
              (item.id === "profile" && (tab === "clients" || tab === "team"));
            return (
              <button
                key={item.id}
                className={isNavActive ? "dashboard-nav-active" : ""}
                onClick={() => { setTab(item.id); setMobileNavOpen(false); }}
              >
                <Icon size={17} />
                {item.label}
                {(item.id === "planning" || item.id === "checkin") && todayBookings.length > 0 && (
                  <span className="nav-count">{todayBookings.length}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          {isPrincipal && (
            <Link href={`/salon/${salon.code}`} className="sidebar-public">
              <span><ExternalLink size={16} /></span>
              <span><b>Voir ma page publique</b><small>Code {salon.code}</small></span>
              <ArrowRight size={14} />
            </Link>
          )}
          <div className="sidebar-user">
            <span className="user-avatar">{activeInitial}</span>
            <span><b>{activeName}</b><small>{currentRole}</small></span>
            <button
              type="button"
              className="profile-switch-icon-btn"
              title="Changer de profil / verrouiller"
              onClick={() => { setMobileNavOpen(false); setProfileSwitcherOpen(true); }}
            >
              <Lock size={14} />
            </button>
            <button
              type="button"
              className="profile-switch-icon-btn"
              title="Se déconnecter de l’espace salon"
              aria-label="Se déconnecter"
              onClick={handleSalonLogout}
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar dashboard-topbar-sticky">
          <button className="mobile-menu" onClick={() => setMobileNavOpen(true)} aria-label="Ouvrir le menu">
            <Menu size={20} />
          </button>
          <div className="breadcrumb">
            <span>{salon.name}</span>
            <ArrowRight size={13} />
            <b>{ALL_TABS[tab].label}</b>
          </div>
          <div className="topbar-right">
            {isPrincipal && (
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => setTab("profile")}
                title="Carte QR et scanner"
              >
                <QrCode size={14} /> <span>QR</span>
              </button>
            )}
            <BackgroundRefreshButton />
            <NotificationsBell audience="salon" salonCode={salon.code} />
            <button
              type="button"
              className="button button-secondary button-small dash-logout-btn"
              onClick={handleSalonLogout}
              title="Se déconnecter de l’espace salon"
              aria-label="Se déconnecter"
            >
              <LogOut size={14} /> <span className="dash-logout-label">Déconnexion</span>
            </button>
          </div>
        </header>

        <div className="dashboard-content">
          <OfflineBanner message="Vous êtes hors ligne. Vous pouvez consulter les tickets déjà enregistrés. Reconnectez-vous pour synchroniser." />
          <PinResetBanner />
          {salon.status === "approved" && effectivePlan === "free" && isPrincipal && (
            <div className="pending-banner" role="status" style={{ marginBottom: 16 }}>
              <span className="pending-dot" aria-hidden="true" />
              <div>
                <b>
                  Essai 1 mois gratuit actif · QR code déjà ouvert aux clientes
                  {typeof salon.trialDaysRemaining === "number"
                    ? ` (${salon.trialDaysRemaining} jour${salon.trialDaysRemaining > 1 ? "s" : ""} restant${salon.trialDaysRemaining > 1 ? "s" : ""})`
                    : ""}
                </b>
                <small>
                  Votre adhésion est validée automatiquement : vos clientes peuvent déjà scanner votre QR code et réserver.
                  {salon.trialEndsAt ? ` Fin de l’essai : ${formatDate(salon.trialEndsAt)}.` : ""}
                  {requestedPlan !== "free"
                    ? ` Votre pack ${PLAN_DETAILS[requestedPlan].name} (${formatMoney(PLAN_DETAILS[requestedPlan].price)}${PLAN_DETAILS[requestedPlan].period}) sera activé par l’administrateur après validation de votre paiement.`
                    : " Choisissez un pack Mensuel ou Annuel à tout moment pour continuer après votre mois offert."}
                </small>
              </div>
            </div>
          )}
          {salon.status !== "approved" && isPrincipal && (
            <div className="pending-banner" role="status" style={{ marginBottom: 16 }}>
              <span className="pending-dot" aria-hidden="true" />
              <div>
                <b>
                  {salon.status === "suspended"
                    ? "Salon temporairement suspendu"
                    : salon.status === "rejected"
                      ? "Salon non publié"
                      : "Activation en cours"}
                </b>
                <small>
                  Contactez l’administrateur pour rétablir la visibilité publique de votre salon et de votre QR code.
                </small>
              </div>
            </div>
          )}

          <div className="dash-welcome">
            <div>
              <span className="eyebrow">
                {formatDateFr(todayStr)} · Africa/Dakar
              </span>
              <h1>{tab === "overview" ? `Bonjour ${activeFirstName}` : ALL_TABS[tab].label}</h1>
              <p>{ROLE_DESCRIPTIONS[currentRole]}</p>
            </div>
            {isPrincipal && (tab === "clients" || tab === "team") && (
              <button
                type="button"
                className="button button-secondary button-small nalia-touch-btn"
                onClick={() => setTab("profile")}
              >
                <ChevronLeft size={16} aria-hidden="true" /> Retour au profil
              </button>
            )}
          </div>

          {tab === "overview" && isPrincipal && (
            <section className="salon-dashboard-block" aria-label="Tableau de bord du jour">
              <div className="stats-grid salon-kpi-strip">
                <StatCard label="RDV du jour" value={String(sortedTodayBookings.length).padStart(2, "0")} note="tickets" icon={CalendarDays} tone="peach" />
                <StatCard label="Présentes" value={String(checkedInToday).padStart(2, "0")} note={`${completedToday} terminée${completedToday > 1 ? "s" : ""}`} icon={BadgeCheck} tone="sage" />
                <StatCard label="En attente" value={String(waitingToday).padStart(2, "0")} note="à accueillir" icon={Clock3} tone="lilac" />
                <StatCard label="Chiffre du jour" value={formatMoney(todayRevenue)} note="prévu" icon={Sparkles} tone="cream" />
              </div>

              <div className="panel appointments-panel salon-orders-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">COMMANDES DU JOUR</span>
                    <h2>Rendez-vous à traiter</h2>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" className="button button-primary button-small nalia-touch-btn" onClick={() => setTab("profile")}>
                      <ScanLine size={15} aria-hidden="true" /> Scanner QR
                    </button>
                    <button type="button" className="button button-secondary button-small nalia-touch-btn" onClick={() => setTab("planning")}>
                      Planning <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {sortedTodayBookings.length ? (
                  <div className="appointment-list">
                    {sortedTodayBookings.map(b => (
                      <div className="appointment-row" key={b.id}>
                        <div className="appointment-time nalia-tabular"><b>{b.time}</b><span>{formatDuration(b.duration)}</span></div>
                        <span className="appointment-avatar" aria-hidden="true">{b.clientName.split(" ").map(n => n[0]).join("").slice(0, 2)}</span>
                        <div className="appointment-person"><b>{b.clientName}</b><small>{b.serviceName} · {b.stylist} · <span className="nalia-tabular">{formatMoney(b.price)}</span></small></div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          {b.status === "confirmed" && getBookingWhatsAppReminderUrl(b) && (
                            <a
                              href={getBookingWhatsAppReminderUrl(b)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="button button-whatsapp button-small"
                              title="Envoyer un rappel WhatsApp à la cliente"
                            >
                              <MessageCircle size={14} aria-hidden="true" /> Rappel
                            </a>
                          )}
                          {b.status === "completed" ? (
                            <span className="nalia-status-text"><CheckCircle2 size={14} aria-hidden="true" /> Terminé</span>
                          ) : b.status === "checked_in" ? (
                            <button type="button" className="checkin-button nalia-touch-btn" onClick={() => markBookingCompleted(b.id)}>Terminer <CheckCircle2 size={14} aria-hidden="true" /></button>
                          ) : (
                            <button type="button" className="checkin-button nalia-touch-btn" onClick={() => confirmCheckIn(b.id)}>Pointer <Check size={14} aria-hidden="true" /></button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-panel">
                    <CalendarDays size={22} aria-hidden="true" />
                    <p>Aucun rendez-vous prévu aujourd’hui. Partagez votre carte QR depuis l’onglet Profil.</p>
                    <button type="button" className="button button-secondary button-small" onClick={() => setTab("profile")}>
                      <QrCode size={14} aria-hidden="true" /> Ouvrir ma carte QR
                    </button>
                  </div>
                )}

                <div className="salon-inline-shortcuts">
                  <button type="button" className="salon-inline-shortcut" onClick={() => setTab("clients")}>
                    <Users size={16} aria-hidden="true" />
                    <span>Carnet clients ({clientRecords.length})</span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                  <button type="button" className="salon-inline-shortcut" onClick={() => setTab("team")}>
                    <ShieldCheck size={16} aria-hidden="true" />
                    <span>Équipe &amp; PIN ({managerSlotsUsed}/{managerLimit})</span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </section>
          )}

          {tab === "profile" && isPrincipal && (
            <div className="salon-profile-layout">
              <SalonQrSwipeCard
                salon={salon}
                bookingUrl={salonBookingUrl}
                whatsappShareUrl={whatsappShareUrl}
                canScan={canScan}
                onExportQr={() => setQrModalOpen(true)}
                onTicketDetected={handleScanDetected}
              />

              <section className="panel salon-profile-menu-panel" aria-label="Gestion du salon">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">MON SALON</span>
                    <h2>Paramètres &amp; accès</h2>
                  </div>
                  <span className="small-muted">{PLAN_DETAILS[effectivePlan].name}</span>
                </div>

                <div className="salon-logo-editor" aria-label="Logo du salon">
                  <div className="salon-logo-preview">
                    {sanitizeSafeUrl(salon.logoUrl) ? (
                      <img src={sanitizeSafeUrl(salon.logoUrl)} alt={`Logo de ${salon.name}`} />
                    ) : (
                      <span aria-hidden="true">{salon.name.slice(0, 1).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="salon-logo-copy">
                    <b>Logo du salon</b>
                    <small>Affiché sur votre carte QR et votre fiche publique.</small>
                    <div className="salon-logo-actions">
                      <label
                        className={`button button-secondary button-small ${logoBusy ? "upload-disabled" : ""}`}
                        htmlFor="salon-logo-input"
                      >
                        <Upload size={14} aria-hidden="true" />{" "}
                        {logoBusy ? "Traitement…" : salon.logoUrl ? "Changer" : "Ajouter"}
                        <input
                          id="salon-logo-input"
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handleSalonLogoPick}
                          disabled={logoBusy}
                          style={{ display: "none" }}
                        />
                      </label>
                      {salon.logoUrl && (
                        <button
                          type="button"
                          className="button button-quiet button-small"
                          onClick={removeSalonLogo}
                        >
                          <Trash2 size={13} aria-hidden="true" /> Retirer
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="profile-menu-list" style={{ marginTop: 14 }}>
                  <button type="button" className="profile-menu-row salon-menu-btn" onClick={() => setTab("clients")}>
                    <span className="profile-menu-icon" aria-hidden="true"><Users size={18} /></span>
                    <span className="profile-menu-copy">
                      <b>Carnet clients</b>
                      <small>{clientRecords.length} cliente{clientRecords.length > 1 ? "s" : ""} enregistrée{clientRecords.length > 1 ? "s" : ""}</small>
                    </span>
                    <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
                  </button>

                  <button type="button" className="profile-menu-row salon-menu-btn" onClick={() => setTab("team")}>
                    <span className="profile-menu-icon" aria-hidden="true"><UserCheck size={18} /></span>
                    <span className="profile-menu-copy">
                      <b>Équipe &amp; codes PIN</b>
                      <small>{managerSlotsUsed}/{managerLimit} gérantes configurées</small>
                    </span>
                    <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
                  </button>

                  <button type="button" className="profile-menu-row salon-menu-btn" onClick={() => setProfileSwitcherOpen(true)}>
                    <span className="profile-menu-icon" aria-hidden="true"><KeyRound size={18} /></span>
                    <span className="profile-menu-copy">
                      <b>Changer de membre</b>
                      <small>Session active : {activeName}</small>
                    </span>
                    <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
                  </button>

                  <button type="button" className="profile-menu-row salon-menu-btn" onClick={() => setUpgradeModalOpen(true)}>
                    <span className="profile-menu-icon" aria-hidden="true"><Crown size={18} /></span>
                    <span className="profile-menu-copy">
                      <b>Abonnement SasPay</b>
                      <small>{effectivePlan === "free" ? "Essai 1 mois gratuit actif" : PLAN_DETAILS[effectivePlan].name}</small>
                    </span>
                    <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
                  </button>

                  <Link href={`/salon/${salon.code}`} className="profile-menu-row">
                    <span className="profile-menu-icon" aria-hidden="true"><ExternalLink size={18} /></span>
                    <span className="profile-menu-copy">
                      <b>Voir ma page publique</b>
                      <small>Code {salon.code}</small>
                    </span>
                    <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
                  </Link>

                  {user?.role === "admin" && (
                    <button
                      type="button"
                      className="profile-menu-row salon-menu-btn profile-menu-row-admin"
                      onClick={() => {
                        if (typeof window !== "undefined") {
                          window.location.hash = "#admin";
                        }
                      }}
                    >
                      <span className="profile-menu-icon profile-menu-icon-admin" aria-hidden="true"><ShieldCheck size={18} /></span>
                      <span className="profile-menu-copy">
                        <b>Passer en espace Admin</b>
                        <small>Retour direct à la console Super Admin</small>
                      </span>
                      <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
                    </button>
                  )}

                  <button
                    type="button"
                    className="profile-menu-row salon-menu-btn"
                    onClick={() => {
                      clearOnboardingChoice();
                      navigate("/bienvenue");
                    }}
                  >
                    <span className="profile-menu-icon" aria-hidden="true"><RefreshCw size={18} /></span>
                    <span className="profile-menu-copy">
                      <b>Changer de profil</b>
                      <small>Basculer vers l’espace cliente</small>
                    </span>
                    <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
                  </button>

                  <button type="button" className="profile-menu-row salon-menu-btn" onClick={handleSalonLogout}>
                    <span className="profile-menu-icon" aria-hidden="true"><LogOut size={18} /></span>
                    <span className="profile-menu-copy">
                      <b>Se déconnecter</b>
                      <small>Fermer cette session salon</small>
                    </span>
                    <ChevronRight size={18} className="profile-menu-chevron" aria-hidden="true" />
                  </button>
                </div>
              </section>
            </div>
          )}

          {tab === "checkin" && (
            <section className="panel data-panel">
              <div className="panel-heading">
                <div><span className="eyebrow">RÔLE ACCUEIL</span><h2>Arrivées du jour</h2></div>
                <button className="button button-primary button-small" onClick={() => setScanOpen(true)}>
                  <ScanLine size={15} /> Scanner ticket client
                </button>
              </div>
              {todayBookings.length ? (
                <div className="appointment-list">
                  {todayBookings.map(b => (
                    <div className="appointment-row" key={b.id}>
                      <div className="appointment-time"><b>{b.time}</b><span>{formatDuration(b.duration)}</span></div>
                      <span className="appointment-avatar">{b.clientName.split(" ").map(n => n[0]).join("").slice(0, 2)}</span>
                      <div className="appointment-person"><b>{b.clientName}</b><small>{b.serviceName} · {b.stylist}</small></div>
                      {b.status === "checked_in" ? (
                        <span className="arrived-pill"><Check size={12} /> Présent·e</span>
                      ) : (
                        <button className="checkin-button" onClick={() => confirmCheckIn(b.id)}>Pointer <Check size={13} /></button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-panel"><CalendarDays size={20} /><p>Aucune arrivée prévue aujourd’hui.</p></div>
              )}
            </section>
          )}

          {tab === "planning" && (isPrincipal || currentRole === "Planning") && (
            <div style={{ display: "grid", gap: 16 }}>
              <section className="panel data-panel">
                <div className="panel-heading">
                  <div>
                    <span className="eyebrow">
                      {currentRole === "Planning" ? "Mon planning" : "Synchronisation en direct"}
                    </span>
                    <h2>{formatDateFr(planningDate)}</h2>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="button button-primary button-small nalia-touch-btn"
                      onClick={() => {
                        setManualBookingError("");
                        if (!manualServiceId && salon.services.length > 0) {
                          setManualServiceId(salon.services.find(s => s.active !== false)?.id ?? salon.services[0].id);
                        }
                        setAddBookingOpen(true);
                      }}
                    >
                      <Plus size={15} aria-hidden="true" /> Ajouter
                    </button>
                    <button
                      type="button"
                      className="button button-secondary button-small nalia-touch-btn"
                      onClick={() => {
                        setBlockError("");
                        setBlockManager(currentRole === "Planning" && activeManager ? activeManager.name : "all");
                        setBlockRangeOpen(true);
                      }}
                    >
                      <Ban size={14} aria-hidden="true" /> Bloquer une plage
                    </button>
                  </div>
                </div>

                <div className="nalia-planning-controls">
                  <label>
                    <span>Date</span>
                    <input
                      type="date"
                      value={planningDate}
                      onChange={e => setPlanningDate(e.target.value || todayStr)}
                    />
                  </label>
                  {isPrincipal && (
                    <label>
                      <span>Gérante</span>
                      <select
                        value={planningManagerFilter}
                        onChange={e => setPlanningManagerFilter(e.target.value)}
                      >
                        <option value="all">Toutes les gérantes</option>
                        {salonManagers.map(m => (
                          <option key={m.id} value={m.name}>{m.name}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    type="button"
                    className="button button-secondary button-small nalia-touch-btn"
                    onClick={() => setPlanningDate(todayStr)}
                  >
                    Aujourd’hui
                  </button>
                </div>

                {planningBlockedRanges.length > 0 && (
                  <div className="nalia-blocked-list" aria-label="Plages bloquées">
                    {planningBlockedRanges.map(range => (
                      <div className="nalia-blocked-chip" key={range.id}>
                        <span>
                          <Ban size={13} aria-hidden="true" />
                          <b className="nalia-tabular">{range.startTime} – {range.endTime}</b>
                          <small>
                            {range.managerName === "all" ? "Tout le salon" : range.managerName}
                            {range.reason ? ` · ${range.reason}` : ""}
                          </small>
                        </span>
                        <button
                          type="button"
                          onClick={() => removeBlockedRange(range.id)}
                          aria-label={`Débloquer ${range.startTime} – ${range.endTime}`}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {planningBookings.length === 0 ? (
                  <ScreenStatePanel
                    kind="empty"
                    title="Aucun rendez-vous à cette date"
                    message="Ajoutez un rendez-vous pris au salon ou partagez votre QR code pour remplir la journée."
                    actionLabel="Ajouter un RDV"
                    onAction={() => {
                      setManualBookingError("");
                      if (!manualServiceId && salon.services.length > 0) {
                        setManualServiceId(salon.services.find(s => s.active !== false)?.id ?? salon.services[0].id);
                      }
                      setAddBookingOpen(true);
                    }}
                  />
                ) : (
                  <>
                    <div className="nalia-mobile-card-list" aria-label="Liste horaire des RDV">
                      {planningBookings.map(b => (
                        <article className="nalia-mobile-booking-card" key={b.id}>
                          <div className="nalia-mobile-card-top">
                            <b className="nalia-tabular">{b.time}</b>
                            <span className="small-muted nalia-tabular">{formatDuration(b.duration)}</span>
                            <span className="nalia-status-text">
                              {b.status === "completed"
                                ? "Terminé"
                                : b.status === "checked_in"
                                  ? "Présente"
                                  : b.status === "cancelled"
                                    ? "Annulé"
                                    : "Confirmé"}
                            </span>
                          </div>
                          <h3>{b.clientName}</h3>
                          <p>
                            {b.serviceName} · {b.stylist}
                            {isPrincipal ? ` · ${formatMoney(b.price)}` : ""}
                          </p>
                          {isPrincipal && <p className="small-muted nalia-tabular">{b.clientPhone}</p>}
                          {b.status === "confirmed" && (() => {
                            const chip = getReminderChipMeta(b);
                            return chip ? (
                              <span className={`nalia-reminder-chip ${chip.cls}`} style={{ marginBottom: 8 }}>
                                {chip.label}
                              </span>
                            ) : null;
                          })()}
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            {b.status === "confirmed" && (
                              <button type="button" className="button button-primary button-small nalia-touch-btn" onClick={() => confirmCheckIn(b.id)}>
                                <Check size={14} aria-hidden="true" /> Présente
                              </button>
                            )}
                            {(b.status === "confirmed" || b.status === "checked_in") && (
                              <button type="button" className="button button-secondary button-small nalia-touch-btn" onClick={() => markBookingCompleted(b.id)}>
                                <CheckCircle2 size={14} aria-hidden="true" /> Terminer
                              </button>
                            )}
                            {b.status === "confirmed" && getBookingWhatsAppReminderUrl(b) && (
                              <a
                                href={getBookingWhatsAppReminderUrl(b)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="button button-whatsapp button-small nalia-touch-btn"
                              >
                                <MessageCircle size={14} aria-hidden="true" /> Rappel WhatsApp
                              </a>
                            )}
                            {b.status === "confirmed" && (
                              <button type="button" className="nalia-danger-btn nalia-touch-btn" onClick={() => cancelBookingBySalon(b.id)}>
                                Annuler
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>

                    <div className="table-wrap nalia-desktop-table">
                      <table>
                        <thead>
                          <tr>
                            <th>Heure</th>
                            <th>Cliente</th>
                            <th>Prestation</th>
                            <th>Gérante</th>
                            <th>Statut</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {planningBookings.map(b => (
                            <tr key={b.id}>
                              <td><span className="table-time nalia-tabular">{b.time}</span><small className="nalia-tabular">{formatDuration(b.duration)}</small></td>
                              <td><b>{b.clientName}</b>{isPrincipal && <small className="nalia-tabular">{b.clientPhone}</small>}</td>
                              <td>{b.serviceName}{isPrincipal && <small className="nalia-tabular">{formatMoney(b.price)}</small>}</td>
                              <td>{b.stylist}</td>
                              <td>
                                <span className="nalia-status-text">
                                  {b.status === "completed"
                                    ? "Terminé"
                                    : b.status === "checked_in"
                                      ? "Présente"
                                      : b.status === "cancelled"
                                        ? "Annulé"
                                        : "Confirmé"}
                                </span>
                              </td>
                              <td>
                                <div style={{ display: "flex", gap: 6 }}>
                                  {b.status === "confirmed" && (
                                    <button type="button" className="checkin-button nalia-touch-btn" onClick={() => confirmCheckIn(b.id)}>Présente</button>
                                  )}
                                  {(b.status === "confirmed" || b.status === "checked_in") && (
                                    <button type="button" className="checkin-button nalia-touch-btn" onClick={() => markBookingCompleted(b.id)}>Terminer</button>
                                  )}
                                  {b.status === "confirmed" && getBookingWhatsAppReminderUrl(b) && (
                                    <a
                                      href={getBookingWhatsAppReminderUrl(b)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="button button-whatsapp button-small"
                                      title="Rappel WhatsApp"
                                    >
                                      <MessageCircle size={13} aria-hidden="true" /> Rappel
                                    </a>
                                  )}
                                  {b.status === "confirmed" && (
                                    <button type="button" className="nalia-danger-btn" onClick={() => cancelBookingBySalon(b.id)}>Annuler</button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>

              {currentRole === "Planning" && activeManager && (
                <section className="panel data-panel">
                  <div className="panel-heading">
                    <div><span className="eyebrow">MES DISPONIBILITÉS</span><h2>Mes jours & créneaux ouverts</h2></div>
                    <Clock3 size={18} />
                  </div>
                  <div className="schedule-editor">
                    <div>
                      <span className="picker-label">Jours de présence</span>
                      <div className="day-chips">
                        {DAY_ORDER.map(dayNum => (
                          <button
                            type="button"
                            key={dayNum}
                            className={activeManager.availableDays.includes(dayNum) ? "day-chip-active" : ""}
                            onClick={() => toggleManagerDay(activeManager.id, dayNum)}
                          >
                            {WEEKDAY_LABELS[dayNum]}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <span className="picker-label">Créneaux horaires disponibles</span>
                      <div className="slot-chips">
                        {DEFAULT_SLOTS.map(slot => (
                          <button
                            type="button"
                            key={slot}
                            className={activeManager.availableSlots.includes(slot) ? "slot-chip-active" : ""}
                            onClick={() => toggleManagerSlot(activeManager.id, slot)}
                          >
                            {slot}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}

          {tab === "clients" && (isPrincipal || currentRole === "Clientèle") && (
            <section className="panel data-panel">
              <div className="panel-heading">
                <div><span className="eyebrow">CARNET CLIENTS</span><h2>Suivi & fidélité</h2></div>
                <div className="table-search"><Search size={15} /><input placeholder="Rechercher par nom ou tél." value={clientSearch} onChange={e => setClientSearch(e.target.value)} /></div>
              </div>
              <div className="nalia-mobile-card-list" aria-label="Liste des clientes">
                {filteredClients.length === 0 ? (
                  <ScreenStatePanel
                    kind="empty"
                    title="Aucune cliente enregistrée"
                    message="Dès qu’une cliente réserve un créneau, sa fiche s’affiche ici et se met à jour après chaque RDV terminé."
                  />
                ) : (
                  filteredClients.map(c => (
                    <article className="nalia-mobile-booking-card" key={c.phone}>
                      <div className="nalia-mobile-card-top">
                        <h3 style={{ margin: 0 }}>{c.name}</h3>
                        <span className="nalia-status-text nalia-tabular">{c.visits} {c.visits > 1 ? "visites" : "visite"}</span>
                      </div>
                      <p className="nalia-tabular">
                        <a href={`tel:${c.phone}`} className="nalia-touch-link" style={{ minHeight: 36, fontWeight: 600 }}>
                          {c.phone}
                        </a>
                      </p>
                      <p className="small-muted">
                        Dernière prestation : <b>{c.lastService}</b> · {formatDate(c.lastDate)}
                      </p>
                      <p className="nalia-tabular" style={{ margin: "4px 0 0", fontWeight: 700, color: "var(--plum)" }}>
                        Total dépensé : {formatMoney(c.totalSpent)}
                      </p>
                    </article>
                  ))
                )}
              </div>
              <div className="table-wrap nalia-desktop-table">
                <table>
                  <thead>
                    <tr>
                      <th>CLIENTE</th>
                      <th>TÉLÉPHONE</th>
                      <th>DERNIÈRE PRESTATION</th>
                      <th>VISITES</th>
                      <th>TOTAL DÉPENSÉ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredClients.length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: "center", padding: 20 }}>Aucune cliente enregistrée pour le moment.</td></tr>
                    ) : (
                      filteredClients.map(c => (
                        <tr key={c.phone}>
                          <td><span className="client-name"><span>{c.name.split(" ").map(n => n[0]).join("").slice(0, 2)}</span><b>{c.name}</b></span></td>
                          <td className="nalia-tabular">{c.phone}</td>
                          <td>{c.lastService}<small>{formatDate(c.lastDate)} · {c.lastStylist}</small></td>
                          <td className="nalia-tabular">{c.visits} {c.visits > 1 ? "visites" : "visite"}<small>{c.completedVisits} terminée{c.completedVisits > 1 ? "s" : ""}</small></td>
                          <td className="nalia-tabular"><b>{formatMoney(c.totalSpent)}</b></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {tab === "services" && (isPrincipal || currentRole === "Catalogue") && (
            <div style={{ display: "grid", gap: 14 }}>
              <div className="nalia-section-tabs" role="tablist" aria-label="Offres et Portfolio">
                <button
                  type="button"
                  role="tab"
                  aria-selected={offersSubTab === "coiffure"}
                  className={offersSubTab === "coiffure" ? "nalia-tab-active" : ""}
                  onClick={() => { setOffersSubTab("coiffure"); setNewServiceCategory("coiffure"); }}
                >
                  Coiffure
                  <span className="nalia-tab-count">
                    {salon.services.filter(s => s.category !== "maquillage").length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={offersSubTab === "maquillage"}
                  className={offersSubTab === "maquillage" ? "nalia-tab-active" : ""}
                  onClick={() => { setOffersSubTab("maquillage"); setNewServiceCategory("maquillage"); }}
                >
                  Maquillage
                  <span className="nalia-tab-count">
                    {salon.services.filter(s => s.category === "maquillage").length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={offersSubTab === "portfolio"}
                  className={offersSubTab === "portfolio" ? "nalia-tab-active" : ""}
                  onClick={() => setOffersSubTab("portfolio")}
                >
                  Portfolio
                  <span className="nalia-tab-count">{salon.portfolioPhotos.length}</span>
                </button>
              </div>

              {offersSubTab === "portfolio" ? (
                <GalleryManager salon={salon} setData={setData} />
              ) : (
                <section className="panel service-manager-panel">
                  <div className="panel-heading">
                    <div>
                      <span className="eyebrow">OFFRES {offersSubTab.toUpperCase()}</span>
                      <h2>{offersSubTab === "coiffure" ? "Prestations coiffure" : "Prestations maquillage"}</h2>
                    </div>
                    <span className="small-muted nalia-tabular">
                      {salon.services.filter(s => s.category === offersSubTab && s.active !== false).length} active(s)
                    </span>
                  </div>

                  {salon.services.filter(s => s.category === offersSubTab).length === 0 ? (
                    <ScreenStatePanel
                      kind="empty"
                      title={`Aucune offre ${offersSubTab}`}
                      message="Ajoutez une prestation ci-dessous avec son tarif en FCFA, sa durée et sa photo."
                    />
                  ) : (
                    salon.services
                      .filter(s => s.category === offersSubTab)
                      .map(s => {
                        const isInactive = s.active === false;
                        return (
                          <div className={`managed-service ${isInactive ? "nalia-service-inactive" : ""}`} key={s.id}>
                            {s.photoUrl ? (
                              <img src={s.photoUrl} alt={s.name} className="service-thumb" />
                            ) : (
                              <span className="service-icon"><Scissors size={17} /></span>
                            )}
                            <div>
                              <b>
                                {s.name}{" "}
                                {isInactive && <small style={{ fontWeight: 600, color: "#9c4a4a" }}>· Désactivée</small>}
                              </b>
                              <small>{s.description}</small>
                            </div>
                            <span className="managed-duration nalia-tabular"><Clock3 size={13} />{formatDuration(s.duration)}</span>
                            <strong className="nalia-tabular">{formatMoney(s.price)}</strong>
                            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                              <button
                                type="button"
                                className="remove-manager"
                                onClick={() => startEditService(s)}
                                aria-label={`Modifier ${s.name}`}
                                title="Modifier"
                              >
                                <Pencil size={14} />
                              </button>
                              <button
                                type="button"
                                className="remove-manager"
                                onClick={() => toggleServiceActive(s.id)}
                                aria-label={isInactive ? `Activer ${s.name}` : `Désactiver ${s.name}`}
                                title={isInactive ? "Réactiver l’offre" : "Désactiver l’offre"}
                              >
                                {isInactive ? <Eye size={14} /> : <EyeOff size={14} />}
                              </button>
                              <button
                                type="button"
                                className="remove-manager"
                                onClick={() => removeService(s.id)}
                                aria-label={`Supprimer ${s.name}`}
                                title="Supprimer"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })
                  )}

                  <form className="invite-manager" onSubmit={saveService}>
                    <div className="invite-title" style={{ justifyContent: "space-between", width: "100%" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        {editingServiceId ? <Pencil size={15} /> : <Plus size={16} />}
                        {editingServiceId ? "Modifier la prestation" : `Ajouter une offre ${offersSubTab}`}
                      </span>
                      {editingServiceId && (
                        <button type="button" className="button button-quiet button-small" onClick={() => resetServiceForm(offersSubTab)}>
                          Annuler
                        </button>
                      )}
                    </div>
                    <div className="form-row">
                      <label>Nom<input required value={newServiceName} onChange={e => setNewServiceName(e.target.value)} placeholder="Ex. Tresses boho, Maquillage soirée…" /></label>
                      <label>Catégorie
                        <select value={newServiceCategory} onChange={e => setNewServiceCategory(e.target.value as ServiceCategory)}>
                          <option value="coiffure">Coiffure</option>
                          <option value="maquillage">Maquillage</option>
                        </select>
                      </label>
                    </div>
                    <div className="form-row">
                      <label>Tarif (FCFA)<input required type="number" min={0} step={500} value={newServicePrice} onChange={e => setNewServicePrice(e.target.value)} /></label>
                      <label>Durée (minutes)<input required type="number" min={15} step={15} value={newServiceDuration} onChange={e => setNewServiceDuration(e.target.value)} /></label>
                    </div>
                    <label>Description<input value={newServiceDesc} onChange={e => setNewServiceDesc(e.target.value)} placeholder="Détails de la prestation" /></label>
                    <div className="service-photo-picker">
                      <label className={`button button-secondary button-small ${servicePhotoBusy ? "upload-disabled" : ""}`} htmlFor="new-service-photo">
                        <Upload size={14} /> {servicePhotoBusy ? "Traitement…" : newServicePhoto ? "Changer la photo" : "Ajouter une photo (optionnel)"}
                        <input id="new-service-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={handleServicePhotoPick} disabled={servicePhotoBusy} style={{ display: "none" }} />
                      </label>
                      {newServicePhoto && (
                        <div className="service-photo-preview">
                          <img src={newServicePhoto} alt="Aperçu" />
                          <button type="button" onClick={() => setNewServicePhoto("")} aria-label="Retirer l’aperçu"><X size={13} /></button>
                        </div>
                      )}
                    </div>
                    <button className="button button-primary button-small nalia-touch-btn" type="submit" style={{ marginTop: 10 }}>
                      {editingServiceId ? <Check size={14} /> : <Plus size={14} />}
                      {editingServiceId ? "Enregistrer les modifications" : "Enregistrer la prestation"}
                    </button>
                  </form>
                </section>
              )}
            </div>
          )}

          {tab === "team" && isPrincipal && (
            <div className="team-layout">
              <section className="panel team-panel">
                <div className="panel-heading">
                  <div><span className="eyebrow">Gérantes & accès PIN</span><h2>Gérantes, rôles et créneaux</h2></div>
                  <span className="manager-limit nalia-tabular">{managerSlotsUsed} / {managerLimit}</span>
                </div>
                <p className="team-intro">
                  Seule la <b>Principale</b> a un accès complet. Chaque gérante dispose d’un espace dédié à son rôle, protégé par code PIN.
                </p>

                <div className="manager-list">
                  {salonManagers.map(m => {
                    const isActive = activeManager?.id === m.id;
                    const isExpanded = expandedManagerId === m.id || (expandedManagerId === null && isActive);
                    return (
                      <div className="manager-card-expand" key={m.id}>
                        <div className="manager-row">
                          <span className={`manager-avatar ${m.role === "Principale" ? "principal-avatar" : ""}`}>
                            {m.name.split(" ").map(n => n[0]).join("").slice(0, 2)}
                          </span>
                          <div className="manager-details">
                            <b>{m.name} {isActive && <span className="connected-chip">Actif</span>}</b>
                            <small>
                              {m.availableDays.length} jours · {m.availableSlots.length} créneaux · {m.pinHash ? "PIN actif" : "Sans PIN"}
                            </small>
                          </div>
                          {m.role === "Principale" ? (
                            <span className={`role-pill role-${m.role.toLowerCase()}`}>
                              <Crown size={11} /> {m.role}
                            </span>
                          ) : (
                            <select
                              aria-label={`Rôle de ${m.name}`}
                              value={m.role}
                              onChange={e => updateManagerRole(m.id, e.target.value as Exclude<ManagerRole, "Principale">)}
                              style={{ height: 34, fontSize: 12, padding: "0 8px", borderRadius: 6, border: "1px solid #dfd7d2", background: "#fff" }}
                            >
                              <option value="Planning">Planning</option>
                              <option value="Accueil">Accueil</option>
                              <option value="Clientèle">Clientèle</option>
                              <option value="Catalogue">Catalogue</option>
                            </select>
                          )}
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => setExpandedManagerId(isExpanded ? "__none__" : m.id)}
                          >
                            <Clock3 size={12} /> Horaires
                          </button>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => { setResetPinTarget(m); setResetPinValue(""); }}
                          >
                            <KeyRound size={12} /> PIN
                          </button>
                          {m.role !== "Principale" && (
                            <button type="button" className="remove-manager" title="Retirer" onClick={() => removeManager(m.id)}>
                              <X size={15} />
                            </button>
                          )}
                        </div>

                        {isExpanded && (
                          <div className="schedule-editor">
                            <div>
                              <span className="picker-label">Jours de présence</span>
                              <div className="day-chips">
                                {DAY_ORDER.map(dayNum => (
                                  <button
                                    type="button"
                                    key={dayNum}
                                    className={m.availableDays.includes(dayNum) ? "day-chip-active" : ""}
                                    onClick={() => toggleManagerDay(m.id, dayNum)}
                                  >
                                    {WEEKDAY_LABELS[dayNum]}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div>
                              <span className="picker-label">Créneaux horaires ouverts</span>
                              <div className="slot-chips">
                                {DEFAULT_SLOTS.map(slot => (
                                  <button
                                    type="button"
                                    key={slot}
                                    className={m.availableSlots.includes(slot) ? "slot-chip-active" : ""}
                                    onClick={() => toggleManagerSlot(m.id, slot)}
                                  >
                                    {slot}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {managerSlotsUsed < managerLimit ? (
                  <form className="invite-manager" onSubmit={addManager}>
                    <div className="invite-title"><Plus size={16} /> Ajouter un membre d’équipe</div>
                    <div className="form-row">
                      <label>Nom<input required value={managerName} onChange={e => setManagerName(e.target.value)} placeholder="Prénom et nom" /></label>
                      <label>E-mail (optionnel)<input type="email" value={managerEmail} onChange={e => setManagerEmail(e.target.value)} placeholder="nom@salon.com" /></label>
                    </div>
                    <div className="form-row">
                      <label>Rôle & interface
                        <select value={managerRole} onChange={e => setManagerRole(e.target.value as Exclude<ManagerRole, "Principale">)}>
                          <option value="Planning">Planning (mes RDV & horaires)</option>
                          <option value="Accueil">Accueil (scan QR & pointage)</option>
                          <option value="Clientèle">Clientèle (carnet & visites)</option>
                          <option value="Catalogue">Catalogue (offres & galerie)</option>
                        </select>
                      </label>
                      <label>Code PIN (6 chiffres)
                        <input
                          required
                          type="password"
                          inputMode="numeric"
                          pattern="\d{6}"
                          minLength={6}
                          maxLength={6}
                          placeholder="••••••"
                          value={managerPin}
                          onChange={e => setManagerPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        />
                      </label>
                    </div>
                    <button className="button button-primary button-small" type="submit" style={{ marginTop: 8 }}>
                      <Plus size={15} /> Ajouter le membre
                    </button>
                  </form>
                ) : (
                  <div className="limit-reached">
                    <CheckCircle2 size={17} /> Plafond de {managerLimit} gérantes atteint pour la formule {PLAN_DETAILS[effectivePlan].name}.
                  </div>
                )}
              </section>

              <aside className="role-guide">
                <span className="eyebrow">PERMISSIONS PAR RÔLE</span>
                <h3>Chaque rôle, son espace.</h3>
                <div className="role-guide-row"><span>Principale</span><small>Accès complet + gestion des PIN</small></div>
                <div className="role-guide-row"><span>Planning</span><small>Ses RDV et créneaux uniquement</small></div>
                <div className="role-guide-row"><span>Accueil</span><small>Scan QR & pointage du jour</small></div>
                <div className="role-guide-row"><span>Clientèle</span><small>Carnet clients & visites</small></div>
                <div className="role-guide-row"><span>Catalogue</span><small>Offres, galerie et durées</small></div>
              </aside>
            </div>
          )}
        </div>
      </main>

      {/* Single thumb-reach primary action bar above bottom nav for gérante */}
      {showDashStickyCta && (
        <div className="nalia-sticky-cta-bar nalia-dash-sticky-cta" role="region" aria-label="Action principale de la gérante">
          <div className="nalia-sticky-cta-summary">
            <b className="nalia-tabular">{sortedTodayBookings.length} ticket{sortedTodayBookings.length > 1 ? "s" : ""}</b>
            <span className="nalia-tabular">{waitingToday} à accueillir</span>
          </div>
          <button type="button" className="button button-primary nalia-sticky-cta-btn" onClick={() => setScanOpen(true)}>
            <ScanLine size={17} aria-hidden="true" />
            <span>Scanner un ticket</span>
          </button>
        </div>
      )}

      {/* Exact 4-item mobile bottom nav for Principale: Dashboard · Planning · Offres · Profil */}
      <nav
        className="salon-bottom-nav"
        aria-label="Navigation espace salon"
        style={{
          gridTemplateColumns: `repeat(${bottomNavTabs.length + (hasOverflowTabs ? 1 : 0)}, minmax(0, 1fr))`,
        }}
      >
        {bottomNavTabs.map(item => {
          const Icon = item.icon;
          const active =
            tab === item.id ||
            (item.id === "profile" && (tab === "clients" || tab === "team"));
          return (
            <button
              key={item.id}
              type="button"
              className={active ? "bottom-nav-active" : ""}
              onClick={() => setTab(item.id)}
            >
              <span className="salon-nav-icon">
                <Icon size={20} aria-hidden="true" />
                {(item.id === "planning" || item.id === "checkin") && todayBookings.length > 0 && (
                  <em className="salon-nav-badge">{todayBookings.length}</em>
                )}
              </span>
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
        {hasOverflowTabs && (
          <button type="button" onClick={() => setMobileNavOpen(true)} aria-label="Plus d’options">
            <span className="salon-nav-icon"><Menu size={19} aria-hidden="true" /></span>
            <span>Menu</span>
          </button>
        )}
      </nav>

      {addBookingOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => setAddBookingOpen(false)}>
          <section className="scan-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="scan-modal-head">
              <span className="eyebrow">AJOUTER UN RDV · {formatDateFr(planningDate)}</span>
              <button type="button" onClick={() => setAddBookingOpen(false)} aria-label="Fermer"><X size={19} /></button>
            </div>
            <h3>Nouveau rendez-vous au salon</h3>
            <form className="stacked-form" onSubmit={addManualBooking} style={{ marginTop: 12 }}>
              <label>
                Prestation
                <select
                  required
                  value={manualServiceId || salon.services.find(s => s.active !== false)?.id || ""}
                  onChange={e => setManualServiceId(e.target.value)}
                >
                  {salon.services
                    .filter(s => s.active !== false)
                    .map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({formatDuration(s.duration)} · {formatMoney(s.price)})
                      </option>
                    ))}
                </select>
              </label>
              <div className="form-row">
                <label>
                  Heure
                  <select value={manualTime} onChange={e => setManualTime(e.target.value)}>
                    {DEFAULT_SLOTS.map(slot => (
                      <option key={slot} value={slot}>{slot}</option>
                    ))}
                  </select>
                </label>
                {isPrincipal && (
                  <label>
                    Gérante
                    <select value={manualStylist} onChange={e => setManualStylist(e.target.value)}>
                      <option value="any">Première disponible</option>
                      {salonManagers.map(m => (
                        <option key={m.id} value={m.name}>{m.name}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <label>
                Nom de la cliente
                <input required value={manualClientName} onChange={e => setManualClientName(e.target.value)} placeholder="Prénom et nom" />
              </label>
              <label>
                Téléphone
                <input required type="tel" value={manualClientPhone} onChange={e => setManualClientPhone(e.target.value)} placeholder="+221 77 …" />
              </label>
              {manualBookingError && <p className="nalia-error-box" role="alert">{manualBookingError}</p>}
              <button className="button button-primary button-wide nalia-touch-btn" type="submit">
                Enregistrer le RDV
              </button>
            </form>
          </section>
        </div>
      )}

      {blockRangeOpen && (
        <div className="modal-backdrop" role="presentation" onClick={() => setBlockRangeOpen(false)}>
          <section className="scan-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="scan-modal-head">
              <span className="eyebrow">BLOQUER UNE PLAGE · {formatDateFr(planningDate)}</span>
              <button type="button" onClick={() => setBlockRangeOpen(false)} aria-label="Fermer"><X size={19} /></button>
            </div>
            <h3>Rendre un créneau indisponible</h3>
            <form className="stacked-form" onSubmit={addBlockedRange} style={{ marginTop: 12 }}>
              {isPrincipal && (
                <label>
                  Concerne
                  <select value={blockManager} onChange={e => setBlockManager(e.target.value)}>
                    <option value="all">Tout le salon</option>
                    {salonManagers.map(m => (
                      <option key={m.id} value={m.name}>{m.name}</option>
                    ))}
                  </select>
                </label>
              )}
              <div className="form-row">
                <label>
                  Début
                  <input required type="time" value={blockStart} onChange={e => setBlockStart(e.target.value)} />
                </label>
                <label>
                  Fin
                  <input required type="time" value={blockEnd} onChange={e => setBlockEnd(e.target.value)} />
                </label>
              </div>
              <label>
                Motif (optionnel)
                <input value={blockReason} onChange={e => setBlockReason(e.target.value)} placeholder="Ex. Pause déjeuner, formation…" />
              </label>
              {blockError && <p className="nalia-error-box" role="alert">{blockError}</p>}
              <button className="button button-primary button-wide nalia-touch-btn" type="submit">
                Bloquer cette plage
              </button>
            </form>
          </section>
        </div>
      )}

      {effectivePlan === "free" && (
        <SubscriptionFloat
          forceVisible
          planName={PLAN_DETAILS[effectivePlan].name}
          onUpgradeClick={() => setUpgradeModalOpen(true)}
        />
      )}

      {upgradeModalOpen && (
        <UpgradePlanModal
          currentPlan={effectivePlan}
          salonName={salon.name}
          onSelectPlan={plan => {
            if (plan === "free") {
              setUpgradeModalOpen(false);
              return;
            }
            void trpcClient.salonDashboard.requestPlanActivation
              .mutate({ plan })
              .catch(() => {
                // Keep local notification fallback when offline
              });
            setData(prev => ({
              ...prev,
              salons: prev.salons.map(item =>
                item.id === salon.id ? { ...item, requestedPlan: plan } : item,
              ),
            }));
            addNotification({
              title: `Demande d’activation ${PLAN_DETAILS[plan].name}`,
              body: `Le salon ${salon.name} (${salon.code}) signale avoir effectué le paiement (${formatMoney(PLAN_DETAILS[plan].price)}${PLAN_DETAILS[plan].period}).`,
              audience: "salon",
              salonCode: salon.code,
              kind: "system",
              targetUrl: "/gestion",
            });
            setUpgradeModalOpen(false);
            showToast("Demande envoyée ! L’administrateur activera votre pack après vérification du paiement.");
          }}
          onClose={() => setUpgradeModalOpen(false)}
        />
      )}

      {profileSwitcherOpen && (
        <TeamPinModal
          managers={salonManagers}
          activeManagerId={activeManager?.id ?? ""}
          onSelect={managerId => {
            setData(prev => ({ ...prev, activeManagerId: managerId }));
            setProfileSwitcherOpen(false);
            const target = salonManagers.find(m => m.id === managerId);
            if (target) showToast(`Session ouverte : ${target.name} (${target.role})`);
          }}
          onClose={() => setProfileSwitcherOpen(false)}
        />
      )}

      {resetPinTarget && (
        <div className="modal-backdrop" role="presentation" onClick={() => setResetPinTarget(null)}>
          <section className="scan-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="scan-modal-head">
              <span className="eyebrow">MODIFIER LE PIN</span>
              <button type="button" onClick={() => setResetPinTarget(null)} aria-label="Fermer"><X size={19} /></button>
            </div>
            <h3>Nouveau PIN pour {resetPinTarget.name}</h3>
            <p className="small-muted">Le code PIN est haché avant enregistrement.</p>
            <form className="stacked-form" onSubmit={saveResetPin} style={{ marginTop: 12 }}>
              <label>
                Nouveau code PIN (6 chiffres)
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  pattern="\d{6}"
                  minLength={6}
                  maxLength={6}
                  placeholder="••••••"
                  className="otp-digit-input"
                  value={resetPinValue}
                  onChange={e => setResetPinValue(e.target.value.replace(/\D/g, "").slice(0, 6))}
                />
              </label>
              <button className="button button-primary button-wide" type="submit">Enregistrer le PIN</button>
            </form>
          </section>
        </div>
      )}

      {scanOpen && canScan && (
        <QrScannerModal
          title="Scanner un ticket client"
          subtitle="Scannez le QR code du ticket présenté par la cliente ou saisissez sa référence."
          placeholder="Ex. NL-82K4"
          onDetected={handleScanDetected}
          onClose={() => setScanOpen(false)}
        />
      )}

      {scanResult && (
        <div className="modal-backdrop" role="presentation" onClick={() => setScanResult(null)}>
          <section className="scan-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="scan-modal-head">
              <span className="eyebrow">VÉRIFICATION DU TICKET</span>
              <button type="button" onClick={() => setScanResult(null)} aria-label="Fermer"><X size={19} /></button>
            </div>
            {scanResult.booking ? (
              <>
                <div className={`scan-result ${scanResult.booking.status === "confirmed" ? "scan-valid" : "scan-invalid"}`}>
                  <span className="scan-result-icon">{scanResult.booking.status === "confirmed" ? <Check size={17} /> : <X size={17} />}</span>
                  <div>
                    <b>{scanResult.booking.clientName} · {scanResult.booking.serviceName}</b>
                    <small>{scanResult.booking.time} · {formatDate(scanResult.booking.date)} · {scanResult.booking.stylist}</small>
                    <small>{scanResult.booking.status === "confirmed" ? "Ticket valide !" : "Ce ticket a déjà été pointé ou annulé."}</small>
                  </div>
                </div>
                {scanResult.booking.status === "confirmed" && (
                  <button type="button" className="button button-primary button-wide" onClick={() => confirmCheckIn(scanResult.booking!.id)}>
                    Confirmer l’arrivée <Check size={16} />
                  </button>
                )}
              </>
            ) : (
              <div className="scan-result scan-invalid">
                <span className="scan-result-icon"><X size={17} /></span>
                <div><b>Ticket introuvable</b><small>Référence lue : {scanResult.raw}</small></div>
              </div>
            )}
          </section>
        </div>
      )}

      {qrModalOpen && isPrincipal && <SalonQrShareModal salon={salon} onClose={() => setQrModalOpen(false)} />}
      {toastMsg && <div className="copy-notice"><Check size={14} /> {toastMsg}</div>}
    </div>
    {isSubscriptionExpired && (
      <ExpiredDashboardOverlay
        salonName={salon.name}
        salonCode={salon.code}
        currentPlan={effectivePlan}
        requestedPlan={salon.requestedPlan}
        expiredAt={salon.subscriptionExpiresAt || subscriptionState.subscriptionExpiresAt}
        onRequestRenewal={handleRequestRenewal}
        onLogout={handleSalonLogout}
      />
    )}
    </div>
  );
}

function ExpiredDashboardOverlay({
  salonName,
  salonCode,
  currentPlan,
  requestedPlan,
  expiredAt,
  onRequestRenewal,
  onLogout,
}: {
  salonName: string;
  salonCode: string;
  currentPlan: SalonPlan;
  requestedPlan?: SalonPlan;
  expiredAt: string | null;
  onRequestRenewal: (plan: "monthly" | "annual") => Promise<void>;
  onLogout: () => void;
}) {
  const [chosen, setChosen] = useState<"monthly" | "annual">(
    currentPlan === "annual" || requestedPlan === "annual" ? "annual" : "monthly",
  );
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = PLAN_DETAILS[chosen];

  return (
    <div className="salon-expired-overlay" role="dialog" aria-modal="true" aria-labelledby="expired-title">
      <section className="salon-expired-card">
        <span className="salon-expired-icon" aria-hidden="true">
          <Lock size={24} />
        </span>
        <span className="eyebrow">Abonnement expiré</span>
        <h2 id="expired-title">Votre espace est en pause.</h2>
        <p className="panel-subtitle">
          Le {currentPlan === "free" ? "mois d’essai gratuit" : `pack ${PLAN_DETAILS[currentPlan].name}`} de <b>{salonName}</b> ({salonCode}) a expiré
          {expiredAt ? ` le ${formatSubscriptionDateFr(expiredAt)}` : ""}. Vos clientes peuvent toujours voir votre salon, mais les réservations sont suspendues jusqu’au renouvellement.
        </p>

        <div className="salon-expired-plans" role="radiogroup" aria-label="Choisir un pack de renouvellement">
          {(["monthly", "annual"] as const).map(planId => {
            const p = PLAN_DETAILS[planId];
            return (
              <button
                key={planId}
                type="button"
                className={`salon-expired-plan-btn ${chosen === planId ? "is-selected" : ""}`}
                aria-pressed={chosen === planId}
                onClick={() => {
                  setChosen(planId);
                  setSent(false);
                }}
              >
                <b>{p.name}</b>
                <span className="nalia-tabular">{formatMoney(p.price)}{p.period}</span>
              </button>
            );
          })}
        </div>

        <div className="salon-expired-actions">
          {active.paymentUrl && (
            <a
              href={active.paymentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="button button-primary button-wide"
            >
              Payer {formatMoney(active.price)} via SasPay
              <ExternalLink size={16} aria-hidden="true" />
            </a>
          )}
          <button
            type="button"
            className="button button-secondary button-wide"
            disabled={busy || sent}
            onClick={async () => {
              setBusy(true);
              await onRequestRenewal(chosen);
              setBusy(false);
              setSent(true);
            }}
          >
            {sent ? (
              <>
                <Check size={16} aria-hidden="true" /> Demande envoyée — en attente de validation
              </>
            ) : busy ? (
              "Envoi en cours…"
            ) : (
              <>
                J’ai payé — demander la réactivation <ArrowRight size={16} aria-hidden="true" />
              </>
            )}
          </button>
        </div>

        <div className="salon-expired-footer">
          <Link href="/bienvenue">Changer de profil</Link>
          <button type="button" onClick={onLogout}>
            <LogOut size={14} aria-hidden="true" /> Déconnexion
          </button>
        </div>
      </section>
    </div>
  );
}

function UpgradePlanModal({
  currentPlan,
  salonName,
  onSelectPlan,
  onClose,
}: {
  currentPlan: SalonPlan;
  salonName: string;
  onSelectPlan: (plan: SalonPlan) => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<SalonPlan>(currentPlan === "free" ? "monthly" : currentPlan);
  const plans: SalonPlan[] = ["monthly", "annual"];

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="scan-modal upgrade-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="scan-modal-head">
          <span className="eyebrow">ABONNEMENT SALON</span>
          <button type="button" onClick={onClose} aria-label="Fermer"><X size={19} /></button>
        </div>
        <h3>Activer votre pack pour {salonName}</h3>
        <p className="small-muted">
          Votre adhésion est déjà validée avec 1 mois gratuit d’essai. Sélectionnez un pack payant pour que l’administrateur l’active après vérification du paiement.
        </p>

        <div className="upgrade-plan-list">
          {plans.map(planId => {
            const detail = PLAN_DETAILS[planId];
            const isSelected = chosen === planId;
            return (
              <button
                key={planId}
                type="button"
                className={`upgrade-plan-option ${isSelected ? "upgrade-plan-selected" : ""}`}
                onClick={() => setChosen(planId)}
              >
                <div>
                  <strong>{detail.name} {detail.badge ? `· ${detail.badge}` : ""}</strong>
                  <small>{formatClientLimit(planId)} · {detail.managerLimit} gérantes</small>
                </div>
                <span className="upgrade-plan-price">
                  {formatMoney(detail.price)}<small>{detail.period}</small>
                </span>
              </button>
            );
          })}
        </div>

        {chosen !== "free" && (
          <div className="upgrade-pay-methods">
            <span className="eyebrow">PAIEMENT SÉCURISÉ SASPAY</span>
            <p className="small-muted" style={{ margin: "6px 0 12px" }}>
              Réglez votre formule <b>{PLAN_DETAILS[chosen].name} ({formatMoney(PLAN_DETAILS[chosen].price)}{PLAN_DETAILS[chosen].period})</b> via
              Wave, Orange Money ou carte bancaire sur le lien officiel SasPay.
            </p>
            {PLAN_DETAILS[chosen].paymentUrl && (
              <a
                href={PLAN_DETAILS[chosen].paymentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="button button-primary button-wide nalia-touch-btn"
              >
                <ExternalLink size={15} aria-hidden="true" /> Payer {formatMoney(PLAN_DETAILS[chosen].price)} avec SasPay
              </a>
            )}
            <small className="small-muted" style={{ display: "block", marginTop: 10 }}>
              Une fois le paiement effectué, cliquez ci-dessous pour notifier l’administrateur et activer votre pack.
            </small>
          </div>
        )}

        <div className="pin-modal-actions">
          <button type="button" className="button button-secondary" onClick={onClose}>Plus tard</button>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => onSelectPlan(chosen)}
          >
            <Crown size={15} /> J’ai payé — demander l’activation
          </button>
        </div>
      </section>
    </div>
  );
}

function TeamPinModal({
  managers,
  activeManagerId,
  onSelect,
  onClose,
}: {
  managers: Manager[];
  activeManagerId: string;
  onSelect: (managerId: string) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<Manager | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);

  const isLocked = Date.now() < lockedUntil;

  const submitPin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    if (Date.now() < lockedUntil) {
      setError("Trop d’essais. Patientez quelques secondes.");
      return;
    }
    if (!selected.pinHash) {
      onSelect(selected.id);
      return;
    }
    const ok = await verifyPin(pin, selected.pinHash);
    if (!ok) {
      const nextAttempts = attempts + 1;
      setAttempts(nextAttempts);
      setPin("");
      if (nextAttempts >= 5) {
        setLockedUntil(Date.now() + 60_000);
        setAttempts(0);
        setError("Profil verrouillé pendant 60 secondes après 5 erreurs.");
      } else {
        setError(`Code PIN incorrect (${5 - nextAttempts} essai${5 - nextAttempts > 1 ? "s" : ""} restant${5 - nextAttempts > 1 ? "s" : ""}).`);
      }
      return;
    }
    setAttempts(0);
    setError("");
    onSelect(selected.id);
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="scan-modal pin-switcher-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="scan-modal-head">
          <span className="eyebrow">ACCÈS ÉQUIPE PAR PIN</span>
          <button type="button" onClick={onClose} aria-label="Fermer"><X size={19} /></button>
        </div>

        {!selected ? (
          <>
            <h3>Choisissez votre profil</h3>
            <p className="small-muted">Chaque membre ouvre uniquement l’interface dédiée à son rôle.</p>
            <div className="pin-profile-grid">
              {managers.map(m => (
                <button
                  key={m.id}
                  type="button"
                  className={`pin-profile-card ${m.id === activeManagerId ? "pin-profile-active" : ""}`}
                  onClick={() => { setSelected(m); setPin(""); setError(""); }}
                >
                  <span className={`manager-avatar ${m.role === "Principale" ? "principal-avatar" : ""}`}>
                    {m.name.split(" ").map(n => n[0]).join("").slice(0, 2)}
                  </span>
                  <b>{m.name}</b>
                  <span className={`role-pill role-${m.role.toLowerCase()}`}>{m.role}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <form className="stacked-form" onSubmit={submitPin}>
            <div className="pin-selected-head">
              <span className={`manager-avatar ${selected.role === "Principale" ? "principal-avatar" : ""}`}>
                {selected.name.split(" ").map(n => n[0]).join("").slice(0, 2)}
              </span>
              <div>
                <b>{selected.name}</b>
                <small>{selected.role}</small>
              </div>
            </div>

            {selected.pinHash ? (
              <label>
                Entrez votre code PIN
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••"
                  className="otp-digit-input"
                  value={pin}
                  disabled={isLocked}
                  onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  autoFocus
                />
              </label>
            ) : (
              <p className="small-muted">Aucun PIN n’est encore défini pour ce profil. Demandez à la Principale d’en configurer un.</p>
            )}

            {error && <p className="form-message" role="alert">{error}</p>}

            <div className="pin-modal-actions">
              <button type="button" className="button button-secondary" onClick={() => setSelected(null)}>Retour</button>
              <button type="submit" className="button button-primary" disabled={isLocked || (Boolean(selected.pinHash) && pin.length < 4)}>
                Déverrouiller
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function StatCard({ label, value, note, icon: Icon, tone }: { label: string; value: string; note: string; icon: typeof CalendarDays; tone: string }) {
  return (
    <div className="stat-card">
      <span className={`stat-icon ${tone}`}><Icon size={17} /></span>
      <span className="stat-label">{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

function GalleryManager({
  salon,
  setData,
}: {
  salon: Salon;
  setData: (updater: DemoData | ((prev: DemoData) => DemoData)) => void;
}) {
  const [categoryName, setCategoryName] = useState("");
  const [serviceType, setServiceType] = useState<ServiceCategory>("coiffure");
  const [durationMode, setDurationMode] = useState<"linked" | "custom">("linked");
  const [linkedServiceId, setLinkedServiceId] = useState<string>(salon.services[0]?.id ?? "");
  const [photoTitle, setPhotoTitle] = useState("");
  const [photoCategory, setPhotoCategory] = useState(salon.portfolioCategories[0] ?? "Tresses");
  const [photoDuration, setPhotoDuration] = useState("90");
  const [activeCategory, setActiveCategory] = useState("Toutes");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const categories = salon.portfolioCategories;
  const visiblePhotos = activeCategory === "Toutes"
    ? salon.portfolioPhotos
    : salon.portfolioPhotos.filter(photo => photo.category === activeCategory);

  const selectedService = salon.services.find(s => s.id === linkedServiceId);

  const addCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = categoryName.trim().replace(/\s+/g, " ");
    if (!value) return;
    if (categories.some(item => item.toLocaleLowerCase("fr") === value.toLocaleLowerCase("fr"))) {
      setMessage("Cette catégorie existe déjà.");
      return;
    }
    const nextCategories = [...categories, value];
    if (salon.dbId) {
      try {
        await trpcClient.salonDashboard.setPortfolioCategories.mutate({
          salonId: salon.dbId,
          categories: nextCategories,
        });
      } catch {
        setMessage("Impossible d’enregistrer cette catégorie sur le serveur.");
        return;
      }
    }
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id ? { ...item, portfolioCategories: nextCategories } : item,
      ),
    }));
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
    if (salon.portfolioPhotos.length >= MAX_GALLERY_PHOTOS) {
      setMessage(`Limite de ${MAX_GALLERY_PHOTOS} photos atteinte.`);
      return;
    }

    const useLinked = durationMode === "linked" && Boolean(selectedService);
    const effectiveType: ServiceCategory = useLinked ? selectedService!.category : serviceType;
    const effectiveDuration = useLinked ? selectedService!.duration : Math.max(15, Number(photoDuration) || 60);
    const effectiveTitle = photoTitle.trim() || (useLinked ? selectedService!.name : file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "));
    const category = photoCategory || (effectiveType === "maquillage" ? "Maquillage" : "Coiffure");

    setBusy(true);
    try {
      const imageUrl = await compressImage(file);
      let photoId = `photo-${makeId().toLowerCase()}`;
      const nextCategories = salon.portfolioCategories.includes(category)
        ? salon.portfolioCategories
        : [...salon.portfolioCategories, category];
      if (salon.dbId) {
        if (!salon.portfolioCategories.includes(category)) {
          await trpcClient.salonDashboard.setPortfolioCategories
            .mutate({ salonId: salon.dbId, categories: nextCategories })
            .catch(() => undefined);
        }
        const saved = await trpcClient.salonDashboard.addPortfolioPhoto.mutate({
          salonId: salon.dbId,
          id: photoId,
          title: effectiveTitle,
          category,
          serviceType: effectiveType,
          linkedServiceId: useLinked && /^\d+$/.test(selectedService!.id) ? Number(selectedService!.id) : null,
          imageUrl,
          durationMinutes: effectiveDuration,
        });
        photoId = saved.id;
      }
      const photo = {
        id: photoId,
        title: effectiveTitle,
        category,
        serviceType: effectiveType,
        linkedServiceId: useLinked ? selectedService!.id : undefined,
        imageUrl,
        durationMinutes: effectiveDuration,
      };
      setData(prev => ({
        ...prev,
        salons: prev.salons.map(item =>
          item.id === salon.id
            ? {
                ...item,
                portfolioCategories: item.portfolioCategories.includes(category) ? item.portfolioCategories : [...item.portfolioCategories, category],
                portfolioPhotos: [...item.portfolioPhotos, photo],
              }
            : item,
        ),
      }));
      setPhotoTitle("");
      setActiveCategory(category);
      setMessage(`« ${effectiveTitle} » (${effectiveType === "maquillage" ? "Maquillage" : "Coiffure"} · ${formatDuration(effectiveDuration)}) ajoutée.`);
    } catch {
      setMessage("Impossible d’enregistrer cette image sur le serveur.");
    } finally {
      setBusy(false);
    }
  };

  const updatePhotoDuration = (photoId: string, durationMinutes: number) => {
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id
          ? {
              ...item,
              portfolioPhotos: item.portfolioPhotos.map(p => (p.id === photoId ? { ...p, durationMinutes } : p)),
            }
          : item,
      ),
    }));
    if (salon.dbId) {
      void trpcClient.salonDashboard.updatePortfolioPhotoDuration
        .mutate({ salonId: salon.dbId, photoId, durationMinutes })
        .catch(() => setMessage("Impossible de mettre à jour la durée sur le serveur."));
    }
  };

  const removePhoto = async (id: string) => {
    if (salon.dbId) {
      try {
        await trpcClient.salonDashboard.deletePortfolioPhoto.mutate({
          salonId: salon.dbId,
          photoId: id,
        });
      } catch {
        setMessage("Impossible de supprimer cette photo sur le serveur.");
        return;
      }
    }
    setData(prev => ({
      ...prev,
      salons: prev.salons.map(item =>
        item.id === salon.id ? { ...item, portfolioPhotos: item.portfolioPhotos.filter(photo => photo.id !== id) } : item,
      ),
    }));
  };

  return (
    <section className="panel gallery-manager-panel">
      <div className="panel-heading">
        <div><span className="eyebrow">COIFFURE & MAQUILLAGE</span><h2>Galerie liée aux prestations & durées</h2></div>
        <span className="small-muted">{salon.portfolioPhotos.length} / {MAX_GALLERY_PHOTOS} photos</span>
      </div>
      <p className="gallery-manager-intro">
        Importez la photo correspondant exactement à la coiffure ou au maquillage. Choisissez soit une prestation existante (durée et tarif hérités), soit une durée libre.
      </p>

      <div className="gallery-tools">
        <form className="gallery-category-form" onSubmit={addCategory}>
          <label htmlFor="new-hairstyle-category">Créer une catégorie</label>
          <div>
            <input id="new-hairstyle-category" value={categoryName} onChange={e => setCategoryName(e.target.value)} placeholder="Ex. Knotless, Mariée…" maxLength={40} />
            <button className="button button-secondary button-small" type="submit"><Plus size={14} /> Ajouter</button>
          </div>
        </form>

        <div className="gallery-mode-toggle" role="tablist" aria-label="Mode de durée">
          <button
            type="button"
            className={durationMode === "linked" ? "auth-tab-active" : ""}
            onClick={() => setDurationMode("linked")}
          >
            <Link2 size={14} /> Lier à une prestation
          </button>
          <button
            type="button"
            className={durationMode === "custom" ? "auth-tab-active" : ""}
            onClick={() => setDurationMode("custom")}
          >
            <Clock3 size={14} /> Durée libre
          </button>
        </div>

        <div className="gallery-upload-form gallery-upload-form-duration">
          {durationMode === "linked" ? (
            <div>
              <label htmlFor="linked-service">Prestation liée</label>
              <select id="linked-service" value={linkedServiceId} onChange={e => setLinkedServiceId(e.target.value)}>
                {salon.services.length === 0 ? (
                  <option value="">Aucune prestation</option>
                ) : (
                  salon.services.map(srv => (
                    <option key={srv.id} value={srv.id}>
                      {srv.name} ({srv.category === "maquillage" ? "Maquillage" : "Coiffure"} · {formatDuration(srv.duration)})
                    </option>
                  ))
                )}
              </select>
            </div>
          ) : (
            <>
              <div>
                <label htmlFor="gallery-service-type">Type</label>
                <select id="gallery-service-type" value={serviceType} onChange={e => setServiceType(e.target.value as ServiceCategory)}>
                  <option value="coiffure">Coiffure</option>
                  <option value="maquillage">Maquillage</option>
                </select>
              </div>
              <div>
                <label htmlFor="hairstyle-duration">Durée</label>
                <select id="hairstyle-duration" value={photoDuration} onChange={e => setPhotoDuration(e.target.value)}>
                  {[30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map(min => (
                    <option key={min} value={min}>{formatDuration(min)}</option>
                  ))}
                </select>
              </div>
            </>
          )}
          <div>
            <label htmlFor="hairstyle-title">Titre du modèle</label>
            <input id="hairstyle-title" value={photoTitle} onChange={e => setPhotoTitle(e.target.value)} placeholder={durationMode === "linked" && selectedService ? selectedService.name : "Nom du modèle"} maxLength={60} />
          </div>
          <div>
            <label htmlFor="hairstyle-category">Catégorie</label>
            <select id="hairstyle-category" value={photoCategory} onChange={e => setPhotoCategory(e.target.value)}>
              {categories.map(category => <option key={category} value={category}>{category}</option>)}
            </select>
          </div>
          <label className={`button button-primary gallery-upload-btn-inline ${busy ? "upload-disabled" : ""}`} htmlFor="hairstyle-file">
            <Upload size={15} /> {busy ? "Import…" : "Importer photo"}
            <input id="hairstyle-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} disabled={busy} />
          </label>
        </div>
      </div>

      {message && <p className="gallery-feedback" role="status">{message}</p>}

      <div className="gallery-admin-filters">
        <button className={activeCategory === "Toutes" ? "gallery-filter-active" : ""} onClick={() => setActiveCategory("Toutes")}>
          Toutes <span>{salon.portfolioPhotos.length}</span>
        </button>
        {categories.map(category => (
          <button key={category} className={activeCategory === category ? "gallery-filter-active" : ""} onClick={() => setActiveCategory(category)}>
            {category} <span>{salon.portfolioPhotos.filter(p => p.category === category).length}</span>
          </button>
        ))}
      </div>

      {visiblePhotos.length ? (
        <div className="gallery-admin-grid">
          {visiblePhotos.map(photo => {
            const linked = photo.linkedServiceId ? salon.services.find(s => s.id === photo.linkedServiceId) : undefined;
            return (
              <article className="gallery-admin-card" key={photo.id}>
                <img src={photo.imageUrl} alt={photo.title} loading="lazy" />
                <div className="gallery-admin-card-copy">
                  <div>
                    <span className="gallery-type-chip">
                      {photo.serviceType === "maquillage" ? "Maquillage" : "Coiffure"} · {linked ? "Liée" : "Libre"}
                    </span>
                    <b>{photo.title}</b>
                    <small>{photo.category}{linked ? ` · ${formatMoney(linked.price)}` : ""}</small>
                    <select
                      className="mini-duration-select"
                      aria-label={`Durée pour ${photo.title}`}
                      value={linked?.duration ?? photo.durationMinutes}
                      disabled={Boolean(linked)}
                      onChange={e => updatePhotoDuration(photo.id, Number(e.target.value))}
                    >
                      {[30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map(min => (
                        <option key={min} value={min}>{formatDuration(min)}</option>
                      ))}
                    </select>
                  </div>
                  <button className="remove-photo" onClick={() => removePhoto(photo.id)} aria-label={`Retirer ${photo.title}`}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="gallery-empty"><ImageIcon size={21} /><b>Aucune photo publiée</b><span>Ajoutez une image de coiffure ou maquillage avec sa durée.</span></div>
      )}
    </section>
  );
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
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Lecture impossible"));
    reader.onerror = () => reject(reader.error ?? new Error("Lecture impossible"));
    reader.readAsDataURL(blob);
  });
}

async function compressLogo(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const size = 256;
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = Math.max(0, Math.round((bitmap.width - side) / 2));
  const sy = Math.max(0, Math.round((bitmap.height - side) / 2));
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Canvas indisponible");
  }
  context.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.85));
  if (!blob) throw new Error("Compression impossible");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Lecture impossible")));
    reader.onerror = () => reject(reader.error ?? new Error("Lecture impossible"));
    reader.readAsDataURL(blob);
  });
}

