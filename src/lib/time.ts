/** "09:30" / "09:30:00" → 570 (gece yarısından itibaren dakika) */
export function timeToMin(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** 570 → "09:30" */
export function minToHHMM(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** 570 → "09:30:00" (Postgres `time`) */
export function minToDbTime(min: number) {
  return `${minToHHMM(min)}:00`;
}

/**
 * Salonun takvimde gösterilen çalışma aralığı: 08:00 – 20:00 (12 saat).
 * Takvim satırları ve randevu formundaki saat ızgarası bu aralığa göre çizilir.
 * Aralık dışındaki mevcut bir randevu varsa gizlenmez; görünüm o randevuyu kapsayacak kadar genişler.
 */
export const WORK_START_MIN = 8 * 60;
export const WORK_END_MIN = 20 * 60;
