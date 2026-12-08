import type { CustomerLite } from "@/lib/database.types";
import type { ConflictRecord, DataTable, OutboxOp } from "@/lib/local/db";
import { formatTr } from "@/lib/dates";

export const TABLE_LABEL: Record<DataTable, string> = {
  appointments: "Randevu",
  customers: "Müşteri",
  services: "İşlem",
  staff: "Personel",
  profiles: "Görünen ad",
};

const KIND_LABEL: Record<OutboxOp["kind"], string> = {
  insert: "Yeni",
  update: "Düzenleme",
  delete: "Silme",
};

export const CONFLICT_TITLE: Record<ConflictRecord["kind"], string> = {
  stale: "Başka cihazda değiştirildi",
  deleted: "Başka cihazda silindi",
  rejected: "Sunucu kabul etmedi",
  overlap: "Saat çakışması",
};

/** Kayıt için kısa, okunur özet ("Ayşe Y. · 12 Ara 14:00 · Fön") */
export function describeRow(
  table: DataTable,
  row: Record<string, unknown> | null | undefined,
  customers: Map<string, CustomerLite>,
) {
  if (!row) return "";
  const str = (k: string) => (typeof row[k] === "string" ? (row[k] as string) : "");
  switch (table) {
    case "appointments": {
      const name = customers.get(str("customer_id"))?.full_name ?? "İsimsiz müşteri";
      const date = str("appointment_date");
      const when = date ? `${formatTr(date, "d MMM yyyy")} ${str("start_time").slice(0, 5)}` : "";
      return [name, when, str("service_name")].filter(Boolean).join(" · ");
    }
    case "customers":
      return [str("full_name"), str("phone")].filter(Boolean).join(" · ");
    case "services":
    case "staff":
      return str("name");
    case "profiles":
      return str("display_name");
  }
}

export function describeOp(op: OutboxOp, row: Record<string, unknown> | null, customers: Map<string, CustomerLite>) {
  return {
    title: `${KIND_LABEL[op.kind]} · ${TABLE_LABEL[op.table]}`,
    detail: describeRow(op.table, row ?? op.payload, customers),
  };
}
