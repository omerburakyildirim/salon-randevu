"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useToday } from "@/hooks/use-today";

type CalendarContextValue = {
  /** Bugün ("yyyy-MM-dd"); hydration öncesi null */
  today: string | null;
  /** Seçili gün; kullanıcı seçmediyse bugün. Hydration öncesi null. */
  selectedDate: string | null;
  setSelectedDate: (key: string) => void;
  goToday: () => void;
  /** "all" ya da staff.id */
  staffFilter: string;
  setStaffFilter: (id: string) => void;
};

const CalendarContext = createContext<CalendarContextValue | null>(null);

/** Sekmeler arasında geçişte seçili gün ve personel filtresi korunur. */
export function CalendarProvider({ children }: { children: ReactNode }) {
  const today = useToday();
  const [picked, setPicked] = useState<string | null>(null);
  const [staffFilter, setStaffFilter] = useState("all");

  const value = useMemo<CalendarContextValue>(
    () => ({
      today,
      selectedDate: picked ?? today,
      setSelectedDate: setPicked,
      goToday: () => setPicked(null),
      staffFilter,
      setStaffFilter,
    }),
    [today, picked, staffFilter],
  );

  return <CalendarContext.Provider value={value}>{children}</CalendarContext.Provider>;
}

export function useCalendar() {
  const ctx = useContext(CalendarContext);
  if (!ctx) throw new Error("useCalendar, CalendarProvider içinde kullanılmalı");
  return ctx;
}
