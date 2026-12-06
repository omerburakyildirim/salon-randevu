import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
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

/** "Bugün" / "Yarın" / "3 gün sonra"… ; bir haftadan uzaksa null */
export function relativeDayLabel(dateKey: string, todayKey: string) {
  const diff = differenceInCalendarDays(fromDateKey(dateKey), fromDateKey(todayKey));
  if (diff === 0) return "Bugün";
  if (diff === 1) return "Yarın";
  if (diff === -1) return "Dün";
  if (diff > 1 && diff < 7) return `${diff} gün sonra`;
  if (diff < -1 && diff > -7) return `${-diff} gün önce`;
  return null;
}
