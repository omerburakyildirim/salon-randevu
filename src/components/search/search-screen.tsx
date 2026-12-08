"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarSearch, Search, SearchX, X } from "lucide-react";
import { useCalendar } from "@/components/app/calendar-provider";
import { useSalon } from "@/components/app/salon-provider";
import { AppointmentCard } from "@/components/appointments/appointment-card";
import { AppointmentSheet } from "@/components/appointments/appointment-sheet";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { useLocalQuery } from "@/hooks/use-local-query";
import type { DayAppointment } from "@/lib/database.types";
import { formatTr, relativeDayLabel } from "@/lib/dates";
import { getAll, type StoreName } from "@/lib/local/db";
import { toLite } from "@/lib/local/queries";
import { cn } from "@/lib/utils";

const LIMIT = 200;
const LIVE_TABLES: readonly StoreName[] = ["appointments", "customers"];

type Range = "upcoming" | "past" | "all" | "custom";

const RANGES: { value: Range; label: string }[] = [
  { value: "upcoming", label: "Yaklaşan" },
  { value: "past", label: "Geçmiş" },
  { value: "all", label: "Tümü" },
  { value: "custom", label: "Tarih aralığı" },
];

type SheetState = { open: boolean; key: number; appointment: DayAppointment | null };

const fold = (s: string) => s.toLocaleLowerCase("tr");

async function loadSearchSource() {
  const [appointments, customers] = await Promise.all([getAll("appointments"), getAll("customers")]);
  return { appointments, customers: new Map(customers.map((c) => [c.id, toLite(c)])) };
}

/**
 * Ara / Uzak: müşteri adı, telefon, işlem veya not ile; yaklaşan / geçmiş / tarih aralığında
 * tüm randevular. Sonuçlar güne göre gruplanır; gün başlığı takvimde o günü açar.
 */
