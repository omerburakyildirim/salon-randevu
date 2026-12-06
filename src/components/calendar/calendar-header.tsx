"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useCalendar } from "@/components/app/calendar-provider";
import { useSalon } from "@/components/app/salon-provider";
import { formatTr } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { MonthYearPicker } from "./month-year-picker";

export function CalendarHeader() {
  const { salon } = useSalon();
  const { today, selectedDate, setSelectedDate, goToday } = useCalendar();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerKey, setPickerKey] = useState(0);

  const isToday = selectedDate !== null && selectedDate === today;

  function openPicker() {
    setPickerKey((k) => k + 1); // her açılışta seçili tarihten başlasın
    setPickerOpen(true);
  }

  return (
    <div className="flex items-center justify-between gap-3 px-5 pt-3 pb-2">
      <button
        type="button"
        onClick={openPicker}
        disabled={!selectedDate}
        aria-label="Ay ve yıl seç"
        className="group -ml-2 flex min-w-0 items-center gap-2 rounded-2xl px-2 py-1 text-left active:bg-muted"
      >
        <div className="min-w-0">
          <p className="truncate text-xs font-medium tracking-[0.18em] text-muted-foreground uppercase">
            {salon?.name ?? "Salon"}
          </p>
          <p className="flex items-baseline gap-2 font-display text-[1.75rem] leading-tight font-semibold">
            {selectedDate ? (
              <>
                <span>{formatTr(selectedDate, "LLLL")}</span>
                <span className="text-gold">{formatTr(selectedDate, "yyyy")}</span>
              </>
            ) : (
              <span className="inline-block h-8 w-40 animate-pulse rounded-lg bg-surface" />
            )}
          </p>
        </div>
        <ChevronDown className="size-5 shrink-0 text-gold transition-transform group-active:translate-y-0.5" />
      </button>

      <button
        type="button"
        onClick={goToday}
        disabled={isToday || !selectedDate}
        className={cn(
          "h-10 shrink-0 rounded-full border px-4 text-sm font-semibold transition-all",
          isToday
            ? "border-border text-muted-foreground opacity-60"
            : "border-gold/60 bg-gold-soft text-gold active:scale-95",
        )}
      >
        Bugün
      </button>

      {selectedDate && today && (
        <MonthYearPicker
          key={pickerKey}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          selectedDate={selectedDate}
          today={today}
          onSelect={setSelectedDate}
        />
      )}
    </div>
  );
}
