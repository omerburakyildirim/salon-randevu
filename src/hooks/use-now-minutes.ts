"use client";

import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  const id = window.setInterval(onChange, 30_000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.clearInterval(id);
    document.removeEventListener("visibilitychange", onChange);
  };
}

const getSnapshot = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};
const getServerSnapshot = () => null;

/** Şu anki saat (gece yarısından itibaren dakika). Prerender sırasında null. */
export function useNowMinutes() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
