import { DEFAULT_SLOTS, type BlockedRange, type Booking, type Manager, type Salon } from "./demoStore";
import {
  formatDateFr,
  getDakarDayOfWeek,
  getDakarNowMinutes,
  getDakarTodayIso,
  getUpcomingDakarDays,
  hhmmToMinutes,
} from "./locale";

export function isTimeOverlapping(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && endA > startB;
}

export function isBlockedByManualRange(params: {
  salonCode: string;
  date: string;
  startMin: number;
  endMin: number;
  managerName: string;
  blockedRanges: BlockedRange[];
}): boolean {
  const { salonCode, date, startMin, endMin, managerName, blockedRanges } = params;
  return blockedRanges.some(range => {
    if (range.salonCode.toUpperCase() !== salonCode.toUpperCase()) return false;
    if (range.date !== date) return false;
    const applies = range.managerName === "all" || range.managerName === managerName;
    if (!applies) return false;
    return isTimeOverlapping(startMin, endMin, hhmmToMinutes(range.startTime), hhmmToMinutes(range.endTime));
  });
}

export function getCandidateSlotsForDay(
  salonManagers: Manager[],
  selectedStylist: string,
  dayOfWeek: number,
): string[] {
  const activeManagers =
    selectedStylist === "any"
      ? salonManagers.filter(m => m.availableDays.includes(dayOfWeek))
      : salonManagers.filter(m => m.name === selectedStylist && m.availableDays.includes(dayOfWeek));

  if (activeManagers.length === 0) {
    return selectedStylist === "any" ? DEFAULT_SLOTS : [];
  }
  const slotSet = new Set<string>();
  activeManagers.forEach(m => m.availableSlots.forEach(slot => slotSet.add(slot)));
  return Array.from(slotSet).sort();
}

export function isSlotBlocked(params: {
  slot: string;
  duration: number;
  date: string;
  selectedStylist: string;
  salonCode: string;
  salonManagers: Manager[];
  bookingsForDate: Booking[];
  blockedRanges: BlockedRange[];
  excludeBookingId?: string;
}): boolean {
  const {
    slot,
    duration,
    date,
    selectedStylist,
    salonCode,
    salonManagers,
    bookingsForDate,
    blockedRanges,
    excludeBookingId,
  } = params;

  const startMin = hhmmToMinutes(slot);
  const endMin = startMin + Math.max(15, duration);
  const todayDakar = getDakarTodayIso();

  if (date < todayDakar) return true;
  if (date === todayDakar && startMin <= getDakarNowMinutes()) return true;

  const activeBookings = bookingsForDate.filter(
    b => b.status !== "cancelled" && (!excludeBookingId || b.id !== excludeBookingId),
  );

  const dayOfWeek = getDakarDayOfWeek(date);
  const targets =
    selectedStylist === "any"
      ? salonManagers.filter(m => m.availableDays.includes(dayOfWeek) && m.availableSlots.includes(slot))
      : salonManagers.filter(m => m.name === selectedStylist);

  if (targets.length === 0) {
    const blocked = isBlockedByManualRange({
      salonCode,
      date,
      startMin,
      endMin,
      managerName: selectedStylist === "any" ? "all" : selectedStylist,
      blockedRanges,
    });
    if (blocked) return true;
    return activeBookings.some(b => {
      const bs = hhmmToMinutes(b.time);
      return isTimeOverlapping(startMin, endMin, bs, bs + b.duration);
    });
  }

  return targets.every(manager => {
    const manualBlock = isBlockedByManualRange({
      salonCode,
      date,
      startMin,
      endMin,
      managerName: manager.name,
      blockedRanges,
    });
    if (manualBlock) return true;
    return activeBookings.some(b => {
      const sameManager = b.staffId ? b.staffId === manager.id : b.stylist === manager.name;
      if (!sameManager) return false;
      const bs = hhmmToMinutes(b.time);
      return isTimeOverlapping(startMin, endMin, bs, bs + b.duration);
    });
  });
}

export function findFirstFreeManager(params: {
  slot: string;
  duration: number;
  date: string;
  salonCode: string;
  salonManagers: Manager[];
  bookingsForDate: Booking[];
  blockedRanges: BlockedRange[];
  excludeBookingId?: string;
}): string {
  const { slot, duration, date, salonCode, salonManagers, bookingsForDate, blockedRanges, excludeBookingId } = params;
  const startMin = hhmmToMinutes(slot);
  const endMin = startMin + Math.max(15, duration);
  const dayOfWeek = getDakarDayOfWeek(date);
  const activeBookings = bookingsForDate.filter(
    b => b.status !== "cancelled" && (!excludeBookingId || b.id !== excludeBookingId),
  );

  const free = salonManagers.find(m => {
    if (!m.availableDays.includes(dayOfWeek) || !m.availableSlots.includes(slot)) return false;
    if (isBlockedByManualRange({ salonCode, date, startMin, endMin, managerName: m.name, blockedRanges })) {
      return false;
    }
    return !activeBookings.some(b => {
      const sameManager = b.staffId ? b.staffId === m.id : b.stylist === m.name;
      if (!sameManager) return false;
      const bs = hhmmToMinutes(b.time);
      return isTimeOverlapping(startMin, endMin, bs, bs + b.duration);
    });
  });

  return free?.name ?? salonManagers[0]?.name ?? "Équipe principale";
}

export function getNextAvailableSlot(params: {
  salon: Salon;
  managers: Manager[];
  bookings: Booking[];
  blockedRanges: BlockedRange[];
  daysToLookAhead?: number;
}): { date: string; time: string; label: string } | null {
  const { salon, managers, bookings, blockedRanges, daysToLookAhead = 7 } = params;
  const activeServices = salon.services.filter(s => s.active !== false);
  const minDuration = activeServices.length
    ? Math.min(...activeServices.map(s => s.duration))
    : 45;
  const salonManagers = managers.filter(m => m.salonCode.toUpperCase() === salon.code.toUpperCase());
  const days = getUpcomingDakarDays(daysToLookAhead);

  for (const day of days) {
    const candidates = getCandidateSlotsForDay(salonManagers, "any", day.dayOfWeek);
    const bookingsForDate = bookings.filter(
      b => b.salonCode.toUpperCase() === salon.code.toUpperCase() && b.date === day.date && b.status !== "cancelled",
    );
    for (const slot of candidates) {
      const blocked = isSlotBlocked({
        slot,
        duration: minDuration,
        date: day.date,
        selectedStylist: "any",
        salonCode: salon.code,
        salonManagers,
        bookingsForDate,
        blockedRanges,
      });
      if (!blocked) {
        const prefix = day.isToday
          ? "Auj."
          : day.isTomorrow
            ? "Dem."
            : formatDateFr(day.date, { weekday: "short", day: "numeric", month: "short" });
        return { date: day.date, time: slot, label: `${prefix} à ${slot}` };
      }
    }
  }
  return null;
}
