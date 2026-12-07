"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useToday } from "@/hooks/use-today";
import { useSalon } from "./salon-provider";

type CalendarContextValue = {
  /** Bugün ("yyyy-MM-dd", Türkiye saati); hydration öncesi null */
  today: string | null;
  /** Seçili gün; kullanıcı seçmediyse bugün. Geçmiş arşivdeyken bugünden öncesi seçilemez. Hydration öncesi null. */
  selectedDate: string | null;
  setSelectedDate: (key: string) => void;
  goToday: () => void;
  /** "all" ya da staff.id */
  staffFilter: string;
  setStaffFilter: (id: string) => void;
  /**
   * Geçmiş randevular görünür mü? Varsayılan kapalı: günü geçen randevular silinmez, yalnızca
   * takvim / arama / müşteri geçmişinde gizlenir. Yalnızca admin/patron açabilir (Yönetim → Arşiv).
   */
  showPast: boolean;
  setShowPast: (show: boolean) => void;
  /** Görünür en erken gün: geçmiş gizliyken bugün, açıkken null (sınırsız). */
  minDate: string | null;
};

const CalendarContext = createContext<CalendarContextValue | null>(null);

// Cihaz başına tercih (localStorage) — sekmeler/yeniden açılış arasında korunur
const SHOW_PAST_KEY = "randevu:show-past";
const showPastListeners = new Set<() => void>();

function subscribeShowPast(onChange: () => void) {
  showPastListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    showPastListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readShowPast() {
  try {
    return window.localStorage.getItem(SHOW_PAST_KEY) === "1";
  } catch {
    return false;
  }
}

function writeShowPast(show: boolean) {
  try {
    if (show) window.localStorage.setItem(SHOW_PAST_KEY, "1");
    else window.localStorage.removeItem(SHOW_PAST_KEY);
  } catch {
    // gizli sekme vb. — tercih yalnızca bu oturumda geçerli olmaz, varsayılan (kapalı) kalır
  }
  showPastListeners.forEach((l) => l());
}

/** Sekmeler arasında geçişte seçili gün ve personel filtresi korunur. */
export function CalendarProvider({ children }: { children: ReactNode }) {
  const { isManager } = useSalon();
  const today = useToday();
  const [picked, setPicked] = useState<string | null>(null);
  const [staffFilter, setStaffFilter] = useState("all");
  const storedShowPast = useSyncExternalStore(subscribeShowPast, readShowPast, () => false);

  // Personel (staff) rolü arşivi açamaz; tercih yalnızca yöneticide etkilidir
  const showPast = isManager && storedShowPast;
  const minDate = showPast ? null : today;
  const setShowPast = useCallback((show: boolean) => writeShowPast(show), []);

  const value = useMemo<CalendarContextValue>(() => {
    // Arşiv kapalıyken geçmiş bir gün seçili kalmışsa (ör. anahtar kapatıldı, gece yarısı geçti) bugüne dön
    const selectedDate = picked && (!minDate || picked >= minDate) ? picked : today;
    return {
      today,
      selectedDate,
      setSelectedDate: (key: string) => setPicked(minDate && key < minDate ? null : key),
      goToday: () => setPicked(null),
      staffFilter,
      setStaffFilter,
      showPast,
      setShowPast,
      minDate,
    };
  }, [today, picked, staffFilter, showPast, setShowPast, minDate]);

  return <CalendarContext.Provider value={value}>{children}</CalendarContext.Provider>;
}

export function useCalendar() {
  const ctx = useContext(CalendarContext);
  if (!ctx) throw new Error("useCalendar, CalendarProvider içinde kullanılmalı");
  return ctx;
}
