import type { Service } from "@/lib/database.types";

/**
 * Çoklu işlem: randevunun işlemleri `appointments.service_name` kolonunda " + " ile birleştirilmiş
 * tek metin olarak saklanır ("Kesim + Keratin Bakım + Fön"). Şema / outbox değişmez, eski tek işlemli
 * ve serbest metinli kayıtlar olduğu gibi okunur. Bu yüzden işlem adları "+" içeremez.
 */
export const SERVICE_SEPARATOR = " + ";

/** Kayıtlı metni işlem adlarına ayırır (eski "Kesim+Fön" gibi boşluksuz yazımları da). */
export function splitServiceNames(value: string | null | undefined): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of value.split("+")) {
    const name = part.trim();
    const key = name.toLocaleLowerCase("tr");
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function joinServiceNames(names: readonly string[]): string | null {
  const clean = names.map((n) => n.trim()).filter(Boolean);
  return clean.length ? clean.join(SERVICE_SEPARATOR) : null;
}

/** Görüntüleme: "Kesim + Keratin Bakım + Fön" (eski "Kesim+Fön" yazımları da düzgün görünür) */
export const formatServiceNames = (value: string | null | undefined) =>
  splitServiceNames(value).join(SERVICE_SEPARATOR);

export const serviceKey = (name: string) => name.trim().toLocaleLowerCase("tr");

/** Hazır işlem listesi: sıra numarası, sonra ad. Eski kayıtlarda kolon yoksa 0 / aktif sayılır. */
export const compareServices = (a: Service, b: Service) =>
  (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name, "tr");

export const isServiceActive = (s: Service) => s.is_active !== false;

/** Temel kuaför işlemleri (varsayılan süre dk). SQL seed'i (`supabase/schema.sql`) ile aynı liste. */
export const DEFAULT_SERVICES: readonly { name: string; duration: number }[] = [
  { name: "Kesim", duration: 30 },
  { name: "Fön", duration: 30 },
  { name: "Dip Boya", duration: 60 },
  { name: "Komple Boya", duration: 90 },
  { name: "Röfle", duration: 120 },
  { name: "Ombre / Sombre", duration: 150 },
  { name: "Keratin Bakım", duration: 120 },
  { name: "Saç Bakımı", duration: 30 },
  { name: "Maşa / Şekillendirme", duration: 45 },
];

/**
 * Önceden hazır listede olup kaldırılan işlemler: seed ile (sabit kimlikle) eklenmiş kayıtları bir kez pasife
 * alınır (retireDefaultServices). Elle eklenen aynı adlı işleme dokunulmaz.
 */
export const RETIRED_DEFAULT_SERVICES: readonly string[] = ["Brezilya Fönü", "Manikür", "Pedikür", "Kaş / Bıyık"];

/** Varsayılanlardan salonda (adıyla) bulunmayanlar */
export function missingDefaultServices(services: readonly Service[]) {
  const have = new Set(services.map((s) => serviceKey(s.name)));
  return DEFAULT_SERVICES.filter((d) => !have.has(serviceKey(d.name)));
}

/**
 * Hazır işlem için salon + ad'dan türetilen sabit UUID: iki cihaz çevrimdışıyken aynı işlemi eklerse
 * sunucuda tek satır olur (ikinci insert 23505 → motor başarı sayar).
 */
export async function defaultServiceId(salonId: string, name: string): Promise<string> {
  const data = new TextEncoder().encode(`salon-randevu:service:${salonId}:${serviceKey(name)}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data)).slice(0, 16);
  hash[6] = (hash[6] & 0x0f) | 0x40; // sürüm 4 biçimi (Postgres uuid yalnızca biçime bakar)
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
