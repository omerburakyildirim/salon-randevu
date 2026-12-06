"use client";

import { useSyncExternalStore } from "react";
import { toDateKey } from "@/lib/dates";

function subscribe(onChange: () => void) {
  const id = window.setInterval(onChange, 60_000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(id);
    document.removeEventListener("visibilitychange", onChange);
  };
}

const getSnapshot = () => toDateKey(new Date());
const getServerSnapshot = () => null;

/**
 * Bugünün tarih anahtarı ("yyyy-MM-dd"). Prerender/hydration sırasında `null` döner
 * (cacheComponents render içinde `new Date()` okunmasına izin vermez). Gece yarısı kendiliğinden güncellenir.
 */
export function useToday() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
