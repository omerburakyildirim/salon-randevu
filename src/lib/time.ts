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

/**
 * Randevular TEK bir başlangıç saatine bağlıdır (süre / bitiş seçimi yok). `appointments.end_time` şemada
 * zorunlu ve `end_time > start_time` olduğundan geriye dönük uyumluluk için otomatik doldurulur
 * (başlangıç + 30 dk, en geç 24:00). Arayüz end_time'ı hiçbir yerde göstermez / kullanmaz.
 */
export const APPOINTMENT_END_PAD_MIN = 30;

export function autoEndTime(startMin: number) {
  const end = Math.min(startMin + APPOINTMENT_END_PAD_MIN, 24 * 60);
  return end === 24 * 60 ? "24:00:00" : minToDbTime(end);
}

/** Aynı başlangıç saati mi? ("12:30" / "12:30:00") */
export const sameStartTime = (a: string, b: string) => a.slice(0, 5) === b.slice(0, 5);
