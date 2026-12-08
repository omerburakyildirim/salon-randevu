"use client";

import type { Appointment, Customer, Profile, Service, Staff } from "@/lib/database.types";

/**
 * Local-first veritabanı (IndexedDB). Tüm ekranlar buradan okur; yazmalar önce buraya + `outbox_queue`'ya
 * tek bir işlemde (atomik) gider, sonra eşitleme motoru (sync-engine.ts) Supabase'e iletir.
 *
 * Tablolar Supabase şemasının birebir kopyasıdır (supabase/schema.sql ↔ database.types.ts).
 */
export const DB_NAME = "salon-randevu";
const DB_VERSION = 1;

/** Sunucuyla eşitlenen veri tabloları */
export type DataTable = "appointments" | "customers" | "services" | "staff" | "profiles";
export type StoreName = DataTable | "outbox_queue" | "conflicts" | "meta";

export const DATA_TABLES: readonly DataTable[] = ["profiles", "staff", "services", "customers", "appointments"];

export type RowOf<T extends DataTable> = {
  appointments: Appointment;
  customers: Customer;
  services: Service;
  staff: Staff;
  profiles: Profile;
}[T];

export type OutboxKind = "insert" | "update" | "delete";

/** Sunucuya gönderilmeyi bekleyen tek bir yazma işlemi (FIFO: `seq` sırası) */
export type OutboxOp = {
  seq?: number;
  table: DataTable;
  kind: OutboxKind;
  row_id: string;
  /** insert: tüm alanlar; update: yalnızca değişen alanlar; delete: boş */
  payload: Record<string, unknown>;
  /**
   * İyimser eşzamanlılık: düzenleme başlarken bilinen sunucu `updated_at` değeri (randevu, müşteri, işlem, personel).
   * Sunucudaki satır bundan farklıysa başka bir cihaz daha yeni bir sürüm yazmıştır → çakışma.
   */
  base_updated_at: string | null;
  /**
   * İşlemi kuyruğa ekleyen hesap. Sunucuda imza (created_by) gönderen oturumdan yazılır; başka hesabın işlemi
   * açık onay olmadan GÖNDERİLMEZ (sync-engine: foreignPending). Eski kayıtlarda yok → oturumdaki hesap sayılır.
   */
  user_id?: string | null;
  /** Kullanıcı "Yine de kaydet" dedi → eşitlemede saat çakışması uyarısı üretme */
  allow_overlap: boolean;
  /** Şu an sunucuya gönderiliyor (birleştirme bu işleme dokunmaz) */
  inflight: boolean;
  attempts: number;
  last_error: string | null;
  created_at: string;
};

export type ConflictKind =
  /** Başka cihaz kaydı daha yeni bir `updated_at` ile değiştirdi */
  | "stale"
  /** Düzenlenen kayıt başka cihazda silinmiş */
  | "deleted"
  /** Sunucu işlemi reddetti (yetki, geçersiz veri …) */
  | "rejected"
  /** Kayıt gitti ama aynı personelin aynı saatinde başka randevu var (bilgi) */
  | "overlap";

export type ConflictRecord = {
  id: string;
  kind: ConflictKind;
  table: DataTable;
  row_id: string;
  op: OutboxOp;
  /** Bizim (gönderilemeyen) sürümümüz */
  local_row: Record<string, unknown> | null;
  /** Sunucudaki güncel satır (varsa) */
  server_row: Record<string, unknown> | null;
  /** overlap: çakışan randevular */
  related: Record<string, unknown>[];
  message: string;
  created_at: string;
};

export type MetaRecord = { key: string; value: unknown };

let dbPromise: Promise<IDBDatabase> | null = null;

export function isIndexedDbAvailable() {
  return typeof window !== "undefined" && "indexedDB" in window;
}

