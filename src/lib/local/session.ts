"use client";

import type { Profile, ProfileRole } from "@/lib/database.types";

/**
 * Son geçerli oturumun yerel anlık görüntüsü. Çevrimdışıyken veya Supabase Auth'a ulaşılamazken
 * uygulama bu kimlikle açılır; yetki kontrolleri (admin / patron / staff) bu roldeki değerle çalışır.
 * Asıl yetki sınırı yine sunucudadır (RLS): çevrimdışı yazmalar eşitlenirken orada denetlenir.
 * Yalnızca "Çıkış yap" ile silinir.
 */
export type SessionSnapshot = {
  user_id: string;
  email: string | null;
  salon_id: string | null;
  role: ProfileRole;
  display_name: string | null;
  full_name: string | null;
  is_active: boolean;
  saved_at: string;
};

const KEY = "randevu:session:v1";

const listeners = new Set<() => void>();
let cache: { raw: string | null; value: SessionSnapshot | null } | null = null;
/** localStorage yazılamazsa (gizli sekme / dolu) bu oturum bellekte sürer */
let memoryFallback: string | null = null;

let storageBroken = false;

function readRaw() {
  if (storageBroken) return memoryFallback;
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    storageBroken = true;
    return memoryFallback;
  }
}

/** Kararlı referans döner (useSyncExternalStore için) */
export function readSession(): SessionSnapshot | null {
  if (typeof window === "undefined") return null;
  const raw = readRaw();
  if (cache && cache.raw === raw) return cache.value;
  let value: SessionSnapshot | null = null;
  try {
    const parsed = raw ? (JSON.parse(raw) as SessionSnapshot) : null;
    value = parsed && typeof parsed.user_id === "string" ? parsed : null;
  } catch {
    value = null;
  }
  cache = { raw, value };
  return value;
}

function notify() {
  listeners.forEach((l) => l());
}

export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function writeSession(s: SessionSnapshot) {
  const raw = JSON.stringify(s);
  memoryFallback = raw;
  try {
    window.localStorage.setItem(KEY, raw);
  } catch {
    storageBroken = true; // depolama dolu / gizli sekme: bellekte devam
  }
  notify();
}

export function clearSession() {
  memoryFallback = null;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // yok say
  }
  notify();
}

export function sessionFromProfile(p: Profile, email: string | null): SessionSnapshot {
  return {
    user_id: p.id,
    email,
    salon_id: p.salon_id,
    role: p.role,
    display_name: p.display_name,
    full_name: p.full_name,
    is_active: p.is_active,
    saved_at: new Date().toISOString(),
  };
}

export function profileFromSession(s: SessionSnapshot): Profile {
  return {
    id: s.user_id,
    salon_id: s.salon_id,
    role: s.role,
    display_name: s.display_name,
    full_name: s.full_name,
    is_active: s.is_active,
    created_at: "",
  };
}
