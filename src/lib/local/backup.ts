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
/** 2: counts (tablo bazlı kayıt sayıları, bütünlük denetimi) + exported_by.email. 1 de okunur. */
export const BACKUP_VERSION = 2;

export type BackupCounts = Record<DataTable, number> & { outbox: number; conflicts: number };

export type LocalBackup = {
  format: typeof BACKUP_FORMAT;
  version: number;
  exported_at: string;
  salon_id: string | null;
  exported_by: { user_id: string | null; display_name: string | null; email?: string | null };
  /** Dosyadaki kayıt sayıları (v2) — içe aktarmada gerçek sayılarla karşılaştırılır (kesik / bozuk dosya) */
  counts?: BackupCounts;
  tables: Record<DataTable, Record<string, unknown>[]>;
  outbox: OutboxOp[];
  conflicts: ConflictRecord[];
};

const countsOf = (tables: Record<DataTable, unknown[]>, outbox: unknown[], conflicts: unknown[]): BackupCounts => ({
  ...(Object.fromEntries(DATA_TABLES.map((t) => [t, tables[t]?.length ?? 0])) as Record<DataTable, number>),
  outbox: outbox.length,
  conflicts: conflicts.length,
});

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
      exported_by: {
        user_id: s?.user_id ?? null,
        display_name: s?.display_name || s?.full_name || null,
        email: s?.email ?? null,
      },
      counts: countsOf(tables, outbox, conflicts),
      tables,
      outbox,
      conflicts,
    };
  });
}

export type TableCounts = Record<DataTable, number>;

export type ImportSummary = {
  added: number;
  updated: number;
  queued: number;
  skipped: number;
  /** Tablo bazında: içe aktarmadan önce / sonra yereldeki kayıt sayısı */
  before: TableCounts;
  after: TableCounts;
};

/** Geri yükleme öncesi önizleme (onay ekranı) */
export type BackupPreview = {
  backup: LocalBackup;
  exported_at: string | null;
  exported_by: string | null;
  /** Dosyadaki bekleyen işlemler başka bir hesaba ait → içe aktarılırsa BU hesabın imzasıyla gider */
  otherAccount: boolean;
  counts: BackupCounts;
};

/** Doğrulama hatası: kullanıcıya gösterilecek net Türkçe mesaj */
export class BackupError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;
const OP_KINDS = new Set(["insert", "update", "delete"]);

/** Tablo başına zorunlu alanlar (görüntüleme verisi) */
function rowProblem(t: DataTable, r: unknown): string | null {
  if (!isObj(r)) return "kayıt nesne değil";
  if (typeof r.id !== "string" || !r.id) return "id yok";
  switch (t) {
    case "appointments":
      if (typeof r.appointment_date !== "string" || !DATE_RE.test(r.appointment_date)) return "tarih geçersiz";
      if (typeof r.start_time !== "string" || !TIME_RE.test(r.start_time)) return "saat geçersiz";
      return null;
    case "customers":
      return typeof r.full_name === "string" && r.full_name.trim() ? null : "müşteri adı yok";
    case "services":
    case "staff":
      return typeof r.name === "string" && r.name.trim() ? null : "ad yok";
    case "profiles":
      return null;
  }
}

/**
 * Dosyayı ayrıştırır ve şemasını doğrular. Bozuk / kesik / yanlış dosyada en fazla birkaç sorunu listeleyen
 * net bir hata fırlatır; hiçbir şey yazılmaz.
 */
