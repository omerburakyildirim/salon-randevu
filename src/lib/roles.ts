import type { ProfileRole } from "@/lib/database.types";

/**
 * Katı rol hiyerarşisi: admin > patron > staff. Kaynak: supabase/schema.sql (`can_manage_profile`).
 * Bu dosya arayüz ve Server Action içindir; asıl sınır veritabanında (RLS) uygulanır.
 */
export const ROLE_LABEL: Record<ProfileRole, string> = {
  admin: "Admin",
  patron: "Patron",
  staff: "Personel",
};

/** Personel yönetimi ekranına erişebilir mi? */
export const isManagerRole = (role: ProfileRole | null | undefined) => role === "admin" || role === "patron";

/**
 * `actor`, `target` rolündeki bir hesabı yönetebilir mi (pasif/aktif, şifre)?
 * admin → admin olmayan herkes; patron → yalnızca staff; staff → kimse. Admin hesabına kimse dokunamaz.
 */
export function canManageRole(actor: ProfileRole | null | undefined, target: ProfileRole | null | undefined) {
  if (!target || target === "admin") return false;
  if (actor === "admin") return true;
  if (actor === "patron") return target === "staff";
  return false;
}
