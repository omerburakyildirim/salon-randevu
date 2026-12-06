import { addDays, format, parseISO } from "date-fns";
import { tr } from "date-fns/locale";

/** Uygulama genelinde tarih ayarları: Türkçe, hafta Pazartesi başlar. */
export const DATE_OPTS = { locale: tr, weekStartsOn: 1 } as const;

/** Date → "yyyy-MM-dd" (veritabanındaki `date` kolonuyla aynı biçim) */
export function toDateKey(date: Date) {
  return format(date, "yyyy-MM-dd");
}

/** "yyyy-MM-dd" → yerel saatle Date */
export function fromDateKey(key: string) {
  return parseISO(key);
}

export function addDaysToKey(key: string, days: number) {
  return toDateKey(addDays(fromDateKey(key), days));
}

export function formatTr(date: Date | string, pattern: string) {
  return format(typeof date === "string" ? fromDateKey(date) : date, pattern, DATE_OPTS);
}

/** "09:30:00" → "09:30" */
export function formatTime(time: string) {
  return time.slice(0, 5);
}
