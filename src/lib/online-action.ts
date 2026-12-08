"use client";

export const OFFLINE_ACTION_MESSAGE =
  "Bu işlem (giriş hesabı / şifre / erişim) sunucuda yapılır; internet bağlantısı gerekli.";

type Failure = { ok: false; error: string };

/**
 * Yalnızca çevrimiçi yapılabilen Server Action'lar (hesap aç, şifre, pasif/aktif) için sarmalayıcı.
 * Çevrimdışıyken ya da istek ağ hatasıyla düşerse fırlatmak yerine anlaşılır bir hata döner.
 * (Randevu / müşteri / personel / işlem kayıtları bunun yerine yerel kuyruktan geçer.)
 */
export async function runOnline<T extends { ok: boolean }>(action: () => Promise<T>): Promise<T | Failure> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return { ok: false, error: OFFLINE_ACTION_MESSAGE };
  try {
    return await action();
  } catch (err) {
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    return {
      ok: false,
      error: offline ? OFFLINE_ACTION_MESSAGE : `Sunucuya ulaşılamadı (${err instanceof Error ? err.message : String(err)}).`,
    };
  }
}
