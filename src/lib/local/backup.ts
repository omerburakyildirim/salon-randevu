"use client";

import { emitChange } from "./bus";
import {
  DATA_TABLES,
  req,
  txGet,
  withTx,
  type ConflictRecord,
  type DataTable,
  type OutboxOp,
  type StoreName,
} from "./db";
import { EDITABLE, enqueue, pickFields } from "./outbox";
import { readSession } from "./session";
import { requestSync } from "./sync-engine";

/**
 * Acil durum yerel yedeği (JSON). Uzun internet kesintisinde bir cihazın tüm yerel verisi ve
 * henüz gönderilmemiş işlemleri dosyaya alınır; başka cihaza aktarılınca:
 *  - o cihazda olmayan kayıtlar görüntülenmek üzere eklenir,
 *  - dosyadaki bekleyen işlemler (yeni müşteri/randevu, düzenleme, silme) bu cihazın kuyruğuna
 *    eklenir ve internet gelince sunucuya gider. Aynı işlem iki cihazdan da giderse sorun olmaz:
 *    insert'ler aynı UUID'yi taşır (ikinci gönderim "zaten var" → başarılı), düzenlemeler sürüm
 *    kontrolünden geçer.
 */
export const BACKUP_FORMAT = "salon-randevu-local-backup";
export const BACKUP_VERSION = 1;

export type LocalBackup = {
  format: typeof BACKUP_FORMAT;
  version: number;
  exported_at: string;
  salon_id: string | null;
  exported_by: { user_id: string | null; display_name: string | null };
  tables: Record<DataTable, Record<string, unknown>[]>;
  outbox: OutboxOp[];
  conflicts: ConflictRecord[];
};

export async function exportLocalBackup(): Promise<LocalBackup> {
  const s = readSession();
  const stores: StoreName[] = [...DATA_TABLES, "outbox_queue", "conflicts"];
  return withTx(stores, "readonly", async (tx) => {
    const tables = {} as Record<DataTable, Record<string, unknown>[]>;
    for (const t of DATA_TABLES) tables[t] = (await req(tx.objectStore(t).getAll())) as Record<string, unknown>[];
    const outbox = ((await req(tx.objectStore("outbox_queue").getAll())) as OutboxOp[]).sort(
      (a, b) => (a.seq ?? 0) - (b.seq ?? 0),
    );
    const conflicts = (await req(tx.objectStore("conflicts").getAll())) as ConflictRecord[];
    return {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exported_at: new Date().toISOString(),
      salon_id: s?.salon_id ?? null,
      exported_by: { user_id: s?.user_id ?? null, display_name: s?.display_name || s?.full_name || null },
      tables,
      outbox,
      conflicts,
    };
  });
}

export type ImportSummary = { added: number; updated: number; queued: number; skipped: number };

function parseBackup(text: string): LocalBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Dosya okunamadı (geçerli bir JSON değil).");
  }
  const b = data as Partial<LocalBackup>;
  if (b?.format !== BACKUP_FORMAT || typeof b.version !== "number" || !b.tables) {
    throw new Error("Bu dosya bir yerel yedek değil.");
  }
  if (b.version > BACKUP_VERSION) throw new Error("Yedek, uygulamanın daha yeni bir sürümüyle alınmış.");
  return b as LocalBackup;
}

const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Yalnızca ortak takvim verisi ve (yönetici ise) katalog işlemleri içe aktarılır; profiller asla */
const IMPORTABLE_OPS: readonly DataTable[] = ["customers", "appointments", "services", "staff"];

export async function importLocalBackup(text: string, opts: { isManager: boolean }): Promise<ImportSummary> {
  const backup = parseBackup(text);
  const s = readSession();
  if (!s?.salon_id) throw new Error("Oturum bilgisi yok.");
  if (backup.salon_id && backup.salon_id !== s.salon_id) {
    throw new Error("Bu yedek başka bir salona ait.");
  }

  const summary: ImportSummary = { added: 0, updated: 0, queued: 0, skipped: 0 };
  const stores: StoreName[] = [...DATA_TABLES, "outbox_queue"];

  await withTx(stores, "readwrite", async (tx) => {
    const pendingIds = new Set(
      ((await req(tx.objectStore("outbox_queue").getAll())) as OutboxOp[]).map((o) => `${o.table}:${o.row_id}`),
    );

    // 1) Görüntüleme verisi: yerelde olmayan satırlar eklenir; randevularda daha yeni sürüm kazanır
    for (const t of DATA_TABLES) {
      const store = tx.objectStore(t);
      for (const row of backup.tables[t] ?? []) {
        if (!isUuid(row?.id) || (row.salon_id && row.salon_id !== s.salon_id)) {
          summary.skipped++;
          continue;
        }
        if (pendingIds.has(`${t}:${row.id}`)) continue;
        const local = await txGet<Record<string, unknown>>(tx, t, row.id);
        if (!local) {
          await req(store.put(row));
          summary.added++;
        } else if (
          t === "appointments" &&
          typeof row.updated_at === "string" &&
          typeof local.updated_at === "string" &&
          row.updated_at > local.updated_at
        ) {
          await req(store.put(row));
          summary.updated++;
        }
      }
    }

    // 2) Dosyadaki bekleyen işlemler bu cihazın kuyruğuna (FIFO sırası korunur)
    const ops = [...(backup.outbox ?? [])].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
    for (const op of ops) {
      if (!IMPORTABLE_OPS.includes(op.table) || !isUuid(op.row_id)) {
        summary.skipped++;
        continue;
      }
      if ((op.table === "services" || op.table === "staff") && !opts.isManager) {
        summary.skipped++;
        continue;
      }
      const store = tx.objectStore(op.table);
      const local = await txGet<Record<string, unknown>>(tx, op.table, op.row_id);
      const editable = EDITABLE[op.table];
      const payload = pickFields(op.payload ?? {}, op.kind === "insert" ? ["id", ...editable] : editable);

      if (op.kind === "delete") {
        await req(store.delete(op.row_id));
      } else if (op.kind === "insert") {
        const fromFile = (backup.tables[op.table] ?? []).find((r) => r.id === op.row_id);
        await req(store.put({ ...(fromFile ?? {}), ...(local ?? {}), ...payload, id: op.row_id, salon_id: s.salon_id }));
      } else if (local) {
        await req(store.put({ ...local, ...payload }));
      }
      const result = await enqueue(tx, {
        table: op.table,
        kind: op.kind,
        row_id: op.row_id,
        payload: op.kind === "delete" ? {} : payload,
        base_updated_at: op.base_updated_at ?? null,
        allow_overlap: op.allow_overlap,
      });
      if (result !== "noop") summary.queued++;
    }
  });

  emitChange(stores);
  requestSync();
  return summary;
}