export function openDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) return Promise.reject(new Error("Bu tarayıcı yerel veritabanını desteklemiyor."));
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("appointments")) {
        const s = db.createObjectStore("appointments", { keyPath: "id" });
        s.createIndex("by_date", "appointment_date");
        s.createIndex("by_customer", "customer_id");
      }
      for (const name of ["customers", "services", "staff", "profiles"] as const) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("outbox_queue")) {
        const s = db.createObjectStore("outbox_queue", { keyPath: "seq", autoIncrement: true });
        s.createIndex("by_row", "row_id");
      }
      if (!db.objectStoreNames.contains("conflicts")) db.createObjectStore("conflicts", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Başka sekme şemayı yükseltmek / veritabanını silmek isterse bağlantıyı bırak
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error("Yerel veritabanı açılamadı"));
    };
    req.onblocked = () => {
      // Eski sürüm başka sekmede açık; onversionchange ile kapanınca devam eder
    };
  });
  return dbPromise;
}

/** IDBRequest → Promise */
export function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * Tek bir IndexedDB işlemi içinde çalışır; `fn` yalnızca IDB isteklerini beklemelidir (başka bir
 * ağ/zamanlayıcı beklemesi işlemi otomatik kapatır). İşlem tamamlanınca (commit) sonuç döner.
 */
export async function withTx<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Yerel işlem iptal edildi"));
  });
  let result: T;
  try {
    result = await fn(tx);
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // zaten bitmiş
    }
    await done.catch(() => {});
    throw err;
  }
  await done;
  return result;
}

export function getAll<T extends DataTable>(table: T): Promise<RowOf<T>[]> {
  return withTx([table], "readonly", (tx) => req(tx.objectStore(table).getAll() as IDBRequest<RowOf<T>[]>));
}

export function getRow<T extends DataTable>(table: T, id: string): Promise<RowOf<T> | undefined> {
  return withTx([table], "readonly", (tx) => req(tx.objectStore(table).get(id) as IDBRequest<RowOf<T> | undefined>));
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  const rec = await withTx(["meta"], "readonly", (tx) =>
    req(tx.objectStore("meta").get(key) as IDBRequest<MetaRecord | undefined>),
  );
  return rec?.value as T | undefined;
}

export function setMeta(key: string, value: unknown) {
  return withTx(["meta"], "readwrite", (tx) => req(tx.objectStore("meta").put({ key, value })));
}

/** Gönderilmemiş işlem ve çözülmemiş uyarı sayısı (motor çalışmıyorken de; ör. giriş ekranı) */
export async function localQueueStats(): Promise<{ pending: number; conflicts: number }> {
  if (!isIndexedDbAvailable()) return { pending: 0, conflicts: 0 };
  try {
    const [pending, conflicts] = await withTx(["outbox_queue", "conflicts"], "readonly", (tx) =>
      Promise.all([req(tx.objectStore("outbox_queue").count()), req(tx.objectStore("conflicts").count())]),
    );
    return { pending, conflicts };
  } catch {
    return { pending: 0, conflicts: 0 };
  }
}

/** Bir satırı belirli bir işlem içinde okur */
export function txGet<T>(tx: IDBTransaction, store: StoreName, key: IDBValidKey) {
  return req(tx.objectStore(store).get(key) as IDBRequest<T | undefined>);
}

/** Yerel veritabanını tamamen siler (yalnızca "Çıkış yap") */
export async function deleteLocalDatabase() {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await dbPromise;
    db?.close();
  } catch {
    // açılamamıştı
  }
  dbPromise = null;
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = () => resolve();
    r.onerror = () => resolve();
    r.onblocked = () => resolve(); // diğer sekmeler onversionchange ile kapanır
  });
}

/** Tarayıcı destekliyorsa kalıcı depolama ister (iOS/Android verileri kendiliğinden silmesin) */
export function requestPersistentStorage() {
  try {
    void navigator.storage?.persist?.();
  } catch {
    // desteklenmiyor
  }
}

/** Kalıcı istemci UUID'si (çevrimdışı oluşturulan kayıtlar için) */
export function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
