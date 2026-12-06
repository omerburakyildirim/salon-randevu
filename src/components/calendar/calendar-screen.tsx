"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useCalendar } from "@/components/app/calendar-provider";
import { useSalon } from "@/components/app/salon-provider";
import { AppointmentSheet } from "@/components/appointments/appointment-sheet";
import { useDayAppointments } from "@/hooks/use-day-appointments";
import type { DayAppointment } from "@/lib/database.types";
import { CalendarHeader } from "./calendar-header";
import { DateStrip } from "./date-strip";
import { DayTimeline } from "./day-timeline";
import { StaffFilter } from "./staff-filter";

type SheetState = {
  open: boolean;
  key: number;
  appointment: DayAppointment | null;
  presetStartMin: number | null;
};

export function CalendarScreen() {
  const { profile, activeStaff } = useSalon();
  const { today, selectedDate, setSelectedDate, staffFilter } = useCalendar();
  const day = useDayAppointments(selectedDate, profile?.salon_id ?? null);

  const [sheet, setSheet] = useState<SheetState>({
    open: false,
    key: 0,
    appointment: null,
    presetStartMin: null,
  });

  // key artırılır → form her açılışta temiz/ilgili kayıtla başlar
  const openNew = (presetStartMin: number | null) =>
    setSheet((s) => ({ open: true, key: s.key + 1, appointment: null, presetStartMin }));
  const openEdit = (appointment: DayAppointment) =>
    setSheet((s) => ({ open: true, key: s.key + 1, appointment, presetStartMin: null }));

  const filterIsStaff = activeStaff.some((s) => s.id === staffFilter);

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/85 pt-safe pb-3 backdrop-blur-xl">
        <CalendarHeader />
        <div className="space-y-2.5">
          <DateStrip />
          <StaffFilter />
        </div>
      </header>

      {selectedDate && today ? (
        <DayTimeline
          date={selectedDate}
          today={today}
          appointments={day.items}
          loading={day.loading}
          staffFilter={staffFilter}
          onNew={openNew}
          onEdit={openEdit}
        />
      ) : (
        <div className="flex-1" />
      )}

      {/* Sabit "+" butonu — alt menünün hemen üstünde, başparmak bölgesinde */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom)+1rem)] z-40 mx-auto flex max-w-2xl justify-end px-5">
        <button
          type="button"
          onClick={() => openNew(null)}
          disabled={!selectedDate}
          aria-label="Yeni randevu"
          className="pointer-events-auto grid size-16 place-items-center rounded-full bg-gradient-to-b from-[#E6C661] to-gold text-primary-foreground shadow-xl shadow-gold/30 ring-4 ring-background transition-transform active:scale-90 disabled:opacity-50"
        >
          <Plus className="size-8" strokeWidth={2.4} />
        </button>
      </div>

      {selectedDate && (
        <AppointmentSheet
          key={sheet.key}
          open={sheet.open}
          onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
          appointment={sheet.appointment}
          defaultDate={selectedDate}
          presetStartMin={sheet.presetStartMin}
          defaultStaffId={filterIsStaff ? staffFilter : null}
          onSaved={day.upsertLocal}
          onDeleted={day.removeLocal}
          onShowDate={setSelectedDate}
        />
      )}
    </>
  );
}
