export type ClientProfile = {
  fullName: string;
  phone: string;
  email: string;
  city: string;
  preferredStyle: string;
  notes: string;
  favoriteSalonCodes?: string[];
  updatedAt: string;
};

const PROFILE_KEY_PREFIX = "nalia-client-profile:";

export function getClientProfileStorageKey(openId: string) {
  return `${PROFILE_KEY_PREFIX}${openId}`;
}

export function readClientProfile(openId?: string | null): ClientProfile | null {
  if (!openId || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(getClientProfileStorageKey(openId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientProfile>;
    return {
      fullName: typeof parsed.fullName === "string" ? parsed.fullName : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      email: typeof parsed.email === "string" ? parsed.email : "",
      city: typeof parsed.city === "string" ? parsed.city : "",
      preferredStyle: typeof parsed.preferredStyle === "string" ? parsed.preferredStyle : "",
      notes: typeof parsed.notes === "string" ? parsed.notes : "",
      favoriteSalonCodes: Array.isArray(parsed.favoriteSalonCodes)
        ? parsed.favoriteSalonCodes.filter((c): c is string => typeof c === "string")
        : [],
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
}

export function saveClientProfile(
  openId: string,
  profile: Omit<ClientProfile, "updatedAt">,
): ClientProfile {
  const existing = readClientProfile(openId);
  const saved: ClientProfile = {
    fullName: profile.fullName.trim(),
    phone: profile.phone.trim(),
    email: profile.email.trim(),
    city: profile.city.trim(),
    preferredStyle: profile.preferredStyle.trim(),
    notes: profile.notes.trim(),
    favoriteSalonCodes: profile.favoriteSalonCodes ?? existing?.favoriteSalonCodes ?? [],
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(getClientProfileStorageKey(openId), JSON.stringify(saved));
  } catch {
    // Ignore storage quota errors
  }
  return saved;
}

export function toggleFavoriteSalon(openId: string, rawCode: string): string[] {
  const code = rawCode.trim().toUpperCase();
  const current = readClientProfile(openId);
  const list = current?.favoriteSalonCodes ?? [];
  const exists = list.includes(code);
  const nextList = exists ? list.filter(item => item !== code) : [code, ...list];
  saveClientProfile(openId, {
    fullName: current?.fullName ?? "",
    phone: current?.phone ?? "",
    email: current?.email ?? "",
    city: current?.city ?? "",
    preferredStyle: current?.preferredStyle ?? "",
    notes: current?.notes ?? "",
    favoriteSalonCodes: nextList,
  });
  return nextList;
}

export function clearClientProfile(openId: string) {
  try {
    localStorage.removeItem(getClientProfileStorageKey(openId));
  } catch {
    // Ignore storage errors
  }
}
