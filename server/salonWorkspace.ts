import crypto from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  salonBlockedRanges,
  salonPortfolioPhotos,
  salons,
  salonStaff,
  services,
} from "../drizzle/schema";
import { getDb, safeDbErrorCode } from "./db";

export type ServiceCategory = "coiffure" | "maquillage";
export type StaffRole = "Planning" | "Accueil" | "Clientèle" | "Catalogue";

export type WorkspacePortfolioPhoto = {
  id: string;
  title: string;
  category: string;
  serviceType: ServiceCategory;
  linkedServiceId?: string;
  imageUrl: string;
  durationMinutes: number;
};

export type PublicStaffMember = {
  id: string;
  name: string;
  role: StaffRole;
  availableDays: number[];
  availableSlots: string[];
};

export type PrivateStaffMember = PublicStaffMember & {
  email: string;
  phone: string;
  pinHash?: string;
};

export type WorkspaceBlockedRange = {
  id: string;
  managerName: string;
  date: string;
  startTime: string;
  endTime: string;
  reason?: string;
};

export type SalonWorkspaceBundle = {
  logoUrl?: string;
  portfolioCategories: string[];
  portfolioPhotos: WorkspacePortfolioPhoto[];
  staff: PrivateStaffMember[];
  blockedRanges: WorkspaceBlockedRange[];
};

export const MAX_IMAGE_URL_LENGTH = 700_000;
const DEFAULT_DAYS = [1, 2, 3, 4, 5, 6];
const DEFAULT_SLOTS = ["09:00", "09:45", "10:30", "11:15", "13:00", "14:30"];
const VALID_ROLES = new Set<StaffRole>(["Planning", "Accueil", "Clientèle", "Catalogue"]);

export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LENGTH) return null;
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
    return null;
  }
  return null;
}

export function parseJsonStringArray(raw: string | null | undefined, fallback: string[] = []): string[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return fallback;
    return parsed
      .filter((item): item is string => typeof item === "string")
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 60);
  } catch {
    return fallback;
  }
}

export function parseJsonDays(raw: string | null | undefined): number[] {
  if (!raw) return [...DEFAULT_DAYS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_DAYS];
    return [...new Set(parsed.filter((d): d is number => typeof d === "number" && d >= 0 && d <= 6))].sort();
  } catch {
    return [...DEFAULT_DAYS];
  }
}

function normalizeRole(raw: string): StaffRole {
  return VALID_ROLES.has(raw as StaffRole) ? (raw as StaffRole) : "Planning";
}

