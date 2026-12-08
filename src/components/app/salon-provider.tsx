"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { useLocalQuery } from "@/hooks/use-local-query";
import type { Profile, ProfileRole, Salon, Service, Staff } from "@/lib/database.types";
import { compareServices } from "@/lib/services";
import { deleteLocalDatabase, getAll, getMeta, requestPersistentStorage, setMeta, type StoreName } from "@/lib/local/db";
import { patchLocalRow, putServerRows, retireDefaultServices } from "@/lib/local/mutations";
import {
  clearSession,
  profileFromSession,
  readSession,
  sessionFromProfile,
  subscribeSession,
  writeSession,
  type SessionSnapshot,
} from "@/lib/local/session";
import { markSigningOut, startSyncEngine, stopSyncEngine, syncNow, useSyncState } from "@/lib/local/sync-engine";
import { isManagerRole } from "@/lib/roles";
import { createClient } from "@/lib/supabase/client";

type Status = "loading" | "ready" | "no-salon" | "inactive" | "error";

type SalonContextValue = {
  status: Status;
  error: string | null;
  userEmail: string | null;
  profile: Profile | null;
  /** En üst yetkili (admin) */
  isAdmin: boolean;
  /** Personel yönetimi + işlem türleri + yedek (admin veya patron) */
  isManager: boolean;
  /** Salon üyelerinin rolleri: profiles.id → rol (personel satırlarında yetki göstermek için) */
  memberRoles: Record<string, ProfileRole>;
  setMemberRole: (profileId: string, role: ProfileRole) => void;
  /** Hesapların görünen adları: profiles.id → display_name */
  memberNames: Record<string, string>;
  setMemberName: (profileId: string, name: string) => void;
  salon: Salon | null;
  /** Tüm personel (pasifler dahil), sıralı */
  staff: Staff[];
  /** Yalnızca aktif personel */
  activeStaff: Staff[];
  services: Service[];
  /** Sunucunun onayladığı personel satırını (Server Action sonucu) yerel veritabanına yazar */
  upsertStaffLocal: (row: Staff) => void;
  reload: () => void;
  signOut: () => Promise<void>;
};

const SalonContext = createContext<SalonContextValue | null>(null);

const sortStaff = (list: Staff[]) =>
  [...list].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "tr"));
const sortServices = (list: Service[]) => [...list].sort(compareServices);

const CATALOG_TABLES: readonly StoreName[] = ["staff", "services", "profiles", "meta"];

type Catalog = {
  staff: Staff[];
  services: Service[];
  profiles: Profile[];
  salon: Salon | null;
  lastPullAt: number | null;
};

async function loadCatalog(): Promise<Catalog> {
  const [staff, services, profiles, salon, lastPullAt] = await Promise.all([
    getAll("staff"),
    getAll("services"),
    getAll("profiles"),
    getMeta<Salon>("salon"),
    getMeta<number>("lastPullAt"),
  ]);
  return {
    staff: sortStaff(staff),
    services: sortServices(services),
    profiles,
    salon: salon ?? null,
    lastPullAt: lastPullAt ?? null,
  };
}

const sameSnapshot = (a: SessionSnapshot, b: SessionSnapshot) =>
  a.user_id === b.user_id &&
  a.salon_id === b.salon_id &&
  a.role === b.role &&
  a.display_name === b.display_name &&
  a.full_name === b.full_name &&
  a.is_active === b.is_active;

/**
 * Oturum + salon kataloğu (Local-First).
 *
 * Açılış: yerel oturum görüntüsü varsa uygulama İNTERNETSİZ de hemen açılır; kimlik ve rol bu görüntüden,
 * veriler IndexedDB'den gelir. Supabase'e ulaşılamaması ya da token yenilenememesi kullanıcıyı ASLA
 * /login'e atmaz (eşitleme durur, üst barda "Oturumu yenile" görünür). Görüntü yoksa (bu cihazda ilk giriş)
 * çevrimiçi doğrulanır. Yalnızca "Çıkış yap" yerel oturumu ve verileri siler.
 */
