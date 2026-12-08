"use client";

import { CheckCircle2, Phone, XCircle } from "lucide-react";
import type { DayAppointment, Staff } from "@/lib/database.types";
import { minToHHMM, timeToMin } from "@/lib/time";
import { splitServiceNames } from "@/lib/services";
import { cn } from "@/lib/utils";

export const UNASSIGNED_COLOR = "#6B6A73";

/**
 * Randevu kartı — tek bakışta: SAAT · KİM · NE. Personel rengi soldaki şerit + saatin yanındaki ad;
 * işlemler ayrı rozetler (Kesim · Röfle · Fön). Sağda tek dokunuşla arama.
 */
export function AppointmentCard({
  appointment: a,
  staff,
  onEdit,
  showCustomer = true,
}: {
  appointment: DayAppointment;
  staff: Staff | undefined;
  onEdit: () => void;
  showCustomer?: boolean;
}) {
  const start = timeToMin(a.start_time);
  const end = timeToMin(a.end_time);
  const color = staff?.color_hex ?? UNASSIGNED_COLOR;
  const cancelled = a.status === "cancelled";
  const completed = a.status === "completed";
  const phone = showCustomer ? a.customer?.phone : null;
  const services = splitServiceNames(a.service_name);

  return (
    <div
      className={cn(
        "relative flex items-stretch overflow-hidden rounded-2xl border border-border bg-card transition-transform active:scale-[0.99]",
        cancelled && "opacity-50",
      )}
    >
      <span className="w-1.5 shrink-0" style={{ backgroundColor: color }} aria-hidden />
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 space-y-1.5 px-3 py-2.5 text-left">
        {/* Saat · personel · durum */}
        <p className="flex items-center gap-2 text-sm tabular-nums">
          <span className="font-semibold text-foreground">
            {minToHHMM(start)}–{minToHHMM(end)}
          </span>
          <span className="min-w-0 truncate font-medium" style={{ color: staff ? color : undefined }}>
            {staff?.name ?? <span className="text-muted-foreground">Atanmamış</span>}
          </span>
          {completed && <CheckCircle2 className="ml-auto size-4 shrink-0 text-emerald-400" aria-label="Geldi" />}
          {cancelled && <XCircle className="ml-auto size-4 shrink-0 text-destructive" aria-label="İptal" />}
        </p>

        {showCustomer && (
          <p className={cn("truncate text-base leading-tight font-semibold", cancelled && "line-through")}>
            {a.customer?.full_name ?? "İsimsiz müşteri"}
          </p>
        )}

        {/* İşlemler: her biri ayrı rozet */}
        {services.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="İşlemler">
            {services.map((s) => (
              <li
                key={s}
                className={cn(
                  "rounded-lg border border-gold/30 bg-gold-soft px-2 py-0.5 text-sm leading-snug font-medium text-gold",
                  cancelled && "line-through",
                )}
              >
                {s}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">İşlem belirtilmedi</p>
        )}
      </button>
      {phone && (
        <a
          href={`tel:${phone.replace(/[^\d+]/g, "")}`}
          aria-label={`${a.customer?.full_name ?? "Müşteri"} ara`}
          className="grid w-14 shrink-0 place-items-center border-l border-border/60 text-gold active:bg-muted"
        >
          <Phone className="size-5" />
        </a>
      )}
    </div>
  );
}