function makeShortId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString("hex")}`;
}

function isMissingSchemaError(error: unknown): boolean {
  const code = safeDbErrorCode(error);
  return code === "42P01" || code === "42703";
}

// ============================================================================
// In-memory fallback store (used when DATABASE_URL is unset during preview/tests)
// ============================================================================
const memLogoBySalon = new Map<number, string | null>();
const memCategoriesBySalon = new Map<number, string[]>();
const memPhotosBySalon = new Map<number, WorkspacePortfolioPhoto[]>();
const memStaffBySalon = new Map<number, PrivateStaffMember[]>();
const memBlockedBySalon = new Map<number, WorkspaceBlockedRange[]>();

function emptyBundle(): SalonWorkspaceBundle {
  return {
    logoUrl: undefined,
    portfolioCategories: [],
    portfolioPhotos: [],
    staff: [],
    blockedRanges: [],
  };
}

export function toPublicStaff(list: PrivateStaffMember[]): PublicStaffMember[] {
  return list.map(({ id, name, role, availableDays, availableSlots }) => ({
    id,
    name,
    role,
    availableDays,
    availableSlots,
  }));
}

export async function loadWorkspaceMapForSalons(
  salonIds: number[],
): Promise<Map<number, SalonWorkspaceBundle>> {
  const result = new Map<number, SalonWorkspaceBundle>();
  const uniqueIds = [...new Set(salonIds.filter(id => Number.isFinite(id) && id > 0))];
  for (const id of uniqueIds) result.set(id, emptyBundle());
  if (uniqueIds.length === 0) return result;

  const db = await getDb();
  if (!db) {
    for (const id of uniqueIds) {
      result.set(id, {
        logoUrl: memLogoBySalon.get(id) ?? undefined,
        portfolioCategories: [...(memCategoriesBySalon.get(id) ?? [])],
        portfolioPhotos: [...(memPhotosBySalon.get(id) ?? [])],
        staff: [...(memStaffBySalon.get(id) ?? [])],
        blockedRanges: [...(memBlockedBySalon.get(id) ?? [])],
      });
    }
    return result;
  }

  try {
    const [metaRows, photoRows, staffRows, blockedRows] = await Promise.all([
      db
        .select({
          id: salons.id,
          logoUrl: salons.logoUrl,
          portfolioCategories: salons.portfolioCategories,
        })
        .from(salons)
        .where(inArray(salons.id, uniqueIds)),
      db
        .select()
        .from(salonPortfolioPhotos)
        .where(inArray(salonPortfolioPhotos.salonId, uniqueIds))
        .orderBy(asc(salonPortfolioPhotos.createdAt)),
      db
        .select()
        .from(salonStaff)
        .where(inArray(salonStaff.salonId, uniqueIds))
        .orderBy(asc(salonStaff.createdAt)),
      db
        .select()
        .from(salonBlockedRanges)
        .where(inArray(salonBlockedRanges.salonId, uniqueIds))
        .orderBy(asc(salonBlockedRanges.date), asc(salonBlockedRanges.startTime)),
    ]);

    for (const meta of metaRows) {
      const bundle = result.get(meta.id);
      if (!bundle) continue;
      bundle.logoUrl = sanitizeImageUrl(meta.logoUrl) ?? undefined;
      bundle.portfolioCategories = parseJsonStringArray(meta.portfolioCategories, []);
    }

    for (const photo of photoRows) {
      const bundle = result.get(photo.salonId);
      const safeUrl = sanitizeImageUrl(photo.imageUrl);
      if (!bundle || !safeUrl) continue;
      bundle.portfolioPhotos.push({
        id: photo.id,
        title: photo.title,
        category: photo.category,
        serviceType: photo.serviceType === "maquillage" ? "maquillage" : "coiffure",
        linkedServiceId: photo.linkedServiceId ? String(photo.linkedServiceId) : undefined,
        imageUrl: safeUrl,
        durationMinutes: photo.durationMinutes,
      });
    }

    for (const member of staffRows) {
      const bundle = result.get(member.salonId);
      if (!bundle) continue;
      bundle.staff.push({
        id: member.id,
        name: member.name,
        email: member.email ?? "",
        phone: member.phone ?? "",
        role: normalizeRole(member.role),
        pinHash: member.pinHash ?? undefined,
        availableDays: parseJsonDays(member.availableDays),
        availableSlots: parseJsonStringArray(member.availableSlots, [...DEFAULT_SLOTS]),
      });
    }

    for (const range of blockedRows) {
      const bundle = result.get(range.salonId);
      if (!bundle) continue;
      bundle.blockedRanges.push({
        id: range.id,
        managerName: range.managerName,
        date: range.date,
        startTime: range.startTime,
        endTime: range.endTime,
        reason: range.reason ?? undefined,
      });
    }
  } catch (error) {
    if (isMissingSchemaError(error)) {
      console.warn(
        "[NALIA Workspace] Migration 0006 non appliquée : les champs logo/galerie/équipe/blocages restent temporairement vides.",
      );
      return result;
    }
    throw error;
  }

  return result;
}

export async function saveSalonLogo(salonId: number, rawLogoUrl: string | null) {
  const safeLogo = rawLogoUrl ? sanitizeImageUrl(rawLogoUrl) : null;
  if (rawLogoUrl && !safeLogo) throw new Error("INVALID_IMAGE");

  const db = await getDb();
  if (!db) {
    memLogoBySalon.set(salonId, safeLogo);
    return { logoUrl: safeLogo ?? undefined };
  }

  await db
    .update(salons)
    .set({ logoUrl: safeLogo, updatedAt: new Date() })
    .where(eq(salons.id, salonId));
  return { logoUrl: safeLogo ?? undefined };
}

export async function saveSalonPortfolioCategories(salonId: number, categories: string[]) {
  const cleaned = [...new Set(categories.map(c => c.trim().replace(/\s+/g, " ")).filter(Boolean))].slice(0, 40);
  const db = await getDb();
  if (!db) {
    memCategoriesBySalon.set(salonId, cleaned);
    return { portfolioCategories: cleaned };
  }
  await db
    .update(salons)
    .set({ portfolioCategories: JSON.stringify(cleaned), updatedAt: new Date() })
    .where(eq(salons.id, salonId));
  return { portfolioCategories: cleaned };
}

export async function addSalonPortfolioPhoto(
  salonId: number,
  input: {
    id?: string;
    title: string;
    category: string;
    serviceType: ServiceCategory;
    linkedServiceId?: number | null;
    imageUrl: string;
    durationMinutes: number;
  },
): Promise<WorkspacePortfolioPhoto> {
  const safeUrl = sanitizeImageUrl(input.imageUrl);
  if (!safeUrl) throw new Error("INVALID_IMAGE");
  const photo: WorkspacePortfolioPhoto = {
    id: (input.id?.trim() || makeShortId("photo")).slice(0, 64),
    title: input.title.trim().slice(0, 160),
    category: input.category.trim().slice(0, 80) || "Coiffure",
    serviceType: input.serviceType === "maquillage" ? "maquillage" : "coiffure",
    linkedServiceId: input.linkedServiceId ? String(input.linkedServiceId) : undefined,
    imageUrl: safeUrl,
    durationMinutes: Math.max(15, Math.min(720, Math.round(input.durationMinutes))),
  };

  const db = await getDb();
  if (!db) {
    const existing = memPhotosBySalon.get(salonId) ?? [];
    memPhotosBySalon.set(salonId, [...existing, photo]);
    const cats = memCategoriesBySalon.get(salonId) ?? [];
    if (!cats.includes(photo.category)) {
      memCategoriesBySalon.set(salonId, [...cats, photo.category]);
    }
    return photo;
  }

  await db.insert(salonPortfolioPhotos).values({
    id: photo.id,
    salonId,
    title: photo.title,
    category: photo.category,
    serviceType: photo.serviceType,
    linkedServiceId: input.linkedServiceId ?? null,
    imageUrl: photo.imageUrl,
    durationMinutes: photo.durationMinutes,
  });

  // Ensure category is also present on salons.portfolioCategories
  const row = await db
    .select({ portfolioCategories: salons.portfolioCategories })
    .from(salons)
    .where(eq(salons.id, salonId))
    .limit(1);
  const currentCats = parseJsonStringArray(row[0]?.portfolioCategories, []);
  if (!currentCats.includes(photo.category)) {
    await db
      .update(salons)
      .set({ portfolioCategories: JSON.stringify([...currentCats, photo.category]), updatedAt: new Date() })
      .where(eq(salons.id, salonId));
  }

  return photo;
}

export async function updateSalonPortfolioPhotoDuration(
  salonId: number,
  photoId: string,
  durationMinutes: number,
) {
  const safeDuration = Math.max(15, Math.min(720, Math.round(durationMinutes)));
  const db = await getDb();
  if (!db) {
    const list = memPhotosBySalon.get(salonId) ?? [];
    memPhotosBySalon.set(
      salonId,
      list.map(p => (p.id === photoId ? { ...p, durationMinutes: safeDuration } : p)),
    );
    return { success: true as const };
  }
  await db
    .update(salonPortfolioPhotos)
    .set({ durationMinutes: safeDuration })
    .where(and(eq(salonPortfolioPhotos.id, photoId), eq(salonPortfolioPhotos.salonId, salonId)));
  return { success: true as const };
}

export async function deleteSalonPortfolioPhoto(salonId: number, photoId: string) {
  const db = await getDb();
  if (!db) {
    const list = memPhotosBySalon.get(salonId) ?? [];
    memPhotosBySalon.set(salonId, list.filter(p => p.id !== photoId));
    return { success: true as const };
  }
  await db
    .delete(salonPortfolioPhotos)
    .where(and(eq(salonPortfolioPhotos.id, photoId), eq(salonPortfolioPhotos.salonId, salonId)));
  return { success: true as const };
}

export async function upsertSalonStaffMember(
  salonId: number,
  input: {
    id?: string;
    name: string;
    email?: string;
    phone?: string;
    role: StaffRole;
    pinHash?: string;
    availableDays?: number[];
    availableSlots?: string[];
  },
): Promise<PrivateStaffMember> {
  const id = (input.id?.trim() || makeShortId("m")).slice(0, 64);
  const days = input.availableDays
    ? [...new Set(input.availableDays.filter(d => d >= 0 && d <= 6))].sort()
    : [...DEFAULT_DAYS];
  const slots = input.availableSlots
    ? [...new Set(input.availableSlots.filter(s => /^\d{2}:\d{2}$/.test(s)))].sort()
    : [...DEFAULT_SLOTS];

  const member: PrivateStaffMember = {
    id,
    name: input.name.trim().slice(0, 120),
    email: (input.email ?? "").trim().slice(0, 320),
    phone: (input.phone ?? "").trim().slice(0, 32),
    role: normalizeRole(input.role),
    pinHash: input.pinHash,
    availableDays: days,
    availableSlots: slots,
  };

  const db = await getDb();
  if (!db) {
    const existing = memStaffBySalon.get(salonId) ?? [];
    const idx = existing.findIndex(item => item.id === member.id);
    if (idx >= 0) {
      const merged: PrivateStaffMember = {
        ...existing[idx]!,
        ...member,
        pinHash: member.pinHash ?? existing[idx]!.pinHash,
      };
      const next = [...existing];
      next[idx] = merged;
      memStaffBySalon.set(salonId, next);
      return merged;
    }
    memStaffBySalon.set(salonId, [...existing, member]);
    return member;
  }

  const existing = await db
    .select()
    .from(salonStaff)
    .where(and(eq(salonStaff.id, member.id), eq(salonStaff.salonId, salonId)))
    .limit(1);

  if (existing[0]) {
    await db
      .update(salonStaff)
      .set({
        name: member.name,
        email: member.email || null,
        phone: member.phone || null,
        role: member.role,
        pinHash: member.pinHash ?? existing[0].pinHash,
        availableDays: JSON.stringify(member.availableDays),
        availableSlots: JSON.stringify(member.availableSlots),
        updatedAt: new Date(),
      })
      .where(and(eq(salonStaff.id, member.id), eq(salonStaff.salonId, salonId)));
    return {
      ...member,
      pinHash: member.pinHash ?? existing[0].pinHash ?? undefined,
    };
  }

  await db.insert(salonStaff).values({
    id: member.id,
    salonId,
    name: member.name,
    email: member.email || null,
    phone: member.phone || null,
    role: member.role,
    pinHash: member.pinHash ?? null,
    availableDays: JSON.stringify(member.availableDays),
    availableSlots: JSON.stringify(member.availableSlots),
  });
  return member;
}

export async function updateSalonStaffPatch(
  salonId: number,
  staffId: string,
  patch: {
    role?: StaffRole;
    pinHash?: string;
    availableDays?: number[];
    availableSlots?: string[];
  },
) {
  const db = await getDb();
  if (!db) {
    const list = memStaffBySalon.get(salonId) ?? [];
    memStaffBySalon.set(
      salonId,
      list.map(m =>
        m.id !== staffId
          ? m
          : {
              ...m,
              role: patch.role ? normalizeRole(patch.role) : m.role,
              pinHash: patch.pinHash ?? m.pinHash,
              availableDays: patch.availableDays ?? m.availableDays,
              availableSlots: patch.availableSlots ?? m.availableSlots,
            },
      ),
    );
    return { success: true as const };
  }

  const updateSet: Partial<typeof salonStaff.$inferInsert> = { updatedAt: new Date() };
  if (patch.role) updateSet.role = normalizeRole(patch.role);
  if (patch.pinHash) updateSet.pinHash = patch.pinHash;
  if (patch.availableDays) {
    updateSet.availableDays = JSON.stringify(
      [...new Set(patch.availableDays.filter(d => d >= 0 && d <= 6))].sort(),
    );
  }
  if (patch.availableSlots) {
    updateSet.availableSlots = JSON.stringify(
      [...new Set(patch.availableSlots.filter(s => /^\d{2}:\d{2}$/.test(s)))].sort(),
    );
  }

  await db
    .update(salonStaff)
    .set(updateSet)
    .where(and(eq(salonStaff.id, staffId), eq(salonStaff.salonId, salonId)));
  return { success: true as const };
}

export async function deleteSalonStaffMember(salonId: number, staffId: string) {
  const db = await getDb();
  if (!db) {
    const list = memStaffBySalon.get(salonId) ?? [];
    memStaffBySalon.set(salonId, list.filter(m => m.id !== staffId));
    return { success: true as const };
  }
  await db
    .delete(salonStaff)
    .where(and(eq(salonStaff.id, staffId), eq(salonStaff.salonId, salonId)));
  return { success: true as const };
}

export async function addSalonBlockedRange(
  salonId: number,
  input: {
    id?: string;
    managerName: string;
    date: string;
    startTime: string;
    endTime: string;
    reason?: string;
  },
): Promise<WorkspaceBlockedRange> {
  const range: WorkspaceBlockedRange = {
    id: (input.id?.trim() || makeShortId("blk")).slice(0, 64),
    managerName: input.managerName.trim().slice(0, 120) || "all",
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    reason: input.reason?.trim().slice(0, 240) || undefined,
  };

  const db = await getDb();
  if (!db) {
    const list = memBlockedBySalon.get(salonId) ?? [];
    memBlockedBySalon.set(salonId, [...list, range]);
    return range;
  }

  await db.insert(salonBlockedRanges).values({
    id: range.id,
    salonId,
    managerName: range.managerName,
    date: range.date,
    startTime: range.startTime,
    endTime: range.endTime,
    reason: range.reason ?? null,
  });
  return range;
}

export async function deleteSalonBlockedRange(salonId: number, rangeId: string) {
  const db = await getDb();
  if (!db) {
    const list = memBlockedBySalon.get(salonId) ?? [];
    memBlockedBySalon.set(salonId, list.filter(r => r.id !== rangeId));
    return { success: true as const };
  }
  await db
    .delete(salonBlockedRanges)
    .where(and(eq(salonBlockedRanges.id, rangeId), eq(salonBlockedRanges.salonId, salonId)));
  return { success: true as const };
}

const memServicePhotoById = new Map<number, string | null>();

export async function loadServicePhotosMap(salonIds: number[]): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  const uniqueIds = [...new Set(salonIds.filter(id => Number.isFinite(id) && id > 0))];
  if (uniqueIds.length === 0) return result;

  const db = await getDb();
  if (!db) {
    for (const [id, url] of memServicePhotoById.entries()) {
      if (url) result.set(id, url);
    }
    return result;
  }

  try {
    const rows = await db
      .select({ id: services.id, photoUrl: services.photoUrl })
      .from(services)
      .where(inArray(services.salonId, uniqueIds));
    for (const row of rows) {
      const safeUrl = sanitizeImageUrl(row.photoUrl);
      if (safeUrl) result.set(row.id, safeUrl);
    }
  } catch (error) {
    if (isMissingSchemaError(error)) return result;
    throw error;
  }
  return result;
}

export async function saveServicePhoto(
  salonId: number,
  serviceId: number,
  rawPhotoUrl: string | null,
) {
  const safeUrl = rawPhotoUrl ? sanitizeImageUrl(rawPhotoUrl) : null;
  if (rawPhotoUrl && !safeUrl) throw new Error("INVALID_IMAGE");

  const db = await getDb();
  if (!db) {
    memServicePhotoById.set(serviceId, safeUrl);
    return { photoUrl: safeUrl ?? undefined };
  }

  await db
    .update(services)
    .set({ photoUrl: safeUrl, updatedAt: new Date() })
    .where(and(eq(services.id, serviceId), eq(services.salonId, salonId)));
  return { photoUrl: safeUrl ?? undefined };
}

export async function getSalonPortfolioPhotoForBooking(
  salonId: number,
  photoId: string,
): Promise<{
  id: string;
  title: string;
  durationMinutes: number;
  linkedServiceId?: number;
} | null> {
  const cleanId = photoId.trim();
  if (!cleanId) return null;

  const db = await getDb();
  if (!db) {
    const photo = (memPhotosBySalon.get(salonId) ?? []).find(p => p.id === cleanId);
    if (!photo) return null;
    const parsedLinked =
      photo.linkedServiceId && /^\d+$/.test(photo.linkedServiceId)
        ? Number(photo.linkedServiceId)
        : undefined;
    return {
      id: photo.id,
      title: photo.title,
      durationMinutes: Math.max(15, Math.min(720, Math.round(photo.durationMinutes))),
      linkedServiceId: parsedLinked,
    };
  }

  const rows = await db
    .select({
      id: salonPortfolioPhotos.id,
      title: salonPortfolioPhotos.title,
      durationMinutes: salonPortfolioPhotos.durationMinutes,
      linkedServiceId: salonPortfolioPhotos.linkedServiceId,
    })
    .from(salonPortfolioPhotos)
    .where(and(eq(salonPortfolioPhotos.id, cleanId), eq(salonPortfolioPhotos.salonId, salonId)))
    .limit(1);
  const photo = rows[0];
  if (!photo) return null;
  return {
    id: photo.id,
    title: photo.title,
    durationMinutes: Math.max(15, Math.min(720, Math.round(photo.durationMinutes))),
    linkedServiceId: photo.linkedServiceId ?? undefined,
  };
}

export function getInMemorySalonStaff(salonId: number): PrivateStaffMember[] {
  return [...(memStaffBySalon.get(salonId) ?? [])];
}

export async function ensureInMemoryDefaultStaff(
  salonId: number,
  fallbackName = "Équipe principale",
): Promise<PrivateStaffMember> {
  const existing = memStaffBySalon.get(salonId) ?? [];
  if (existing[0]) return existing[0];
  const created: PrivateStaffMember = {
    id: `principal-${salonId}`,
    name: fallbackName.trim().slice(0, 120) || "Équipe principale",
    email: "",
    phone: "",
    role: "Planning",
    availableDays: [...DEFAULT_DAYS],
    availableSlots: [...DEFAULT_SLOTS],
  };
  memStaffBySalon.set(salonId, [created]);
  return created;
}


