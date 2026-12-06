"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getDay, getDaysInMonth } from "date-fns";
import { CalendarCheck, ChevronLeft, ChevronRight } from "lucide-react";
import { AppSheet } from "@/components/common/app-sheet";
import { Button } from "@/components/ui/button";
import { formatTr, fromDateKey, toDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const MONTHS = Array.from({ length: 12 }, (_, m) => formatTr(new Date(2000, m, 1), "LLL"));
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => formatTr(new Date(2024, 0, 1 + i), "EEEEEE")); // 1 Ocak 2024 = Pazartesi

/**
 * Hızlı Ay & Yıl seçici: yıl çipleri (oklarla sınırsız ileri/geri), ay ızgarası ve gün ızgarası.
 * Bir güne dokununca o tarihe atlar ve kapanır.
 */
export function MonthYearPicker({
  open,
  onOpenChange,
  selectedDate,
  today,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedDate: string;
  today: string;
  onSelect: (key: string) => void;
}) {
  const sel = fromDateKey(selectedDate);
  const todayDate = fromDateKey(today);
  const [viewYear, setViewYear] = useState(sel.getFullYear());
  const [viewMonth, setViewMonth] = useState(sel.getMonth());

  const thisYear = todayDate.getFullYear();
  const years = useMemo(() => {
    const from = Math.min(thisYear - 1, viewYear);
    const to = Math.max(thisYear + 10, viewYear);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }, [thisYear, viewYear]);

  // Seçili yıl çipini görünür tut
  const yearRefs = useRef(new Map<number, HTMLButtonElement>());
  useEffect(() => {
    if (!open) return;
    const el = yearRefs.current.get(viewYear);
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [viewYear, open]);

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const lead = (getDay(first) + 6) % 7; // Pazartesi = 0
    const count = getDaysInMonth(first);
    return [
      ...Array.from({ length: lead }, () => null),
      ...Array.from({ length: count }, (_, i) => new Date(viewYear, viewMonth, i + 1)),
    ];
  }, [viewYear, viewMonth]);

  function pick(d: Date) {
    onSelect(toDateKey(d));
    onOpenChange(false);
  }

  function shiftMonth(delta: number) {
    const m = viewMonth + delta;
    setViewYear((y) => y + Math.floor(m / 12));
    setViewMonth(((m % 12) + 12) % 12);
  }

  const monthTitle = formatTr(new Date(viewYear, viewMonth, 1), "LLLL yyyy");

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Tarihe git"
      description="Yıl ve ay seçin, ardından güne dokunun"
      footer={
        <Button
          variant="outline"
          onClick={() => pick(todayDate)}
          className="h-12 w-full rounded-2xl text-base"
        >
          <CalendarCheck className="size-5 text-gold" /> Bugüne dön
        </Button>
      }
    >
      {/* Yıl */}
      <div className="-mx-5 flex items-center gap-1 px-3">
        <button
          type="button"
          aria-label="Önceki yıl"
          onClick={() => setViewYear((y) => y - 1)}
          className="grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground active:bg-muted"
        >
          <ChevronLeft className="size-5" />
        </button>
        <div className="no-scrollbar flex flex-1 gap-2 overflow-x-auto py-1">
          {years.map((y) => (
            <button
              key={y}
              ref={(el) => {
                if (el) yearRefs.current.set(y, el);
                else yearRefs.current.delete(y);
              }}
              type="button"
              onClick={() => setViewYear(y)}
              className={cn(
                "h-11 shrink-0 rounded-xl border px-4 text-base font-semibold tabular-nums transition-colors",
                y === viewYear
                  ? "border-gold bg-gold-soft text-gold"
                  : "border-border bg-surface-2 text-foreground active:bg-muted",
              )}
            >
              {y}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Sonraki yıl"
          onClick={() => setViewYear((y) => y + 1)}
          className="grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground active:bg-muted"
        >
          <ChevronRight className="size-5" />
        </button>
      </div>

      {/* Ay */}
      <div className="mt-4 grid grid-cols-6 gap-2">
        {MONTHS.map((name, m) => {
          const active = m === viewMonth;
          const isCurrent = m === todayDate.getMonth() && viewYear === thisYear;
          return (
            <button
              key={name}
              type="button"
              onClick={() => setViewMonth(m)}
              className={cn(
                "h-11 rounded-xl text-sm font-medium transition-colors",
                active
                  ? "bg-gold text-primary-foreground"
                  : cn("bg-surface-2 active:bg-muted", isCurrent && "text-gold"),
              )}
            >
              {name}
            </button>
          );
        })}
      </div>

      {/* Gün */}
      <div className="mt-5 rounded-2xl border border-border bg-background/40 p-3">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            aria-label="Önceki ay"
            onClick={() => shiftMonth(-1)}
            className="grid size-10 place-items-center rounded-xl text-muted-foreground active:bg-muted"
          >
            <ChevronLeft className="size-5" />
          </button>
          <p className="font-display text-lg font-semibold">{monthTitle}</p>
          <button
            type="button"
            aria-label="Sonraki ay"
            onClick={() => shiftMonth(1)}
            className="grid size-10 place-items-center rounded-xl text-muted-foreground active:bg-muted"
          >
            <ChevronRight className="size-5" />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((w) => (
            <span key={w} className="pb-1 text-xs font-medium text-muted-foreground uppercase">
              {w}
            </span>
          ))}
          {cells.map((d, i) => {
            if (!d) return <span key={`b${i}`} />;
            const key = toDateKey(d);
            const isSel = key === selectedDate;
            const isToday = key === today;
            return (
              <button
                key={key}
                type="button"
                onClick={() => pick(d)}
                className={cn(
                  "relative grid aspect-square place-items-center rounded-xl text-base tabular-nums transition-colors",
                  isSel
                    ? "bg-gold font-semibold text-primary-foreground"
                    : cn("active:bg-muted", isToday && "font-semibold text-gold ring-1 ring-gold/50"),
                )}
              >
                {d.getDate()}
              </button>
            );
          })}
        </div>
      </div>
    </AppSheet>
  );
}
