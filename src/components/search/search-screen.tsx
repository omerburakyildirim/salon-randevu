"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarSearch, Search, SearchX, X } from "lucide-react";
import { toast } from "sonner";
import { useCalendar } from "@/components/app/calendar-provider";
import { useSalon } from "@/components/app/salon-provider";
import { AppointmentCard } from "@/components/appointments/appointment-card";
import { AppointmentSheet } from "@/components/appointments/appointment-sheet";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { attachCustomers } from "@/lib/appointments";
import type { DayAppointment } from "@/lib/database.types";
import { formatTr, relativeDayLabel } from "@/lib/dates";
import { customerFilter, sanitizeQuery } from "@/lib/search";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const LIMIT = 200;
const LIVE_TABLES = ["appointments", "customers"] as const;

type Range = "upcoming" | "past" | "all" | "custom";

const RANGES: { value: Range; label: string }[] = [
  { value: "upcoming", label: "Yaklaşan" },
  { value: "past", label: "Geçmiş" },
  { value: "all", label: "Tümü" },
  { value: "custom", label: "Tarih aralığı" },
];

type Params = {
  term: string;
  range: Range;
  from: string;
  to: string;
  today: string;
  /** Geçmiş arşivdeyken bugün: bundan önceki randevular sorgulanmaz */
  minDate: string | null;
  reload: number;
};
const paramsKey = (p: Params) => JSON.stringify(p);

type SheetState = { open: boolean; key: number; appointment: DayAppointment | null };

/**
 * Ara / Uzak: müşteri adı, telefon, işlem veya not ile; yaklaşan / geçmiş / tarih aralığında
 * tüm randevular. Sonuçlar güne göre gruplanır; gün başlığı takvimde o günü açar.
 */
export function SearchScreen() {
  const supabase = createClient();
  const router = useRouter();
  const { profile, staff } = useSalon();
  const { today, setSelectedDate, showPast } = useCalendar();

  const [text, setText] = useState("");
  const [pickedRange, setRange] = useState<Range>("upcoming");
  // Geçmiş arşivdeyken "Geçmiş" filtresi yok
  const range: Range = !showPast && pickedRange === "past" ? "upcoming" : pickedRange;
  const ranges = showPast ? RANGES : RANGES.filter((r) => r.value !== "past");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ key: string; items: DayAppointment[] } | null>(null);
  const [sheet, setSheet] = useState<SheetState>({ open: false, key: 0, appointment: null });

  const term = sanitizeQuery(text);
  const minDate = showPast ? null : today;
  const params: Params | null = today ? { term, range, from, to, today, minDate, reload } : null;
  const key = params ? paramsKey(params) : null;

  useLiveRefresh("search", LIVE_TABLES, profile?.salon_id ?? null, () => setReload((r) => r + 1));

  useEffect(() => {
    if (!params || !key) return;
    let cancelled = false;
    const id = window.setTimeout(async () => {
      let query = supabase.from("appointments").select("*");

      if (params.term) {
        const { data: matches } = await supabase
          .from("customers")
          .select("id")
          .or(customerFilter(params.term))
          .limit(100);
        const parts = [`service_name.ilike.%${params.term}%`, `notes.ilike.%${params.term}%`];
        const ids = (matches ?? []).map((c) => c.id);
        if (ids.length) parts.push(`customer_id.in.(${ids.join(",")})`);
        query = query.or(parts.join(","));
      }

      if (params.range === "upcoming") query = query.gte("appointment_date", params.today);
      if (params.range === "past") query = query.lt("appointment_date", params.today);
      if (params.range === "custom") {
        if (params.from) query = query.gte("appointment_date", params.from);
        if (params.to) query = query.lte("appointment_date", params.to);
      }
      // Arşiv: günü geçen randevular silinmez, yalnızca listeden gizlenir
      if (params.minDate && params.range !== "upcoming") query = query.gte("appointment_date", params.minDate);

      const ascending = params.range !== "past";
      const { data, error } = await query
        .order("appointment_date", { ascending })
        .order("start_time", { ascending })
        .limit(LIMIT);
      if (cancelled) return;
      if (error) {
        toast.error("Arama yapılamadı", { description: error.message });
        setResult({ key, items: [] });
        return;
      }
      const items = await attachCustomers(supabase, data);
      if (!cancelled) setResult({ key, items });
    }, params.term ? 250 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
    // params, key'den türetilir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, supabase]);

  const loading = result === null || result.key !== key;
  const items = useMemo(() => result?.items ?? [], [result]);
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
          onSaved={() => setReload((r) => r + 1)}
          onDeleted={(id) =>
            setResult((prev) => prev && { ...prev, items: prev.items.filter((a) => a.id !== id) })
          }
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
