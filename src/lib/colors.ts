/** Koyu zeminde birbirinden net ayrışan personel renkleri */
export const STAFF_COLORS = [
  "#D4AF37", // altın
  "#F87171", // mercan kırmızı
  "#FB923C", // turuncu
  "#A3E635", // limon
  "#34D399", // zümrüt
  "#2DD4BF", // turkuaz
  "#38BDF8", // gök mavisi
  "#818CF8", // çivit
  "#C084FC", // lavanta
  "#F472B6", // pembe
] as const;

export function nextStaffColor(used: string[]) {
  const usedSet = new Set(used.map((c) => c.toUpperCase()));
  return STAFF_COLORS.find((c) => !usedSet.has(c.toUpperCase())) ?? STAFF_COLORS[used.length % STAFF_COLORS.length];
}

/** #RRGGBB + alfa (0–1) → #RRGGBBAA */
export function withAlpha(hex: string, alpha: number) {
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex}${a}`;
}
