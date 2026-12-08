"use client";

import { useLocalQuery } from "@/hooks/use-local-query";
import type { DayAppointment } from "@/lib/database.types";
import type { StoreName } from "@/lib/local/db";
import { appointmentsByDate, attachCustomers } from "@/lib/local/queries";

const TABLES: readonly StoreName[] = ["appointments", "customers"];

/**
 * Seçili günün randevuları + müşteri özetleri — yerel veritabanından (internetsiz de çalışır).
 * Bu cihazdaki yazmalar, eşitleme ve diğer telefonlardan gelen realtime değişiklikleri
 * IndexedDB'ye yazıldığı anda burada yeniden okunur.
 */
export function useDayAppointments(date: string | null) {
  const { data, loading } = useLocalQuery<DayAppointment[]>(TABLES, date, async () =>
    attachCustomers(await appointmentsByDate(date!)),
  );
  return { items: data ?? [], loading };
}
