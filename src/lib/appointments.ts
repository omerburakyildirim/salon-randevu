import type { SupabaseClient } from "@supabase/supabase-js";
import type { Appointment, CustomerLite, Database, DayAppointment } from "@/lib/database.types";

/** Randevulara müşteri özetlerini ekler (tek ek sorgu) */
export async function attachCustomers(
  supabase: SupabaseClient<Database>,
  rows: Appointment[],
): Promise<DayAppointment[]> {
  const ids = [...new Set(rows.map((r) => r.customer_id).filter((id): id is string => !!id))];
  const byId = new Map<string, CustomerLite>();
  if (ids.length) {
    const { data } = await supabase.from("customers").select("id, full_name, phone").in("id", ids);
    for (const c of data ?? []) byId.set(c.id, c);
  }
  return rows.map((r) => ({ ...r, customer: r.customer_id ? (byId.get(r.customer_id) ?? null) : null }));
}
