"use client";

import { useEffect, useState } from "react";
import { readSession } from "./session";

/**
 * Son başarılı JSON yedek zamanı (cihaz + salon başına, localStorage). Belirli gün geçince Yönetim / Hesabım
 * (LocalBackupCard) ve Eşitleme ekranında sade bir hatırlatma gösterilir. Hiç yedek alınmamışsa süre, bu
 * cihazda hatırlatmanın ilk kontrol edildiği andan sayılır (yeni kurulumda hemen uyarı çıkmasın).
 */
export const BACKUP_REMINDER_DAYS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;
const EVENT = "randevu:backup-changed";
const key = (kind: "last" | "since") => `randevu:backup-${kind}:${readSession()?.salon_id ?? "none"}`;

function read(k: string): number | null {
  try {
    const v = window.localStorage.getItem(k);
    const n = v ? Date.parse(v) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function write(k: string, at: Date) {
  try {
    window.localStorage.setItem(k, at.toISOString());
  } catch {
    // depolama dolu / kapalı: hatırlatma yalnızca bu oturumda yanlış olabilir
  }
}

/** Başarılı JSON yedek indirildikten sonra çağrılır */
export function markBackupDone(at = new Date()) {
  write(key("last"), at);
  window.dispatchEvent(new Event(EVENT));
}

export type BackupReminder = {
  /** Son yedek zamanı (ms) — hiç alınmadıysa null */
  lastAt: number | null;
  /** Hatırlatma gösterilmeli mi */
  due: boolean;
  /** Son yedekten (ya da ilk kontrolden) bu yana geçen tam gün */
  days: number;
};

/** Render sırasında saat okunmaz (prerender kuralı): hesap useEffect içinde yapılır */
export function useBackupReminder(): BackupReminder | null {
  const [value, setValue] = useState<BackupReminder | null>(null);
  useEffect(() => {
    const compute = () => {
      const now = Date.now();
      const lastAt = read(key("last"));
      let since = lastAt ?? read(key("since"));
      if (since === null) {
        write(key("since"), new Date(now));
        since = now;
      }
      const days = Math.floor((now - since) / DAY_MS);
      setValue({ lastAt, due: days >= BACKUP_REMINDER_DAYS, days });
    };
    compute();
    window.addEventListener(EVENT, compute);
    window.addEventListener("storage", compute);
    const timer = setInterval(compute, 60 * 60 * 1000);
    return () => {
      window.removeEventListener(EVENT, compute);
      window.removeEventListener("storage", compute);
      clearInterval(timer);
    };
  }, []);
  return value;
}
