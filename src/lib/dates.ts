import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { tr } from "date-fns/locale";

/** Uygulama genelinde tarih ayarları: Türkçe, hafta Pazartesi başlar. */
export const DATE_OPTS = { locale: tr, weekStartsOn: 1 } as const;

/** Salonun saat dilimi: "bugün" / "şu an" her cihazda Türkiye saatine göre hesaplanır. */
export const SALON_TIME_ZONE = "Europe/Istanbul";

const salonDateTimeFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: SALON_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function salonParts(date: Date) {
  const parts: Record<string, string> = {};
  for (const p of salonDateTimeFmt.formatToParts(date)) parts[p.type] = p.value;
  return parts;
}

/** Türkiye saatine göre bugünün anahtarı ("yyyy-MM-dd"), cihazın saat diliminden bağımsız. */
export function salonTodayKey(now: Date = new Date()) {
  const p = salonParts(now);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Türkiye saatine göre gece yarısından bu yana geçen dakika. */
export function salonNowMinutes(now: Date = new Date()) {
  const p = salonParts(now);
  return Number(p.hour) * 60 + Number(p.minute);
}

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
