export const DAKAR_TIME_ZONE = "Africa/Dakar";

const moneyFormatter = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 0,
});

const datePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: DAKAR_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timePartsFormatter = new Intl.DateTimeFormat("fr-FR", {
  timeZone: DAKAR_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const weekdayNumberFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: DAKAR_TIME_ZONE,
  weekday: "short",
});

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Format an amount in West African CFA franc: e.g. "4 900 FCFA".
 * Uses non-breaking spaces so amounts never split across lines on 360px screens.
 */
export function formatMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${moneyFormatter.format(safe).replace(/\u202f/g, "\u00a0")}\u00a0FCFA`;
}

/**
 * Returns today's date as YYYY-MM-DD in Africa/Dakar timezone.
 */
export function getDakarTodayIso(reference: Date = new Date()): string {
  return datePartsFormatter.format(reference);
}

/**
 * Returns current time as minutes since midnight (0..1439) in Africa/Dakar timezone.
 */
export function getDakarNowMinutes(reference: Date = new Date()): number {
  const parts = timePartsFormatter.formatToParts(reference);
  const hour = Number(parts.find(p => p.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find(p => p.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}

/**
 * Shift a YYYY-MM-DD calendar date by a number of days cleanly without DST drift.
 */
export function addDaysToIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return getDakarTodayIso();
  base.setUTCDate(base.getUTCDate() + days);
  return datePartsFormatter.format(base);
}

/**
 * Get the day-of-week index (0 = Dimanche ... 6 = Samedi) for a YYYY-MM-DD date in Africa/Dakar.
 */
export function getDakarDayOfWeek(isoDate: string): number {
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return 0;
  const short = weekdayNumberFormatter.format(parsed);
  return WEEKDAY_MAP[short] ?? 0;
}

/**
 * Format a YYYY-MM-DD date in French using Africa/Dakar timezone.
 */
export function formatDateFr(
  value: string,
  options: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" },
): string {
  const dateObj = value.includes("T") ? new Date(value) : new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(dateObj.getTime())) return value;
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone: DAKAR_TIME_ZONE,
    ...options,
  }).format(dateObj);
}

/**
 * Format a timestamp or HH:mm string as HH:mm in Africa/Dakar timezone.
 */
export function formatTimeFr(value: string): string {
  if (/^\d{2}:\d{2}$/.test(value)) return value;
  const dateObj = new Date(value);
  if (Number.isNaN(dateObj.getTime())) return value;
  return timePartsFormatter.format(dateObj).replace("24:", "00:");
}

/**
 * Format a duration in minutes: "45 min", "1 h", "1 h 30".
 */
export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe}\u00a0min`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h}\u00a0h` : `${h}\u00a0h\u00a0${m.toString().padStart(2, "0")}`;
}

/**
 * Compute end time HH:mm from a start HH:mm and duration in minutes.
 */
export function formatEndTime(startHHmm: string, durationMinutes: number): string {
  if (!/^\d{2}:\d{2}$/.test(startHHmm)) return "";
  const [h, m] = startHHmm.split(":").map(Number);
  const total = ((h * 60 + m + Math.max(0, Math.round(durationMinutes))) % 1440 + 1440) % 1440;
  const endH = Math.floor(total / 60);
  const endM = total % 60;
  return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
}

/**
 * Build upcoming selectable calendar days anchored in Africa/Dakar.
 */
export function getUpcomingDakarDays(count = 7) {
  const todayIso = getDakarTodayIso();
  const tomorrowIso = addDaysToIso(todayIso, 1);

  return Array.from({ length: count }, (_, index) => {
    const iso = addDaysToIso(todayIso, index);
    const parsed = new Date(`${iso}T12:00:00Z`);
    const weekday = new Intl.DateTimeFormat("fr-FR", {
      timeZone: DAKAR_TIME_ZONE,
      weekday: "short",
    })
      .format(parsed)
      .replace(".", "");
    const month = new Intl.DateTimeFormat("fr-FR", {
      timeZone: DAKAR_TIME_ZONE,
      month: "short",
    })
      .format(parsed)
      .replace(".", "");
    const number = Number(
      new Intl.DateTimeFormat("fr-FR", {
        timeZone: DAKAR_TIME_ZONE,
        day: "numeric",
      }).format(parsed),
    );
    return {
      date: iso,
      dayOfWeek: getDakarDayOfWeek(iso),
      weekday,
      number,
      month,
      isToday: iso === todayIso,
      isTomorrow: iso === tomorrowIso,
    };
  });
}

/**
 * Convert HH:mm string to minutes since midnight.
 */
export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
