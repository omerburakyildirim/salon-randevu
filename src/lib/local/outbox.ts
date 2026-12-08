"use client";

import { req, type DataTable, type OutboxKind, type OutboxOp } from "./db";
import { readSession } from "./session";

/** İstemcinin sunucuya yazabildiği kolonlar (geri kalanı sunucu varsayılanı / tetikleyici) */
export const EDITABLE: Record<DataTable, readonly string[]> = {
  appointments: [
    "customer_id",
    "staff_id",
    "service_name",
    "appointment_date",
    "start_time",
    "end_time",
    "deposit_amount",
    "notes",
    "status",
  ],
  customers: ["full_name", "phone", "notes"],
  services: ["name", "default_duration_min", "default_price", "sort_order", "is_active"],
  staff: ["name", "color_hex", "sort_order"],
  profiles: ["display_name"],
};

export const pickFields = (row: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(keys.filter((k) => k in row).map((k) => [k, row[k]]));

/** Bir kaydın kuyruktaki işlemleri (FIFO sırasıyla). `tx` 'outbox_queue' deposunu içermeli. */
export async function opsForRow(tx: IDBTransaction, table: DataTable, rowId: string): Promise<OutboxOp[]> {
  const all = (await req(tx.objectStore("outbox_queue").index("by_row").getAll(rowId))) as OutboxOp[];
  return all.filter((o) => o.table === table).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

type EnqueueInput = {
  table: DataTable;
  kind: OutboxKind;
  row_id: string;
  payload: Record<string, unknown>;
  base_updated_at: string | null;
  allow_overlap?: boolean;
};

/**
 * Kuyruğa işlem ekler; aynı kayda ait bekleyen işlemleri birleştirir (coalescing):
 *  - insert + update(ler)       → tek insert (son değerlerle)
 *  - update + update            → tek update (ilk `base_updated_at` korunur → çakışma tespiti doğru kalır)
 *  - insert + delete            → ikisi de düşer (sunucu hiç görmedi)
 *  - update + delete            → tek delete
 * Şu an gönderilmekte olan (inflight) işleme dokunulmaz; arkasına yeni işlem eklenir ve
 * `base_updated_at` gönderim başarılı olunca sunucunun yeni değeriyle doldurulur.
 *
 * Sıra: personel/işlem/müşteri birleştirmeleri yerinde kalır (onlara başvuran randevular sonra gelir);
 * randevu birleştirmeleri kuyruğun sonuna taşınır (yeni seçilen, sonradan oluşturulmuş bir müşteriye
 * başvurabilir — FIFO'da müşteriden önce gitmesin).
 *
 * @returns "local-only" ise kayıt sunucuya hiç gitmeden kuyruktan temizlendi
 */
export async function enqueue(tx: IDBTransaction, input: EnqueueInput): Promise<"queued" | "merged" | "local-only" | "noop"> {
  const store = tx.objectStore("outbox_queue");
  const ops = await opsForRow(tx, input.table, input.row_id);
  const inflight = ops.some((o) => o.inflight);
  const last = [...ops].reverse().find((o) => !o.inflight);
  const now = new Date().toISOString();

  const fresh = (over: Partial<OutboxOp> = {}): OutboxOp => ({
    table: input.table,
    kind: input.kind,
    row_id: input.row_id,
    payload: input.payload,
    base_updated_at: input.base_updated_at,
    allow_overlap: input.allow_overlap ?? false,
    user_id: readSession()?.user_id ?? null,
    inflight: false,
    attempts: 0,
    last_error: null,
    created_at: now,
    ...over,
  });

  const replace = async (op: OutboxOp, moveToEnd: boolean) => {
    if (moveToEnd) {
      await req(store.delete(op.seq!));
      const copy = { ...op };
      delete copy.seq;
      await req(store.add(copy));
    } else {
      await req(store.put(op));
    }
  };

  if (input.kind === "insert") {
    if (last && last.kind !== "delete") {
      await replace({ ...last, payload: { ...last.payload, ...input.payload }, attempts: 0, last_error: null }, false);
      return "merged";
    }
    await req(store.add(fresh()));
    return "queued";
  }

  if (input.kind === "update") {
    if (Object.keys(input.payload).length === 0) return "noop";
    if (last?.kind === "delete") return "noop"; // silinmiş kayda düzenleme anlamsız
    if (last) {
      await replace(
        {
          ...last,
          payload: { ...last.payload, ...input.payload },
          allow_overlap: input.allow_overlap ?? last.allow_overlap,
          attempts: 0,
          last_error: null,
        },
        input.table === "appointments",
      );
      return "merged";
    }
    await req(store.add(fresh({ base_updated_at: inflight ? null : input.base_updated_at })));
    return "queued";
  }

  // delete
  if (last?.kind === "delete") return "noop";
  if (last?.kind === "insert" && !inflight) {
    // Oluşturulup henüz sunucuya gitmeden silindi → hiçbir şey gönderme
    for (const op of ops) await req(store.delete(op.seq!));
    return "local-only";
  }
  let base = inflight ? null : input.base_updated_at;
  if (last?.kind === "update") {
    base = last.base_updated_at;
    await req(store.delete(last.seq!));
  } else if (last?.kind === "insert") {
    await req(store.delete(last.seq!));
  }
  await req(store.add(fresh({ payload: {}, base_updated_at: base })));
  return "queued";
}
