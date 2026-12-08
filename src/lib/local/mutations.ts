"use client";

import type { Appointment, Customer, Profile, Service, Staff } from "@/lib/database.types";
import { defaultServiceId, missingDefaultServices, RETIRED_DEFAULT_SERVICES } from "@/lib/services";
import { emitChange } from "./bus";
import { getMeta, newId, req, setMeta, txGet, withTx, type DataTable, type OutboxOp, type RowOf, type StoreName } from "./db";
import { EDITABLE, enqueue, opsForRow, pickFields } from "./outbox";
import { readSession } from "./session";
import { requestSync } from "./sync-engine";

/**
 * Tüm yazmalar buradan geçer (Optimistic UI): satır IndexedDB'ye ve işlem `outbox_queue`'ya TEK bir
 * işlemde yazılır; ekran anında güncellenir, eşitleme motoru internet olunca sunucuya iletir.
 */

export { EDITABLE };

function defaults(table: DataTable): Record<string, unknown> {
  const s = readSession();
  const now = new Date().toISOString();
  const salon_id = s?.salon_id ?? null;
  switch (table) {
    case "appointments":
      return {
        salon_id,
        customer_id: null,
        staff_id: null,
        service_name: null,
        deposit_amount: 0,
        notes: null,
        status: "scheduled",
        // İmza sunucuda tetikleyiciyle yazılır; çevrimdışı görünüm için şimdiden doldurulur
        created_by_user_id: s?.user_id ?? null,
        created_by_name: s?.display_name || s?.full_name || null,
        created_at: now,
        updated_at: now,
      };
    case "customers":
      return { salon_id, phone: null, notes: null, created_at: now };
    case "services":
      return { salon_id, default_duration_min: 30, default_price: 0, sort_order: 0, is_active: true, created_at: now };
    case "staff":
      return { salon_id, color_hex: "#D4AF37", is_active: true, sort_order: 0, profile_id: null, created_at: now };
    case "profiles":
      return {};
  }
}

const pick = pickFields;

const same = (a: unknown, b: unknown) => a === b || (a == null && b == null) || (typeof a === "number" && Number(b) === a);

type SaveOptions = { allowOverlap?: boolean };

async function saveRow<T extends DataTable>(
  table: T,
  id: string | null,
  fields: Partial<RowOf<T>>,
  opts: SaveOptions = {},
): Promise<RowOf<T>> {
  const row = await withTx([table, "outbox_queue"], "readwrite", async (tx) => {
    const store = tx.objectStore(table);
    const current = id ? await txGet<Record<string, unknown>>(tx, table, id) : undefined;
    const editable = EDITABLE[table];

    if (!current) {
      const created = { ...defaults(table), ...fields, id: id ?? newId() } as Record<string, unknown>;
      await req(store.put(created));
      await enqueue(tx, {
        table,
        kind: "insert",
        row_id: created.id as string,
        payload: pick(created, ["id", ...editable]),
        base_updated_at: null,
        allow_overlap: opts.allowOverlap,
      });
      return created;
    }

    const diff: Record<string, unknown> = {};
    for (const k of editable) {
      if (k in fields && !same((fields as Record<string, unknown>)[k], current[k])) {
        diff[k] = (fields as Record<string, unknown>)[k];
      }
    }
    const next = { ...current, ...diff };
    if (Object.keys(diff).length > 0) {
      await req(store.put(next));
      await enqueue(tx, {
        table,
        kind: "update",
        row_id: current.id as string,
        payload: diff,
        // updated_at yerelde hiç değiştirilmez → her zaman sunucunun bildiğimiz son değeri
        base_updated_at: (current.updated_at as string | undefined) ?? null,
        allow_overlap: opts.allowOverlap,
      });
    }
    return next;
  });
  emitChange([table, "outbox_queue"]);
  requestSync();
  return row as RowOf<T>;
}

async function deleteRow(table: DataTable, id: string) {
  const cascade: DataTable | null = table === "customers" || table === "staff" ? "appointments" : null;
  const stores: StoreName[] = [table, "outbox_queue", ...(cascade ? [cascade] : [])];
  await withTx(stores, "readwrite", async (tx) => {
    const current = await txGet<Record<string, unknown>>(tx, table, id);
    await req(tx.objectStore(table).delete(id));
    await enqueue(tx, {
      table,
      kind: "delete",
      row_id: id,
      payload: {},
      base_updated_at: (current?.updated_at as string | undefined) ?? null,
    });

    // Sunucudaki `on delete set null` davranışının yerel karşılığı
    if (cascade) {
      const col = table === "customers" ? "customer_id" : "staff_id";
      const appts = tx.objectStore("appointments");
      const rows = (await req(appts.getAll())) as Appointment[];
      for (const a of rows) {
        if (a[col] === id) await req(appts.put({ ...a, [col]: null }));
      }
      // Bekleyen randevu işlemleri silinen kayda başvurmasın (ör. çevrimdışı oluşturulup silinen müşteri)
      const queue = tx.objectStore("outbox_queue");
      const ops = (await req(queue.getAll())) as OutboxOp[];
      for (const op of ops) {
        if (op.table === "appointments" && op.payload[col] === id) {
          await req(queue.put({ ...op, payload: { ...op.payload, [col]: null } }));
        }
      }
    }
  });
  emitChange(stores);
  requestSync();
}

// ---------------------------------------------------------------------------------------------
// Tabloya özel kısayollar

export type AppointmentFields = Pick<
  Appointment,
  | "customer_id"
  | "staff_id"
  | "service_name"
  | "appointment_date"
  | "start_time"
  | "end_time"
  | "deposit_amount"
  | "notes"
  | "status"
>;