export function inspectBackup(text: string): BackupPreview {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError("Dosya okunamadı: geçerli bir JSON değil (yarım inmiş ya da bozulmuş olabilir).");
  }
  if (!isObj(data) || data.format !== BACKUP_FORMAT) {
    throw new BackupError("Bu dosya bir yerel yedek değil (Yerel veriyi yedekle ile alınan .json dosyasını seçin).");
  }
  if (typeof data.version !== "number" || !Number.isInteger(data.version) || data.version < 1) {
    throw new BackupError("Yedek sürümü okunamadı.");
  }
  if (data.version > BACKUP_VERSION) {
    throw new BackupError("Yedek, uygulamanın daha yeni bir sürümüyle alınmış. Önce uygulamayı güncelleyin.");
  }

  const problems: string[] = [];
  const note = (m: string) => {
    if (problems.length < 5) problems.push(m);
  };

  if (data.salon_id !== null && data.salon_id !== undefined && typeof data.salon_id !== "string") note("salon_id geçersiz");
  if (data.exported_at !== undefined && (typeof data.exported_at !== "string" || Number.isNaN(Date.parse(data.exported_at)))) {
    note("exported_at geçersiz");
  }
  if (!isObj(data.tables)) throw new BackupError("Yedekte tablo verisi yok (tables).");
  const tables = data.tables;
  for (const t of DATA_TABLES) {
    const rows = tables[t];
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) {
      note(`${t}: liste değil`);
      continue;
    }
    rows.forEach((r, i) => {
      const p = rowProblem(t, r);
      if (p) note(`${t}[${i}]: ${p}`);
    });
  }

  const outbox = data.outbox ?? [];
  if (!Array.isArray(outbox)) note("outbox: liste değil");
  else {
    outbox.forEach((op, i) => {
      if (!isObj(op)) return note(`outbox[${i}]: işlem nesne değil`);
      if (!DATA_TABLES.includes(op.table as DataTable)) return note(`outbox[${i}]: tablo bilinmiyor`);
      if (!OP_KINDS.has(op.kind as string)) return note(`outbox[${i}]: işlem türü bilinmiyor`);
      if (typeof op.row_id !== "string" || !op.row_id) return note(`outbox[${i}]: row_id yok`);
      if (op.kind !== "delete" && !isObj(op.payload)) return note(`outbox[${i}]: içerik (payload) yok`);
    });
  }
  const conflicts = data.conflicts ?? [];
  if (!Array.isArray(conflicts)) note("conflicts: liste değil");

  if (problems.length) {
    throw new BackupError(`Yedek dosyası bozuk: ${problems.join("; ")}${problems.length >= 5 ? " …" : ""}`);
  }

  const backup = { ...data, outbox, conflicts } as unknown as LocalBackup;
  for (const t of DATA_TABLES) backup.tables[t] ??= [];
  const actual = countsOf(backup.tables, backup.outbox, backup.conflicts);

  // v2: dosyadaki sayılar gerçek içerikle tutmalı (kesik / elle değiştirilmiş dosya)
  if (data.counts !== undefined) {
    if (!isObj(data.counts)) throw new BackupError("Yedek dosyası bozuk: kayıt sayıları (counts) okunamadı.");
    const declared = data.counts as Record<string, unknown>;
    const mismatch = (Object.keys(actual) as (keyof BackupCounts)[]).filter(
      (k) => declared[k] !== undefined && declared[k] !== actual[k],
    );
    if (mismatch.length) {
      throw new BackupError(
        `Yedek dosyası eksik ya da değiştirilmiş: ${mismatch
          .map((k) => `${k} ${String(declared[k])} bekleniyordu, ${actual[k]} var`)
          .join("; ")}`,
      );
    }
  }

  const s = readSession();
  const by = backup.exported_by;
  return {
    backup,
    exported_at: typeof backup.exported_at === "string" ? backup.exported_at : null,
    exported_by: (isObj(by) && ((by.display_name as string) || (by.email as string))) || null,
    otherAccount: Boolean(isObj(by) && by.user_id && s?.user_id && by.user_id !== s.user_id && actual.outbox > 0),
    counts: actual,
  };
}

async function localCounts(tx: IDBTransaction): Promise<TableCounts> {
  const out = {} as TableCounts;
  for (const t of DATA_TABLES) out[t] = await req(tx.objectStore(t).count());
  return out;
}

const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Yalnızca ortak takvim verisi ve (yönetici ise) katalog işlemleri içe aktarılır; profiller asla */
const IMPORTABLE_OPS: readonly DataTable[] = ["customers", "appointments", "services", "staff"];

/**
 * Doğrulanmış yedeği yerel veriyle birleştirir (hiçbir şey silinmez; tek IDB işlemi → ya hepsi ya hiçbiri).
 * `text` ya da `inspectBackup` önizlemesi verilebilir.
 */
export async function importLocalBackup(
  input: string | BackupPreview,
  opts: { isManager: boolean },
): Promise<ImportSummary> {
  const { backup } = typeof input === "string" ? inspectBackup(input) : input;
  const s = readSession();
  if (!s?.salon_id) throw new BackupError("Oturum bilgisi yok.");
  if (backup.salon_id && backup.salon_id !== s.salon_id) {
    throw new BackupError("Bu yedek başka bir salona ait.");
  }

  const summary: ImportSummary = {
    added: 0,
    updated: 0,
    queued: 0,
    skipped: 0,
    before: {} as TableCounts,
    after: {} as TableCounts,
  };
  const stores: StoreName[] = [...DATA_TABLES, "outbox_queue"];

  await withTx(stores, "readwrite", async (tx) => {
    summary.before = await localCounts(tx);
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
    summary.after = await localCounts(tx);
  });

  emitChange(stores);
  requestSync();
  return summary;
}
