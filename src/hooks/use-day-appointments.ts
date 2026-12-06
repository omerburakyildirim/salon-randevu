"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import type { Appointment, Customer, CustomerLite, DayAppointment } from "@/lib/database.types";

const byStart = (a: Appointment, b: Appointment) =>
  a.start_time.localeCompare(b.start_time) || a.created_at.localeCompare(b.created_at);

/**
 * Seçili günün randevuları + müşteri özetleri.
 * Canlı senkron: başka bir telefonda eklenen/düzenlenen/silinen randevu sayfa yenilemeden yansır.
 * Bağlantı koptuktan sonra yeniden bağlanınca ve uygulama ön plana dönünce gün yeniden çekilir
 * (uykuya geçen telefonda kaçırılan olaylar telafi edilir).
 */
export function useDayAppointments(date: string | null, salonId: string | null) {
  const supabase = createClient();
  const [data, setData] = useState<{ date: string; items: Appointment[] } | null>(null);
  const [customers, setCustomers] = useState<Record<string, CustomerLite>>({});
  const [reloadKey, setReloadKey] = useState(0);

  const customersRef = useRef(customers);
  const dateRef = useRef(date);
  useEffect(() => {
    customersRef.current = customers;
    dateRef.current = date;
  });

  /** Eksik müşteri özetlerini çeker */
  const ensureCustomers = useCallback(
    async (ids: (string | null)[]) => {
      const missing = [...new Set(ids.filter((id): id is string => !!id && !customersRef.current[id]))];
      if (missing.length === 0) return;
      const { data: rows } = await supabase.from("customers").select("id, full_name, phone").in("id", missing);
      if (!rows?.length) return;
      setCustomers((prev) => {
        const next = { ...prev };
        for (const c of rows) next[c.id] = c;
        return next;
      });
    },
    [supabase],
  );

  // Günü yükle
  useEffect(() => {
    if (!date) return;
    let cancelled = false;
    (async () => {
      const { data: rows, error } = await supabase
        .from("appointments")
        .select("*")
        .eq("appointment_date", date)
        .order("start_time");
      if (cancelled) return;
      if (error) {
        toast.error("Randevular yüklenemedi", { description: error.message });
        setData({ date, items: [] });
        return;
      }
      await ensureCustomers(rows.map((r) => r.customer_id));
      if (!cancelled) setData({ date, items: rows });
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, date, reloadKey, ensureCustomers]);

  const upsertLocal = useCallback((row: Appointment, customer?: CustomerLite | null) => {
    if (customer) setCustomers((prev) => ({ ...prev, [customer.id]: customer }));
    setData((prev) => {
      if (!prev) return prev;
      const rest = prev.items.filter((a) => a.id !== row.id);
      // Başka güne taşındıysa bu günden çıkar
      if (row.appointment_date !== prev.date) return { ...prev, items: rest };
      return { ...prev, items: [...rest, row].sort(byStart) };
    });
  }, []);

  const removeLocal = useCallback((id: string) => {
    setData((prev) => prev && { ...prev, items: prev.items.filter((a) => a.id !== id) });
  }, []);

  // Canlı senkron
  useEffect(() => {
    if (!salonId) return;
    let subscribedOnce = false;

    const onAppointment = (p: RealtimePostgresChangesPayload<Appointment>) => {
      if (p.eventType === "DELETE") {
        const id = (p.old as Partial<Appointment>).id;
        if (id) removeLocal(id);
        return;
      }
      const row = p.new;
      if (row.salon_id !== salonId) return;
      if (row.appointment_date === dateRef.current) {
        void ensureCustomers([row.customer_id]).then(() => upsertLocal(row));
      } else {
        removeLocal(row.id);
      }
    };

    const onCustomer = (p: RealtimePostgresChangesPayload<Customer>) => {
      if (p.eventType !== "UPDATE") return;
      const c = p.new;
      if (!customersRef.current[c.id]) return;
      setCustomers((prev) => ({ ...prev, [c.id]: { id: c.id, full_name: c.full_name, phone: c.phone } }));
    };

    const channel = supabase
      .channel(`appointments:${salonId}`)
      .on<Appointment>("postgres_changes", { event: "*", schema: "public", table: "appointments" }, onAppointment)
      .on<Customer>("postgres_changes", { event: "UPDATE", schema: "public", table: "customers" }, onCustomer)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (subscribedOnce) setReloadKey((k) => k + 1); // yeniden bağlanma: kaçırılanları telafi et
        subscribedOnce = true;
      });

    const onVisible = () => {
      if (document.visibilityState === "visible") setReloadKey((k) => k + 1);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [supabase, salonId, ensureCustomers, upsertLocal, removeLocal]);

  const items = useMemo<DayAppointment[]>(() => {
    if (!data || data.date !== date) return [];
    return data.items.map((a) => ({
      ...a,
      customer: a.customer_id ? (customers[a.customer_id] ?? null) : null,
    }));
  }, [data, date, customers]);

  return {
    items,
    loading: !date || data?.date !== date,
    upsertLocal,
    removeLocal,
  };
}