export const saveAppointment = (id: string | null, fields: Partial<AppointmentFields>, opts?: SaveOptions) =>
  saveRow("appointments", id, fields, opts) as Promise<Appointment>;
export const deleteAppointment = (id: string) => deleteRow("appointments", id);

export const saveCustomer = (id: string | null, fields: Partial<Pick<Customer, "full_name" | "phone" | "notes">>) =>
  saveRow("customers", id, fields) as Promise<Customer>;
export const deleteCustomer = (id: string) => deleteRow("customers", id);

export const saveService = (
  id: string | null,
  fields: Partial<Pick<Service, "name" | "default_duration_min" | "default_price" | "sort_order" | "is_active">>,
) => saveRow("services", id, fields) as Promise<Service>;
export const deleteService = (id: string) => deleteRow("services", id);

/**
 * Salonda adıyla bulunmayan hazır işlemleri ekler (yalnızca admin/patron; RLS de böyle). Kimlikler salon + ad'dan
 * türetilir → iki cihaz çevrimdışıyken aynı anda eklese de sunucuda tek kayıt olur. Eklenen sayıyı döndürür.
 */
const RETIRED_FLAG = "retiredDefaultServices:v1";

/**
 * Hazır listeden çıkarılan işlemleri (RETIRED_DEFAULT_SERVICES) bu cihazda BİR KEZ pasife alır — yalnızca seed ile
 * sabit kimlikle eklenmiş olanları (elle eklenen aynı adlı işleme dokunmaz). Yönetici sonradan yeniden aktif
 * yaparsa tekrar kapatılmaz. İlk eşitlemeden sonra çağrılmalı (liste boşken bayrak yazılmaz).
 */
export async function retireDefaultServices(existing: readonly Service[]): Promise<number> {
  const salonId = readSession()?.salon_id;
  if (!salonId || existing.length === 0 || (await getMeta(RETIRED_FLAG))) return 0;
  let n = 0;
  for (const name of RETIRED_DEFAULT_SERVICES) {
    const id = await defaultServiceId(salonId, name);
    const row = existing.find((s) => s.id === id);
    if (row && row.is_active !== false) {
      await saveService(id, { is_active: false });
      n += 1;
    }
  }
  await setMeta(RETIRED_FLAG, true);
  return n;
}

export async function addMissingDefaultServices(existing: readonly Service[]): Promise<number> {
  const salonId = readSession()?.salon_id;
  if (!salonId) throw new Error("Salon bilgisi yok");
  const missing = missingDefaultServices(existing);
  let order = existing.reduce((max, s) => Math.max(max, s.sort_order ?? 0), 0);
  let added = 0;
  for (const d of missing) {
    const id = await defaultServiceId(salonId, d.name);
    // Aynı hazır işlem sonradan yeniden adlandırılmışsa geri getirme
    if (existing.some((s) => s.id === id)) continue;
    order += 10;
    added += 1;
    await saveService(id, {
      name: d.name,
      default_duration_min: d.duration,
      default_price: 0,
      sort_order: order,
      is_active: true,
    });
  }
  return added;
}

export const saveStaff = (id: string | null, fields: Partial<Pick<Staff, "name" | "color_hex" | "sort_order">>) =>
  saveRow("staff", id, fields) as Promise<Staff>;
export const deleteStaff = (id: string) => deleteRow("staff", id);

/** Oturumdaki kullanıcının KENDİ görünen adı (RLS: profiles_update_self) */
export async function saveOwnDisplayName(profile: Profile, displayName: string) {
  await withTx(["profiles"], "readwrite", async (tx) => {
    const current = await txGet<Profile>(tx, "profiles", profile.id);
    if (!current) await req(tx.objectStore("profiles").put(profile));
  });
  return saveRow("profiles", profile.id, { display_name: displayName }) as Promise<Profile>;
}

/**
 * Sunucunun zaten onayladığı satırları (Server Action sonuçları) yerel veritabanına yazar;
 * kuyruğa bir şey eklemez.
 */
/**
 * Server Action sonucu dönen güncel satırı yerele yazar. Kayıtta gönderilmemiş yerel düzenleme varsa yerel
 * düzenlenebilir alanlar korunur ve bekleyen işlemlerin sürümü (base_updated_at) bu satıra taşınır — yoksa
 * kendi yaptığımız sunucu işlemi yüzünden yerel düzenleme yanlışlıkla "eski veri" çakışması sayılırdı.
 */
export async function putServerRows<T extends DataTable>(table: T, rows: RowOf<T>[]) {
  await withTx([table, "outbox_queue"], "readwrite", async (tx) => {
    const store = tx.objectStore(table);
    const queue = tx.objectStore("outbox_queue");
    for (const r of rows) {
      const row = r as Record<string, unknown>;
      const pending = await opsForRow(tx, table, row.id as string);
      if (!pending.length) {
        await req(store.put(row));
        continue;
      }
      const local = (await txGet<Record<string, unknown>>(tx, table, row.id as string)) ?? {};
      await req(store.put({ ...row, ...pick(local, EDITABLE[table]) }));
      for (const op of pending) {
        if (op.kind !== "insert" && !op.inflight) {
          await req(queue.put({ ...op, base_updated_at: (row.updated_at as string | undefined) ?? null }));
        }
      }
    }
  });
  emitChange([table, "outbox_queue"]);
}

/** Sunucu tarafında güncellenen tek bir alanı yerelde yansıtır (kuyruğa eklemeden) */
export async function patchLocalRow<T extends DataTable>(table: T, id: string, patch: Partial<RowOf<T>>) {
  await withTx([table], "readwrite", async (tx) => {
    const current = await txGet<RowOf<T>>(tx, table, id);
    if (current) await req(tx.objectStore(table).put({ ...current, ...patch }));
  });
  emitChange([table]);
}
