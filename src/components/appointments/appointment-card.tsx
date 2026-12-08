"use client";

import { CheckCircle2, Phone, XCircle } from "lucide-react";
import type { DayAppointment, Staff } from "@/lib/database.types";
import { formatDuration } from "@/lib/format";
import { minToHHMM, timeToMin } from "@/lib/time";
import { formatServiceNames } from "@/lib/services";
import { cn } from "@/lib/utils";

export const UNASSIGNED_COLOR = "#6B6A73";

/** Randevu kartı: personel renk şeridi, saat, müşteri, işlem · personel, tek dokunuşla arama. */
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

  return (
    <div
      className={cn(
        "relative flex items-stretch overflow-hidden rounded-2xl border border-border bg-card transition-transform active:scale-[0.99]",
        cancelled && "opacity-50",
      )}
    >
      <span className="w-1.5 shrink-0" style={{ backgroundColor: color }} aria-hidden />
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 px-3 py-3 text-left">
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
          <span className="font-semibold text-foreground">
            {minToHHMM(start)} – {minToHHMM(end)}
          </span>
          <span aria-hidden>·</span>
          <span>{formatDuration(end - start)}</span>
          {completed && <CheckCircle2 className="ml-auto size-4 text-emerald-400" aria-label="Tamamlandı" />}
          {cancelled && <XCircle className="ml-auto size-4 text-destructive" aria-label="İptal" />}
        </p>
        {showCustomer && (
          <p className={cn("mt-0.5 truncate text-base font-semibold", cancelled && "line-through")}>
            {a.customer?.full_name ?? "İsimsiz müşteri"}
          </p>
        )}
        <p
          className={cn(
            "line-clamp-2 text-sm break-words text-muted-foreground",
            !showCustomer && "mt-0.5 text-base font-medium text-foreground",
            !showCustomer && cancelled && "line-through",
          )}
        >
          {formatServiceNames(a.service_name) || "İşlem belirtilmedi"}
          <span aria-hidden className="text-muted-foreground"> · </span>
          <span className={cn(!showCustomer && "text-sm")} style={staff ? { color } : undefined}>
            {staff?.name ?? "Atanmamış"}
          </span>
        </p>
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