export function SalonProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const session = useSyncExternalStore(subscribeSession, readSession, () => undefined);
  const sync = useSyncState();
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootKey, setBootKey] = useState(0);

  // Bu cihazda ilk giriş: oturumu ve profili sunucudan doğrula, yerel görüntüyü oluştur
  useEffect(() => {
    if (session !== null) return;
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      try {
        const { data, error } = await supabase.auth.getUser();
        if (cancelled) return;
        if (!data.user) {
          if (!navigator.onLine || (error && isAuthRetryableFetchError(error))) {
            setBootError("İlk açılış için internet bağlantısı gerekli. Bağlanınca tekrar deneyin.");
            return;
          }
          router.replace("/login");
          return;
        }
        const { data: prof, error: profErr } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", data.user.id)
          .maybeSingle();
        if (cancelled) return;
        if (profErr) throw profErr;
        const snapshot: SessionSnapshot = prof
          ? sessionFromProfile(prof, data.user.email ?? null)
          : {
              user_id: data.user.id,
              email: data.user.email ?? null,
              salon_id: null,
              role: "staff",
              display_name: null,
              full_name: null,
              is_active: true,
              saved_at: new Date().toISOString(),
            };
        // Cihazda başka bir salonun verisi kaldıysa temizle
        const previousSalon = await getMeta<string>("salonId").catch(() => undefined);
        if (previousSalon && previousSalon !== snapshot.salon_id) await deleteLocalDatabase();
        if (!cancelled) writeSession(snapshot);
      } catch (err) {
        if (!cancelled) setBootError(err instanceof Error ? err.message : "Bağlantı kurulamadı.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, router, bootKey]);

  // Eşitleme motoru: aktif ve salona bağlı oturumda çalışır
  const userId = session?.user_id ?? null;
  const salonId = session?.is_active ? (session.salon_id ?? null) : null;
  useEffect(() => {
    if (!userId || !salonId) return;
    requestPersistentStorage();
    void setMeta("salonId", salonId).catch(() => {});
    const stop = startSyncEngine({ userId, salonId });
    return stop;
  }, [userId, salonId]);

  // Sunucudaki kendi profilimiz değiştiyse (rol, ad, pasiflik, salon) yerel görüntüyü güncelle
  const me = sync.me;
  useEffect(() => {
    if (!me || !session || me.id !== session.user_id) return;
    const next = sessionFromProfile(me, session.email);
    if (sameSnapshot(next, session)) return;
    void (async () => {
      if (session.salon_id && next.salon_id && next.salon_id !== session.salon_id) {
        stopSyncEngine();
        await deleteLocalDatabase();
      }
      writeSession(next);
    })();
  }, [me, session]);

  const catalog = useLocalQuery(CATALOG_TABLES, salonId, loadCatalog);
  const data = catalog.data;

  const profile = useMemo<Profile | null>(() => {
    if (!session) return null;
    const base = profileFromSession(session);
    const own = data?.profiles.find((p) => p.id === session.user_id);
    // Rol / salon / aktiflik her zaman oturum görüntüsünden (sunucu onaylı); ad yerelden (iyimser)
    return own ? { ...base, display_name: own.display_name, full_name: own.full_name, created_at: own.created_at } : base;
  }, [session, data]);

  const memberRoles = useMemo(
    () => Object.fromEntries((data?.profiles ?? []).map((p) => [p.id, p.role])) as Record<string, ProfileRole>,
    [data],
  );
  const memberNames = useMemo(
    () => Object.fromEntries((data?.profiles ?? []).map((p) => [p.id, p.display_name || p.full_name || ""])),
    [data],
  );

  let status: Status;
  let error: string | null = null;
  if (session === undefined) status = "loading";
  else if (session === null) {
    status = bootError ? "error" : "loading";
    error = bootError;
  } else if (!session.is_active || sync.access === "inactive") status = "inactive";
  else if (!session.salon_id || sync.access === "no-salon") status = "no-salon";
  else if (!data) status = catalog.error ? "error" : "loading";
  else if (data.lastPullAt === null) {
    // Bu cihazda henüz hiç veri yok: ilk eşitlemeyi bekle
    if (!sync.online && !sync.pulling) {
      status = "error";
      error = "İlk eşitleme için internet bağlantısı gerekli. Bağlanınca veriler bu cihaza indirilir ve sonra internetsiz de çalışır.";
    } else if (sync.lastError && !sync.pulling) {
      status = "error";
      error = sync.lastError;
    } else status = "loading";
  } else status = "ready";
  if (status === "error" && !error) error = catalog.error?.message ?? null;

  // Giriş yapılmış ve hazır: tüm sayfaları çevrimdışı kullanım için önbelleğe aldır (SW)
  useEffect(() => {
    if (status !== "ready" || !navigator.onLine || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: "warm" })).catch(() => {});
  }, [status]);

  const upsertStaffLocal = useCallback((row: Staff) => void putServerRows("staff", [row]), []);

  const setMemberRole = useCallback(
    (profileId: string, role: ProfileRole) => {
      const existing = data?.profiles.find((p) => p.id === profileId);
      void putServerRows("profiles", [
        existing
          ? { ...existing, role }
          : {
              id: profileId,
              salon_id: session?.salon_id ?? null,
              role,
              full_name: null,
              display_name: null,
              is_active: true,
              created_at: new Date().toISOString(),
            },
      ]);
    },
    [data, session],
  );
  const setMemberName = useCallback(
    (profileId: string, name: string) => void patchLocalRow("profiles", profileId, { display_name: name }),
    [],
  );

  const reload = useCallback(() => {
    setBootError(null);
    setBootKey((k) => k + 1);
    void syncNow();
  }, []);

  const signOut = useCallback(async () => {
    markSigningOut();
    stopSyncEngine();
    const supabase = createClient();
    // Sunucu oturumunu kapatmayı dene (çevrimdışıysa beklemeden geç), yereli her durumda kapat
    try {
      await Promise.race([supabase.auth.signOut(), new Promise((r) => setTimeout(r, 4000))]);
    } catch {
      // çevrimdışı
    }
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // zaten kapalı
    }
    clearSession();
    await deleteLocalDatabase();
    // Tam yeniden yükleme: bellekteki tüm durum (motor, önbellekler) sıfırlansın
    window.location.replace("/login");
  }, []);

  const staff = useMemo(() => data?.staff ?? [], [data]);
  const services = useMemo(() => data?.services ?? [], [data]);
  const activeStaff = useMemo(() => staff.filter((s) => s.is_active), [staff]);
  const isAdmin = profile?.role === "admin";
  const isManager = isManagerRole(profile?.role);

  // Hazır listeden çıkarılan işlemleri (Manikür, Pedikür…) bir kez pasife al — RLS gereği yalnızca yönetici cihazı
  useEffect(() => {
    if (status !== "ready" || !isManager || services.length === 0) return;
    void retireDefaultServices(services).catch(() => {});
  }, [status, isManager, services]);

  const value = useMemo<SalonContextValue>(
    () => ({
      status,
      error,
      userEmail: session?.email ?? null,
      profile,
      isAdmin,
      isManager,
      memberRoles,
      setMemberRole,
      memberNames,
      setMemberName,
      salon: data?.salon ?? null,
      staff,
      activeStaff,
      services,
      upsertStaffLocal,
      reload,
      signOut,
    }),
    [
      status,
      error,
      session,
      profile,
      isAdmin,
      isManager,
      memberRoles,
      setMemberRole,
      memberNames,
      setMemberName,
      data,
      staff,
      activeStaff,
      services,
      upsertStaffLocal,
      reload,
      signOut,
    ],
  );

  return <SalonContext.Provider value={value}>{children}</SalonContext.Provider>;
}

export function useSalon() {
  const ctx = useContext(SalonContext);
  if (!ctx) throw new Error("useSalon, SalonProvider içinde kullanılmalı");
  return ctx;
}
