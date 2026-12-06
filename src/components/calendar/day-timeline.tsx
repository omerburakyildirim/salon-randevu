"use client";

import { useEffect, useMemo, useRef } from "react";
import { differenceInCalendarDays } from "date-fns";
import { CheckCircle2, Phone, Plus, XCircle } from "lucide-react";
import { useSalon } from "@/components/app/salon-provider";
import { useNowMinutes } from "@/hooks/use-now-minutes";
import type { DayAppointment, Staff } from "@/lib/database.types";
import { formatTr, fromDateKey } from "@/lib/dates";
import { formatDuration } from "@/lib/format";
import { minToHHMM, timeToMin, WORK_END_MIN, WORK_START_MIN } from "@/lib/time";
import { cn } from "@/lib/utils";

const SLOT = 30; // dakika
const UNASSIGNED_COLOR = "#6B6A73";

function relativeLabel(selected: string, today: string) {
  const diff = differenceInCalendarDays(fromDateKey(selected), fromDateKey(today));
  if (diff === 0) return "Bugün";
  if (diff === 1) return "Yarın";
  if (diff === -1) return "Dün";
  if (diff > 1 && diff < 7) return `${diff} gün sonra`;
  if (diff < -1 && diff > -7) return `${-diff} gün önce`;
  return null;
}

/**
 * Günün dikey saat akışı: her 30 dakika bir satır. Yatay sütun/taşma yok; aynı saatteki randevular
 * alt alta tam genişlikte kartlar olarak durur. Saat etiketine ya da boş satıra dokununca o saate
 * yeni randevu açılır; karta dokununca düzenlenir.
 */
