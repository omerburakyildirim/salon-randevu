"use client";

import { useSyncExternalStore } from "react";
import { salonTodayKey } from "@/lib/dates";

function subscribe(onChange: () => void) {
  const id = window.setInterval(onChange, 60_000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(id);
    document.removeEventListener("visibilitychange", onChange);
  };
}

const getSnapshot = () => salonTodayKey();
const getServerSnapshot = () => null;

/**
 * Bugünün tarih anahtarı ("yyyy-MM-dd"), Türkiye saatine göre (cihaz saat diliminden bağımsız).
 * Prerender/hydration sırasında `null` döner (cacheComponents render içinde `new Date()` okunmasına
 * izin vermez). Gece yarısı kendiliğinden güncellenir.
 */
export function useToday() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
