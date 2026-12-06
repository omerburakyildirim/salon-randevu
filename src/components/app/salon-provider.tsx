"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import type { Profile, ProfileRole, Salon, Service, Staff } from "@/lib/database.types";
import { isManagerRole } from "@/lib/roles";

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
  upsertStaffLocal: (row: Staff) => void;
  removeStaffLocal: (id: string) => void;
  upsertServiceLocal: (row: Service) => void;
  removeServiceLocal: (id: string) => void;
  reload: () => void;
  signOut: () => Promise<void>;
};

const SalonContext = createContext<SalonContextValue | null>(null);

const sortStaff = (list: Staff[]) =>
  [...list].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "tr"));
const sortServices = (list: Service[]) =>
  [...list].sort((a, b) => a.name.localeCompare(b.name, "tr"));

function upsertBy<T extends { id: string }>(list: T[], row: T) {
  const i = list.findIndex((x) => x.id === row.id);
  if (i === -1) return [...list, row];
  const next = [...list];
  next[i] = row;
  return next;
}

export function SalonProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const supabase = createClient();

  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [salon, setSalon] = useState<Salon | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [memberRoles, setMemberRoles] = useState<Record<string, ProfileRole>>({});
  const [memberNames, setMemberNames] = useState<Record<string, string>>({});
  const [reloadKey, setReloadKey] = useState(0);

  // İlk yükleme: kullanıcı → profil → salon + katalog
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (cancelled) return;
      if (!user) {
        router.replace("/login");
        return;
      }
      setUserEmail(user.email ?? null);

      const { data: prof, error: profErr } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      if (cancelled) return;
      if (profErr) {
        setError(profErr.message);
        setStatus("error");
        return;
      }
      setProfile(prof);
      if (prof && !prof.is_active) {
        setStatus("inactive");
        return;
      }
      if (!prof?.salon_id) {
        setStatus("no-salon");
        return;
      }

      const [salonRes, staffRes, servicesRes, membersRes] = await Promise.all([
        supabase.from("salons").select("*").eq("id", prof.salon_id).maybeSingle(),
        supabase.from("staff").select("*"),
        supabase.from("services").select("*"),
        supabase.from("profiles").select("id, role, display_name, full_name"),
      ]);
      if (cancelled) return;
      const firstErr = salonRes.error ?? staffRes.error ?? servicesRes.error;
      if (firstErr) {
        setError(firstErr.message);
        setStatus("error");
        return;
      }
      setSalon(salonRes.data);
      setStaff(sortStaff(staffRes.data ?? []));
      setServices(sortServices(servicesRes.data ?? []));
      setMemberRoles(Object.fromEntries((membersRes.data ?? []).map((m) => [m.id, m.role])));
      setMemberNames(
        Object.fromEntries((membersRes.data ?? []).map((m) => [m.id, m.display_name || m.full_name || ""])),
      );
      setStatus("ready");
    })();

    return () => {
      cancelled = true;
    };
  }, [supabase, router, reloadKey]);

  // Canlı senkron: personel ve işlem listeleri (diğer telefonlardaki değişiklikler)
  // RLS, INSERT/UPDATE olaylarını yalnızca kendi salonumuza süzer; DELETE olayında yalnızca id gelir.
  const salonId = profile?.salon_id ?? null;
  useEffect(() => {
    if (!salonId) return;

    const onStaff = (p: RealtimePostgresChangesPayload<Staff>) => {
      if (p.eventType === "DELETE") {
        const id = (p.old as Partial<Staff>).id;
        if (id) setStaff((list) => list.filter((s) => s.id !== id));
      } else if (p.new.salon_id === salonId) {
        setStaff((list) => sortStaff(upsertBy(list, p.new)));
      }
    };
    const onService = (p: RealtimePostgresChangesPayload<Service>) => {
      if (p.eventType === "DELETE") {
        const id = (p.old as Partial<Service>).id;
        if (id) setServices((list) => list.filter((s) => s.id !== id));
      } else if (p.new.salon_id === salonId) {
        setServices((list) => sortServices(upsertBy(list, p.new)));
      }
    };

    const channel = supabase
      .channel(`catalog:${salonId}`)
      .on<Staff>("postgres_changes", { event: "*", schema: "public", table: "staff" }, onStaff)
      .on<Service>("postgres_changes", { event: "*", schema: "public", table: "services" }, onService)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, salonId]);

  // Erişimi kapatılan eleman: uygulama ön plana dönünce hesabın hâlâ aktif olduğunu doğrula
  const profileId = profile?.id ?? null;
  useEffect(() => {
    if (!profileId) return;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const { data } = await supabase.from("profiles").select("is_active").eq("id", profileId).maybeSingle();
      if (data && !data.is_active) setStatus("inactive");
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [supabase, profileId]);

  const upsertStaffLocal = useCallback(
    (row: Staff) => setStaff((list) => sortStaff(upsertBy(list, row))),
    [],
  );
  const removeStaffLocal = useCallback(
    (id: string) => setStaff((list) => list.filter((s) => s.id !== id)),
    [],
  );
  const upsertServiceLocal = useCallback(
    (row: Service) => setServices((list) => sortServices(upsertBy(list, row))),
    [],
  );
  const removeServiceLocal = useCallback(
    (id: string) => setServices((list) => list.filter((s) => s.id !== id)),
    [],
  );
  const reload = useCallback(() => {
    setStatus("loading");
    setReloadKey((k) => k + 1);
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }, [supabase, router]);

  const activeStaff = useMemo(() => staff.filter((s) => s.is_active), [staff]);
  const isAdmin = profile?.role === "admin";
  const isManager = isManagerRole(profile?.role);
  const setMemberRole = useCallback(
    (profileId: string, role: ProfileRole) => setMemberRoles((prev) => ({ ...prev, [profileId]: role })),
    [],
  );
  const setMemberName = useCallback(
    (profileId: string, name: string) => setMemberNames((prev) => ({ ...prev, [profileId]: name })),
    [],
  );

  const value = useMemo<SalonContextValue>(
    () => ({
      status,
      error,
      userEmail,
      profile,
      isAdmin,
      isManager,
      memberRoles,
      setMemberRole,
      memberNames,
      setMemberName,
      salon,
      staff,
      activeStaff,
      services,
      upsertStaffLocal,
      removeStaffLocal,
      upsertServiceLocal,
      removeServiceLocal,
      reload,
      signOut,
    }),
    [
      status,
      error,
      userEmail,
      profile,
      isAdmin,
      isManager,
      memberRoles,
      setMemberRole,
      memberNames,
      setMemberName,
      salon,
      staff,
      activeStaff,
      services,
      upsertStaffLocal,
      removeStaffLocal,
      upsertServiceLocal,
      removeServiceLocal,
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
