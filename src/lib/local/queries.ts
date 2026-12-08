"use client";

import type { Appointment, Customer, CustomerLite, DayAppointment } from "@/lib/database.types";
import { sameStartTime } from "@/lib/time";
import { getAll, req, withTx } from "./db";

/** Yerel veritabanından okuma yardımcıları (hepsi çevrimdışı çalışır) */

const byStart = (a: Appointment, b: Appointment) =>
  a.start_time.localeCompare(b.start_time) || a.created_at.localeCompare(b.created_at);

export const toLite = (c: Customer): CustomerLite => ({ id: c.id, full_name: c.full_name, phone: c.phone });

export function appointmentsByDate(date: string): Promise<Appointment[]> {
  return withTx(["appointments"], "readonly", async (tx) => {
    const rows = (await req(tx.objectStore("appointments").index("by_date").getAll(date))) as Appointment[];
    return rows.sort(byStart);
  });
}

export function appointmentsByCustomer(customerId: string): Promise<Appointment[]> {
  return withTx(["appointments"], "readonly", async (tx) => {
    const rows = (await req(tx.objectStore("appointments").index("by_customer").getAll(customerId))) as Appointment[];
    return rows.sort(
      (a, b) => b.appointment_date.localeCompare(a.appointment_date) || b.start_time.localeCompare(a.start_time),
    );
  });
}

export function customersByIds(ids: Iterable<string>): Promise<Map<string, CustomerLite>> {
  const unique = [...new Set(ids)];
  return withTx(["customers"], "readonly", async (tx) => {
    const store = tx.objectStore("customers");
    const rows = await Promise.all(unique.map((id) => req(store.get(id) as IDBRequest<Customer | undefined>)));
    const map = new Map<string, CustomerLite>();
    for (const c of rows) if (c) map.set(c.id, toLite(c));
    return map;
  });
}

/** Randevulara müşteri özetlerini ekler (yerel) */
export async function attachCustomers(rows: Appointment[]): Promise<DayAppointment[]> {
  const ids = rows.map((r) => r.customer_id).filter((id): id is string => !!id);
  const byId = ids.length ? await customersByIds(ids) : new Map<string, CustomerLite>();
  return rows.map((r) => ({ ...r, customer: r.customer_id ? (byId.get(r.customer_id) ?? null) : null }));
}

/** Aynı personel + gün + AYNI başlangıç saatindeki aktif randevular (yerel çakışma kontrolü; süre yok) */
export async function findLocalConflicts(
  staffId: string,
  date: string,
  start: string,
  excludeId: string | null,
): Promise<DayAppointment[]> {
  const day = await appointmentsByDate(date);
  const hits = day.filter(
    (a) =>
      a.staff_id === staffId &&
      a.status !== "cancelled" &&
      a.id !== excludeId &&
      sameStartTime(a.start_time, start),
  );
  return attachCustomers(hits);
}

export async function allCustomers(): Promise<Customer[]> {
  const rows = await getAll("customers");
  return rows.sort((a, b) => a.full_name.localeCompare(b.full_name, "tr"));
}