export function DayTimeline({
  date,
  today,
  appointments,
  loading,
  staffFilter,
  onNew,
  onEdit,
}: {
  date: string;
  today: string;
  appointments: DayAppointment[];
  loading: boolean;
  staffFilter: string;
  onNew: (startMin: number) => void;
  onEdit: (appointment: DayAppointment) => void;
}) {
  const { staff } = useSalon();
  const nowMin = useNowMinutes();
  const isToday = date === today;

  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const filterStaff = staffById.get(staffFilter);

  const visible = useMemo(
    () => (filterStaff ? appointments.filter((a) => a.staff_id === filterStaff.id) : appointments),
    [appointments, filterStaff],
  );

  const slots = useMemo(() => {
    let start = WORK_START_MIN;
    let end = WORK_END_MIN;
    for (const a of visible) {
      start = Math.min(start, Math.floor(timeToMin(a.start_time) / 60) * 60);
      end = Math.max(end, Math.ceil(timeToMin(a.end_time) / 60) * 60);
    }
    return Array.from({ length: Math.max(1, (end - start) / SLOT) }, (_, i) => start + i * SLOT);
  }, [visible]);

  const activeCount = visible.filter((a) => a.status !== "cancelled").length;

  // Gün değişince (veya ilk yüklemede) anlamlı saate kaydır: bugünse şimdiki saat, değilse ilk randevu
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (loading || scrolledFor.current === date) return;
    scrolledFor.current = date;
    const raw =
      isToday && nowMin !== null
        ? Math.floor(nowMin / SLOT) * SLOT
        : visible[0]
          ? Math.floor(timeToMin(visible[0].start_time) / SLOT) * SLOT
          : WORK_START_MIN;
    // Görünen satırların içine sıkıştır (ör. gece 23:00'te açılırsa son satıra)
    const target = Math.min(Math.max(raw, slots[0]), slots[slots.length - 1]);
    document
      .getElementById(`slot-${target}`)
      ?.scrollIntoView({ block: "center", behavior: "instant" as ScrollBehavior });
  }, [loading, date, isToday, nowMin, visible, slots]);

  const rel = relativeLabel(date, today);

  return (
    <section className="flex-1 px-4 pt-4 pb-32">
      <div className="mb-3 flex items-end justify-between gap-3 px-1">
        <div>
          <h2 className="text-lg font-semibold">{formatTr(date, "d MMMM, EEEE")}</h2>
          {rel && <p className="text-sm text-gold">{rel}</p>}
        </div>
        <p className="text-sm text-muted-foreground">
          {loading ? "…" : activeCount ? `${activeCount} randevu` : "Randevu yok"}
          {filterStaff && (
            <span className="ml-2 inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full" style={{ backgroundColor: filterStaff.color_hex }} />
              {filterStaff.name}
            </span>
          )}
        </p>
      </div>

      {loading ? (
        <TimelineSkeleton />
      ) : (
        <ol>
          {slots.map((slot) => {
            const starting = visible.filter((a) => {
              const s = timeToMin(a.start_time);
              return s >= slot && s < slot + SLOT;
            });
            const ongoing = visible.filter(
              (a) =>
                a.status !== "cancelled" && timeToMin(a.start_time) < slot && timeToMin(a.end_time) > slot,
            );
            const isPast = isToday && nowMin !== null && slot + SLOT <= nowMin;
            const hasNow = isToday && nowMin !== null && nowMin >= slot && nowMin < slot + SLOT;
            const fullHour = slot % 60 === 0;

            return (
              <li key={slot} id={`slot-${slot}`} className="relative flex gap-2">
                {/* Saat etiketi: dokununca bu saate yeni randevu */}
                <button
                  type="button"
                  onClick={() => onNew(slot)}
                  aria-label={`${minToHHMM(slot)} için yeni randevu`}
                  className={cn(
                    "w-14 shrink-0 rounded-xl pt-3.5 pr-1 text-right text-sm tabular-nums active:bg-muted",
                    fullHour ? "font-semibold text-foreground" : "text-muted-foreground",
                    isPast && "opacity-45",
                  )}
                >
                  {minToHHMM(slot)}
                </button>

                <div
                  className={cn(
                    "min-w-0 flex-1 space-y-2 border-t py-2",
                    fullHour ? "border-border" : "border-border/40 border-dashed",
                  )}
                >
                  {hasNow && nowMin !== null && <NowLine nowMin={nowMin} />}

                  {starting.map((a) => (
                    <AppointmentCard
                      key={a.id}
                      appointment={a}
                      staff={a.staff_id ? staffById.get(a.staff_id) : undefined}
                      onEdit={() => onEdit(a)}
                    />
                  ))}

                  {starting.length === 0 && (
                    <button
                      type="button"
                      onClick={() => onNew(slot)}
                      className={cn(
                        "group flex h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-sm transition-colors active:bg-muted",
                        isPast ? "text-muted-foreground/40" : "text-muted-foreground/70",
                      )}
                    >
                      {ongoing.length > 0 ? (
                        <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
                          {ongoing.slice(0, 3).map((a) => (
                            <span
                              key={a.id}
                              className="h-6 w-1 shrink-0 rounded-full"
                              style={{
                                backgroundColor: a.staff_id
                                  ? (staffById.get(a.staff_id)?.color_hex ?? UNASSIGNED_COLOR)
                                  : UNASSIGNED_COLOR,
                              }}
                            />
                          ))}
                          <span className="truncate">
                            {ongoing.map((a) => a.customer?.full_name ?? "Randevu").join(", ")} devam ediyor
                          </span>
                        </span>
                      ) : (
                        <span className="flex-1" />
                      )}
                      <Plus className="size-5 shrink-0 opacity-60 group-active:opacity-100" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
          {/* Kapanış saati */}
          <li className="flex gap-2" aria-hidden>
            <span className="w-14 shrink-0 pt-2 pr-1 text-right text-sm font-semibold text-muted-foreground tabular-nums">
              {minToHHMM(slots[slots.length - 1] + SLOT)}
            </span>
            <span className="flex-1 border-t border-border pt-2 text-sm text-muted-foreground/60">Gün sonu</span>
          </li>
        </ol>
      )}
    </section>
  );
}

function NowLine({ nowMin }: { nowMin: number }) {
  return (
    <div className="flex items-center gap-2" aria-label="Şu an">
      <span className="rounded-full bg-gold px-2 py-0.5 text-xs font-semibold text-primary-foreground tabular-nums">
        {minToHHMM(nowMin)}
      </span>
      <span className="h-px flex-1 bg-gold/70" />
    </div>
  );
}

function AppointmentCard({
  appointment: a,
  staff,
  onEdit,
}: {
  appointment: DayAppointment;
  staff: Staff | undefined;
  onEdit: () => void;
}) {
  const start = timeToMin(a.start_time);
  const end = timeToMin(a.end_time);
  const color = staff?.color_hex ?? UNASSIGNED_COLOR;
  const cancelled = a.status === "cancelled";
  const completed = a.status === "completed";
  const phone = a.customer?.phone;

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
        <p className={cn("mt-0.5 truncate text-base font-semibold", cancelled && "line-through")}>
          {a.customer?.full_name ?? "İsimsiz müşteri"}
        </p>
        <p className="truncate text-sm text-muted-foreground">
          {a.service_name || "İşlem belirtilmedi"}
          <span aria-hidden> · </span>
          <span style={staff ? { color } : undefined}>{staff?.name ?? "Atanmamış"}</span>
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

function TimelineSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex gap-2">
          <div className="h-5 w-14 shrink-0 animate-pulse rounded bg-surface" />
          <div className="h-16 flex-1 animate-pulse rounded-2xl bg-surface" />
        </div>
      ))}
    </div>
  );
}
