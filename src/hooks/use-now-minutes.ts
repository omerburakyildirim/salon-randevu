"use client";

import { useSyncExternalStore } from "react";
import { salonNowMinutes } from "@/lib/dates";

function subscribe(onChange: () => void) {
  const id = window.setInterval(onChange, 30_000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(id);
    document.removeEventListener("visibilitychange", onChange);
  };
}

const getSnapshot = () => salonNowMinutes();
const getServerSnapshot = () => null;

/** Şu anki saat, Türkiye saatiyle (gece yarısından itibaren dakika). Prerender sırasında null. */
export function useNowMinutes() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
