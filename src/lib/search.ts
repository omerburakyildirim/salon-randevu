/** PostgREST `or()` filtresini bozabilecek karakterleri temizler */
export const sanitizeQuery = (q: string) => q.replace(/[,()%*\\]/g, " ").trim();

/** Kullanıcı aramasından `or()` için müşteri filtresi (ad + telefon; telefon rakamlarla da eşleşir) */
export function customerFilter(term: string) {
  const parts = [`full_name.ilike.%${term}%`, `phone.ilike.%${term}%`];
  const digits = term.replace(/\D/g, "");
  if (digits.length >= 3 && digits !== term) parts.push(`phone.ilike.%${digits}%`);
  return parts.join(",");
}