export function SearchScreen() {
  const router = useRouter();
  const { staff } = useSalon();
  const { today, setSelectedDate, showPast } = useCalendar();

  const [text, setText] = useState("");
  const [pickedRange, setRange] = useState<Range>("upcoming");
  // Geçmiş arşivdeyken "Geçmiş" filtresi yok
  const range: Range = !showPast && pickedRange === "past" ? "upcoming" : pickedRange;
  const ranges = showPast ? RANGES : RANGES.filter((r) => r.value !== "past");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sheet, setSheet] = useState<SheetState>({ open: false, key: 0, appointment: null });

  // Tüm randevular + müşteriler yerel veritabanından: arama internetsiz de anında çalışır
  const source = useLocalQuery(LIVE_TABLES, "all", loadSearchSource);
  const deferredText = useDeferredValue(text);
  const term = fold(deferredText.trim());
  const minDate = showPast ? null : today;

  const items = useMemo<DayAppointment[]>(() => {
    if (!source.data || !today) return [];
    const { appointments, customers } = source.data;
    const digits = term.replace(/\D/g, "");
    const customerMatches = new Set<string>();
    if (term) {
      for (const c of customers.values()) {
        const phone = c.phone ? c.phone.replace(/\D/g, "") : "";
        if (
          fold(c.full_name).includes(term) ||
          (c.phone ?? "").includes(term) ||
          (digits.length >= 3 && phone.includes(digits))
        ) {
          customerMatches.add(c.id);
        }
      }
    }
    const matches = appointments.filter((a) => {
      const d = a.appointment_date;
      if (range === "upcoming" && d < today) return false;
      if (range === "past" && d >= today) return false;
      if (range === "custom" && ((from && d < from) || (to && d > to))) return false;
      // Arşiv: günü geçen randevular silinmez, yalnızca listeden gizlenir
      if (minDate && d < minDate) return false;
      if (!term) return true;
      return (
        (a.customer_id !== null && customerMatches.has(a.customer_id)) ||
        fold(a.service_name ?? "").includes(term) ||
        fold(a.notes ?? "").includes(term)
      );
    });
    const ascending = range !== "past";
    matches.sort((x, y) => {
      const cmp = x.appointment_date.localeCompare(y.appointment_date) || x.start_time.localeCompare(y.start_time);
      return ascending ? cmp : -cmp;
    });
    return matches.slice(0, LIMIT).map((a) => ({
      ...a,
      customer: a.customer_id ? (customers.get(a.customer_id) ?? null) : null,
    }));
  }, [source.data, today, term, range, from, to, minDate]);

  const loading = source.loading || !today;
  const groups = useMemo(() => {
    const map = new Map<string, DayAppointment[]>();
    for (const a of items) {
      const list = map.get(a.appointment_date);
      if (list) list.push(a);
      else map.set(a.appointment_date, [a]);
    }
    return [...map.entries()];
  }, [items]);

  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);

  function showOnCalendar(date: string) {
    setSelectedDate(date);
    router.push("/");
  }

  const openEdit = (appointment: DayAppointment) =>
    setSheet((s) => ({ open: true, key: s.key + 1, appointment }));

  const activeCount = items.filter((a) => a.status !== "cancelled").length;

  return (
    <>
      <PageHeader title="Ara / Uzak" subtitle="Müşteri, telefon, işlem veya tarih" />

      <div className="space-y-3 px-5 pt-4">
        <label className="relative flex h-14 items-center rounded-2xl border border-border bg-card focus-within:border-gold/70">
          <Search className="pointer-events-none absolute left-4 size-5 text-muted-foreground" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="İsim, telefon veya işlem"
            aria-label="Ara"
            autoComplete="off"
            enterKeyHint="search"
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="h-full w-full rounded-2xl bg-transparent pr-12 pl-12 text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
          />
          {text && (
            <button
              type="button"
              onClick={() => setText("")}
              aria-label="Aramayı temizle"
              className="absolute right-1 grid size-12 place-items-center rounded-xl text-muted-foreground active:bg-muted"
            >
              <X className="size-5" />
            </button>
          )}
        </label>

        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 no-scrollbar">
          {ranges.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={range === r.value}
              onClick={() => setRange(r.value)}
              className={cn(
                "h-10 shrink-0 rounded-full border px-4 text-sm font-medium transition-colors",
                range === r.value
                  ? "border-gold bg-gold-soft text-gold"
                  : "border-border bg-card text-muted-foreground active:bg-muted",
              )}
            >
              {r.label}
            </button>
          ))}
        </div>

        {range === "custom" && (
          <div className="grid grid-cols-2 gap-2">
            <DateField
              label="Başlangıç"
              value={from}
              min={minDate ?? undefined}
              max={to || undefined}
              onChange={setFrom}
            />
            <DateField label="Bitiş" value={to} min={from || minDate || undefined} onChange={setTo} />
          </div>
        )}
      </div>

      <section className="flex-1 px-4 pt-5 pb-10">
        {loading ? (
          <ResultsSkeleton />
        ) : items.length === 0 ? (
          <EmptyState
            icon={term ? SearchX : CalendarSearch}
            title={term ? "Sonuç bulunamadı" : range === "upcoming" ? "Yaklaşan randevu yok" : "Randevu yok"}
            description={
              term
                ? "Yazımı kontrol edin ya da tarih filtresini “Tümü” yapın."
                : "Uzak bir tarihe randevu eklemek için Takvim'de ay/yıl başlığına dokunun."
            }
            className="mx-1"
          />
        ) : (
          <>
            <p className="mb-3 px-1 text-sm text-muted-foreground">
              {activeCount} randevu
              {items.length >= LIMIT && ` · ilk ${LIMIT} sonuç gösteriliyor`}
            </p>
            <div className="space-y-5">
              {groups.map(([date, list]) => {
                const rel = today ? relativeDayLabel(date, today) : null;
                return (
                  <div key={date} className="space-y-2">
                    <button
                      type="button"
                      onClick={() => showOnCalendar(date)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-1 py-1.5 text-left active:bg-muted"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{formatTr(date, "d MMMM yyyy, EEEE")}</span>
                        {rel && <span className="block text-sm text-gold">{rel}</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
                        Takvimde aç <ArrowRight className="size-4" />
                      </span>
                    </button>
                    {list.map((a) => (
                      <AppointmentCard
                        key={a.id}
                        appointment={a}
                        staff={a.staff_id ? staffById.get(a.staff_id) : undefined}
                        onEdit={() => openEdit(a)}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {sheet.appointment && (
        <AppointmentSheet
          key={sheet.key}
          open={sheet.open}
          onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
          appointment={sheet.appointment}
          defaultDate={sheet.appointment.appointment_date}
          presetStartMin={null}
          defaultStaffId={null}
          onShowDate={showOnCalendar}
        />
      )}
    </>
  );
}

function DateField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="relative flex h-14 flex-col justify-center rounded-2xl border border-border bg-card px-4">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("text-base font-medium", !value && "text-muted-foreground")}>
        {value ? formatTr(value, "d MMM yyyy") : "Seçin"}
      </span>
      <input
        type="date"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker?.();
          } catch {
            /* yerel davranış devam eder */
          }
        }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </label>
  );
}

function ResultsSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      <div className="h-5 w-40 animate-pulse rounded bg-surface" />
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl bg-surface" />
      ))}
    </div>
  );
}
