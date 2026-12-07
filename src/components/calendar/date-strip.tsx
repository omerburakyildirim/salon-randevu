"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { addDays, differenceInCalendarDays } from "date-fns";
import { useCalendar } from "@/components/app/calendar-provider";
import { addDaysToKey, formatTr, fromDateKey, toDateKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const ITEM_W = 56; // w-14
const STEP = ITEM_W + 8; // + gap-2
const PAD = 16; // px-4
const BUFFER = 45; // seçili günün iki yanında başlangıçta gösterilen gün sayısı
const EXTEND = 45; // kenara yaklaşınca eklenen gün sayısı
const EDGE = STEP * 8; // bu kadar kenara yaklaşınca genişlet

type Window = { start: string; count: number };

/**
 * Yatay kaydırılabilir, iki yöne sonsuz genişleyen gün şeridi.
 * Ay/Yıl seçiciyle uzak bir tarihe atlanınca pencere o tarihin etrafında yeniden kurulur.
 */
export function DateStrip() {
  const { today, selectedDate, setSelectedDate, minDate } = useCalendar();
  const scroller = useRef<HTMLDivElement>(null);
  const [win, setWin] = useState<Window | null>(null);
  const pendingPrepend = useRef(0);
  const extending = useRef(false);
  const centeredFor = useRef<string | null>(null);

  // Seçili gün pencerenin dışındaysa (ör. 2028'e atlandı) ya da pencere arşivlenen geçmişe taşıyorsa
  // pencereyi render sırasında yeniden kur. Geçmiş gizliyken şerit bugünden başlar.
  if (selectedDate) {
    const idx = win ? differenceInCalendarDays(fromDateKey(selectedDate), fromDateKey(win.start)) : -1;
    if (!win || idx < 0 || idx >= win.count || (minDate && win.start < minDate)) {
      const wanted = addDaysToKey(selectedDate, -BUFFER);
      const start = minDate && wanted < minDate ? minDate : wanted;
      const lead = differenceInCalendarDays(fromDateKey(selectedDate), fromDateKey(start));
      setWin({ start, count: lead + BUFFER + 1 });
    }
  }

  const days = useMemo(() => {
    if (!win) return [];
    const start = fromDateKey(win.start);
    return Array.from({ length: win.count }, (_, i) => addDays(start, i));
  }, [win]);

  // Başa gün eklendiyse kaydırma konumunu koru (içerik zıplamasın)
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pendingPrepend.current) {
      el.scrollLeft += pendingPrepend.current * STEP;
      pendingPrepend.current = 0;
    }
    extending.current = false;
  }, [win]);

  // Seçili gün değişince onu ortala (yakınsa yumuşak, uzaksa anında)
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !win || !selectedDate || centeredFor.current === selectedDate) return;
    const idx = differenceInCalendarDays(fromDateKey(selectedDate), fromDateKey(win.start));
    const target = PAD + idx * STEP + ITEM_W / 2 - el.clientWidth / 2;
    const isFirst = centeredFor.current === null;
    const far = Math.abs(el.scrollLeft - target) > el.clientWidth * 1.5;
    el.scrollTo({ left: target, behavior: isFirst || far ? "auto" : "smooth" });
    centeredFor.current = selectedDate;
  }, [selectedDate, win]);

  function onScroll() {
    const el = scroller.current;
    if (!el || !win || extending.current) return;
    if (el.scrollLeft < EDGE && (!minDate || win.start > minDate)) {
      // Geçmiş gizliyken bugünün öncesine genişleme
      const wanted = addDaysToKey(win.start, -EXTEND);
      const start = minDate && wanted < minDate ? minDate : wanted;
      const added = differenceInCalendarDays(fromDateKey(win.start), fromDateKey(start));
      extending.current = true;
      pendingPrepend.current = added;
      setWin((w) => w && { start, count: w.count + added });
    } else if (el.scrollLeft + el.clientWidth > el.scrollWidth - EDGE) {
      extending.current = true;
      setWin((w) => w && { ...w, count: w.count + EXTEND });
    }
  }

  if (!selectedDate || !win) return <DateStripSkeleton />;

  return (
    <div
      ref={scroller}
      onScroll={onScroll}
      className="no-scrollbar flex gap-2 overflow-x-auto overscroll-x-contain px-4 py-1"
      role="listbox"
      aria-label="Gün seçimi"
    >
      {days.map((d) => {
        const key = toDateKey(d);
        const selected = key === selectedDate;
        const isToday = key === today;
        const isSunday = d.getDay() === 0;
        const monthStart = d.getDate() === 1;
        return (
          <button
            key={key}
            type="button"
            role="option"
            aria-selected={selected}
            aria-label={formatTr(d, "d MMMM yyyy, EEEE")}
            onClick={() => setSelectedDate(key)}
            className={cn(
              "relative flex w-14 shrink-0 flex-col items-center gap-0.5 rounded-2xl border pt-2 pb-2 transition-all duration-200 select-none",
              selected
                ? "border-transparent bg-gradient-to-b from-[#E6C661] to-gold text-primary-foreground shadow-lg shadow-gold/25"
                : "border-border/60 bg-surface active:scale-95",
            )}
          >
            <span
              className={cn(
                "text-[11px] leading-4 font-medium tracking-wide uppercase",
                selected ? "text-primary-foreground/75" : monthStart ? "text-gold" : "text-muted-foreground",
                !selected && isSunday && !monthStart && "text-muted-foreground/60",
              )}
            >
              {monthStart ? formatTr(d, "LLL") : formatTr(d, "EEE")}
            </span>
            <span
              className={cn(
                "text-xl leading-7 font-semibold tabular-nums",
                !selected && isToday && "text-gold",
                !selected && isSunday && !isToday && "text-muted-foreground",
              )}
            >
              {d.getDate()}
            </span>
            <span
              className={cn(
                "size-1.5 rounded-full",
                isToday ? (selected ? "bg-primary-foreground" : "bg-gold") : "bg-transparent",
              )}
            />
          </button>
        );
      })}
    </div>
  );
}

function DateStripSkeleton() {
  return (
    <div className="flex gap-2 overflow-hidden px-4 py-1" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="h-[74px] w-14 shrink-0 animate-pulse rounded-2xl bg-surface" />
      ))}
    </div>
  );
}
