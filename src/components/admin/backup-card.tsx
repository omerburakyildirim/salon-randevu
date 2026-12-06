"use client";

import { useState } from "react";
import { CalendarDays, Download, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { useSalon } from "@/components/app/salon-provider";
import type { Appointment, AppointmentStatus, Customer } from "@/lib/database.types";
import { csvNumber, downloadFile, toCsv } from "@/lib/csv";
import { formatTime, formatTr, toDateKey } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";

const PAGE = 1000;

const STATUS_LABEL: Record<AppointmentStatus, string> = {
  scheduled: "Planlandı",
  completed: "Geldi",
  cancelled: "İptal",
};

type Kind = "appointments" | "customers";

/** Tek dokunuşla CSV yedek: tüm randevular (müşteri + personel bilgisiyle) ve müşteri listesi. */
export function BackupCard() {
  const supabase = createClient();
  const { staff } = useSalon();
  const [busy, setBusy] = useState<Kind | null>(null);

  async function fetchAll<T>(table: "appointments" | "customers", order: string[]): Promise<T[]> {
    const rows: T[] = [];
    for (let from = 0; ; from += PAGE) {
      let q = supabase.from(table).select("*");
      for (const col of order) q = q.order(col);
      const { data, error } = await q.range(from, from + PAGE - 1);
      if (error) throw error;
      rows.push(...(data as T[]));
      if (data.length < PAGE) return rows;
    }
  }

  async function run(kind: Kind) {
    setBusy(kind);
    try {
      const stamp = toDateKey(new Date());
      const customers = await fetchAll<Customer>("customers", ["full_name"]);

      if (kind === "customers") {
        const csv = toCsv(
          ["Ad Soyad", "Telefon", "Not", "Kayıt tarihi"],
          customers.map((c) => [c.full_name, c.phone, c.notes, formatTr(new Date(c.created_at), "dd.MM.yyyy HH:mm")]),
        );
        await downloadFile(`musteriler-${stamp}.csv`, csv);
        toast.success(`${customers.length} müşteri dışa aktarıldı`);
        return;
      }

      const appointments = await fetchAll<Appointment>("appointments", ["appointment_date", "start_time"]);
      const customerById = new Map(customers.map((c) => [c.id, c]));
      const staffById = new Map(staff.map((s) => [s.id, s.name]));
      const csv = toCsv(
        ["Tarih", "Başlangıç", "Bitiş", "Müşteri", "Telefon", "İşlem", "Personel", "Durum", "Kapora (₺)", "Not", "Oluşturulma"],
        appointments.map((a) => {
          const c = a.customer_id ? customerById.get(a.customer_id) : undefined;
          return [
            formatTr(a.appointment_date, "dd.MM.yyyy"),
            formatTime(a.start_time),
            formatTime(a.end_time),
            c?.full_name,
            c?.phone,
            a.service_name,
            a.staff_id ? (staffById.get(a.staff_id) ?? "") : "Atanmamış",
            STATUS_LABEL[a.status],
            csvNumber(a.deposit_amount),
            a.notes,
            formatTr(new Date(a.created_at), "dd.MM.yyyy HH:mm"),
          ];
        }),
      );
      await downloadFile(`randevular-${stamp}.csv`, csv);
      toast.success(`${appointments.length} randevu dışa aktarıldı`);
    } catch (err) {
      toast.error("Yedek alınamadı", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold tracking-[0.14em] text-muted-foreground uppercase">Yedek</h2>
      <div className="space-y-2 rounded-3xl border border-border bg-card p-3">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => run("appointments")}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-[#E6C661] to-gold text-base font-semibold text-primary-foreground shadow-lg shadow-gold/20 active:scale-[0.98] disabled:opacity-60"
        >
          {busy === "appointments" ? <Loader2 className="size-5 animate-spin" /> : <CalendarDays className="size-5" />}
          Randevu yedeği indir (CSV)
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => run("customers")}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base font-medium text-gold active:bg-muted disabled:opacity-60"
        >
          {busy === "customers" ? <Loader2 className="size-5 animate-spin" /> : <Users className="size-5" />}
          Müşteri listesi (CSV)
        </button>
        <p className="flex items-start gap-2 px-2 pb-1 text-xs text-muted-foreground">
          <Download className="mt-0.5 size-3.5 shrink-0" />
          Excel ve Google E-Tablolar ile açılır. Randevu dosyası müşteri adı ve telefonunu da içerir.
        </p>
      </div>
    </section>
  );
}
