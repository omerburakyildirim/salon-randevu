"use client";

import { useSyncExternalStore } from "react";
import {
  isAuthRetryableFetchError,
  type RealtimeChannel,
  type RealtimePostgresChangesPayload,
  type SupabaseClient,
} from "@supabase/supabase-js";
import type { Appointment, Profile, Salon } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/client";
import { sameStartTime } from "@/lib/time";
import { emitChange, onChange } from "./bus";
import {
  DATA_TABLES,
  getRow,
  newId,
  req,
  txGet,
  withTx,
  type ConflictKind,
  type ConflictRecord,
  type DataTable,
  type OutboxOp,
  type StoreName,
} from "./db";
import { EDITABLE, enqueue, opsForRow, pickFields } from "./outbox";

/**
 * Eşitleme motoru (sekme başına bir tane, modül düzeyinde tekil).
 *
 *  PUSH  `outbox_queue` FIFO sırasıyla Supabase'e gönderilir. Ağ hatasında kuyruk başı bekler ve
 *        artan bekleme süresiyle (exponential backoff + jitter) yeniden denenir. Kalıcı hatalar ve
 *        sürüm çakışmaları kuyruğu KİLİTLEMEZ: işlem kuyruktan çıkarılıp `conflicts` listesine yazılır.
 *  PULL  Tüm salon verisi sayfalanarak çekilir ve yerel tablolar tek işlemde değiştirilir; kuyrukta
 *        bekleyen kayıtların yerel sürümü korunur (stale-while-revalidate).
 *  LIVE  Realtime `postgres_changes` olayları doğrudan IndexedDB'ye uygulanır.
 *
 * Tetikleyiciler: `online` olayı, sekme odağı / görünürlüğü, periyodik zamanlayıcı, realtime yeniden
 * bağlanma ve "Şimdi eşitle". Aynı cihazdaki sekmeler Web Locks ile tek seferde bir gönderim yapar.
 */

export type SyncAccess = "unknown" | "ok" | "inactive" | "no-salon" | "auth-expired";

export type SyncState = {
  running: boolean;
  /** Tarayıcı çevrimiçi VE sunucuya son istek ağ hatası vermedi */
  online: boolean;
  /** Kuyruk gönderiliyor */
  syncing: boolean;
  /** Sunucudan tam veri çekiliyor */
  pulling: boolean;
  pending: number;
  conflicts: number;
  lastSyncAt: number | null;
  lastError: string | null;
  nextRetryAt: number | null;
  access: SyncAccess;
  /**
   * Kuyrukta BAŞKA bir hesabın gönderilmemiş işlemi var (ör. aynı cihazda hesap değişti): gönderim durur,
   * kullanıcı Eşitleme ekranında "bu hesapla gönder" ya da "sil" seçer. İmzalar karışmasın.
   */
  foreignPending: number;
  /** Sunucudan gelen en güncel kendi profilimiz (rol / ad değişikliklerini oturum görüntüsüne yansıtmak için) */
  me: Profile | null;
};

type Config = { userId: string; salonId: string };

const PAGE = 1000;
const PERIODIC_FLUSH_MS = 30_000;
const PERIODIC_PULL_MS = 5 * 60_000;
const FOCUS_PULL_MIN_MS = 60_000;
const BACKOFF_BASE_MS = 2_000;
const BACKOFF_MAX_MS = 5 * 60_000;
const LIVE_TABLES = ["appointments", "customers", "staff", "services"] as const;
/** updated_at ile eski-veri (stale) kontrolü yapılan tablolar (profiles: yalnızca kendi görünen adı) */
const VERSIONED_TABLES: readonly DataTable[] = ["appointments", "customers", "services", "staff"];

const SERVER_STATE: SyncState = {
  running: false,
  online: true,
  syncing: false,
  pulling: false,
  pending: 0,
  conflicts: 0,
  lastSyncAt: null,
  lastError: null,
  nextRetryAt: null,
  access: "unknown",
  foreignPending: 0,
  me: null,
};

let state: SyncState = SERVER_STATE;
const subscribers = new Set<() => void>();

function setState(patch: Partial<SyncState>) {
  const next = { ...state, ...patch };
  if ((Object.keys(patch) as (keyof SyncState)[]).every((k) => Object.is(state[k], next[k]))) return;
  state = next;
  subscribers.forEach((fn) => fn());
}

export function getSyncState() {
  return state;
}

export function subscribeSyncState(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

export function useSyncState() {
  return useSyncExternalStore(subscribeSyncState, getSyncState, () => SERVER_STATE);
}

// ---------------------------------------------------------------------------------------------

// Tablo adları çalışma anında seçildiği için gevşek tipli istemci
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseClient = SupabaseClient<any, "public", "public", any, any>;

let cfg: Config | null = null;
let sb: LooseClient | null = null;
let channel: RealtimeChannel | null = null;
let cleanup: (() => void)[] = [];
let flushing = false;
let pullPromise: Promise<void> | null = null;
let pullBuffer: (() => Promise<void>)[] | null = null;
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let requestTimer: ReturnType<typeof setTimeout> | undefined;
let lastPullAt = 0;
let signingOut = false;

type PgError = { message: string; code?: string; details?: string | null; hint?: string | null };

function isTransient(error: PgError | null | undefined, status?: number) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  if (status === 0 || status === undefined || status === 401 || status === 408 || status === 429) return true;
  if (status >= 500) return true;
  const m = (error?.message ?? "").toLowerCase();
  if (error?.code === "PGRST301" || m.includes("jwt")) return true; // süresi dolan token: yenilenince tekrar
  return /failed to fetch|networkerror|load failed|network request failed|fetch failed|timeout|aborted/.test(m);
}

function translateError(error: PgError) {
  switch (error.code) {
    case "42501":
      return "Bu işlem için yetkiniz yok.";
    case "23503":
      return "Bağlı kayıt sunucuda bulunamadı (silinmiş olabilir).";
    case "23514":
    case "22P02":
    case "22007":
    case "22008":
      return "Sunucu geçersiz bir değeri reddetti.";
    case "23505":
      return "Aynı kayıt zaten var.";
    default:
      return error.message || "Sunucu işlemi reddetti.";
  }
}

class TransientError extends Error {}

function assertOk(res: { error: PgError | null; status: number }) {
  if (!res.error) return;
  if (isTransient(res.error, res.status)) throw new TransientError(res.error.message);
  throw new Error(translateError(res.error));
}

// ---------------------------------------------------------------------------------------------
// Sayaçlar

async function refreshCounts() {
  try {
    const [ops, conflicts] = await withTx(["outbox_queue", "conflicts"], "readonly", (tx) =>
      Promise.all([
        req(tx.objectStore("outbox_queue").getAll() as IDBRequest<OutboxOp[]>),
        req(tx.objectStore("conflicts").count()),
      ]),
    );
    setState({ pending: ops.length, conflicts, foreignPending: ops.filter(isForeign).length });
  } catch {
    // veritabanı kapanıyor (çıkış)
  }
}

// ---------------------------------------------------------------------------------------------
// PULL

async function fetchAll(table: DataTable) {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const res = await sb!.from(table).select("*").order("id").range(from, from + PAGE - 1);
    assertOk(res);
    const data = (res.data ?? []) as Record<string, unknown>[];
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

async function replaceTables(snapshot: Record<DataTable, Record<string, unknown>[]>, salon: Salon | null) {
  const stores: StoreName[] = [...DATA_TABLES, "outbox_queue", "meta"];
  await withTx(stores, "readwrite", async (tx) => {
    const ops = (await req(tx.objectStore("outbox_queue").getAll())) as OutboxOp[];
    for (const table of DATA_TABLES) {
      const store = tx.objectStore(table);
      const pending = new Set(ops.filter((o) => o.table === table).map((o) => o.row_id));
      // Kuyrukta bekleyen kayıtlar: yerel sürüm kazanır (silinmişse silinmiş kalır)
      const keep: Record<string, unknown>[] = [];
      for (const id of pending) {
        const local = await txGet<Record<string, unknown>>(tx, table, id);
        if (local) keep.push(local);
      }
      await req(store.clear());
      for (const row of snapshot[table]) {
        if (!pending.has(row.id as string)) store.put(row);
      }
      for (const row of keep) store.put(row);
    }
    const meta = tx.objectStore("meta");
    if (salon) meta.put({ key: "salon", value: salon });
    meta.put({ key: "lastPullAt", value: Date.now() });
  });
}

async function doPull() {
  if (!cfg || !sb) return;
  if (state.access === "auth-expired" || state.access === "inactive") return;
  const { userId, salonId } = cfg;
  setState({ pulling: true });
  pullBuffer = [];
  try {
    // Önce kendi profilimiz: erişim kapandıysa (pasif / salon değişti) yerel veriyi SİLME, yalnızca durdur
    const meRes = await sb.from("profiles").select("*").eq("id", userId).maybeSingle();
    assertOk(meRes);
    const me = meRes.data as Profile | null;
    if (!me || !me.salon_id) {
      setState({ access: "no-salon", me });
      return;
    }
    if (!me.is_active) {
      setState({ access: "inactive", me });
      return;
    }
    setState({ me, access: "ok" });
    if (me.salon_id !== salonId) return; // SalonProvider yeni salona geçişi yönetir

    const salonRes = await sb.from("salons").select("*").eq("id", salonId).maybeSingle();
    assertOk(salonRes);
    const entries = await Promise.all(DATA_TABLES.map(async (t) => [t, await fetchAll(t)] as const));
    const snapshot = Object.fromEntries(entries) as Record<DataTable, Record<string, unknown>[]>;
    await replaceTables(snapshot, salonRes.data as Salon | null);

    // Çekim sürerken gelen realtime olaylarını şimdi uygula (daha yeni olabilirler)
    const buffered = pullBuffer ?? [];
    pullBuffer = null;
    for (const apply of buffered) await apply();

    lastPullAt = Date.now();
    failures = 0;
    setState({ online: true, lastSyncAt: Date.now(), lastError: null });
    emitChange([...DATA_TABLES, "meta"]);
  } catch (err) {
    if (err instanceof TransientError) setState({ online: false });
    else setState({ lastError: err instanceof Error ? err.message : String(err) });
  } finally {
    pullBuffer = null;
    setState({ pulling: false });
  }
}

export function pull() {
  pullPromise ??= doPull().finally(() => {
    pullPromise = null;
  });
  return pullPromise;
}

// ---------------------------------------------------------------------------------------------
// PUSH

type SendResult =
  | { type: "ok"; row: Record<string, unknown> | null; overlaps: Appointment[] }
  | { type: "transient"; message: string }
  | { type: "conflict"; kind: Exclude<ConflictKind, "overlap">; server_row: Record<string, unknown> | null; message: string };

async function fetchServerRow(table: DataTable, id: string) {
  const res = await sb!.from(table).select("*").eq("id", id).maybeSingle();
  if (res.error) {
    if (isTransient(res.error, res.status)) throw new TransientError(res.error.message);
    return null;
  }
  return res.data as Record<string, unknown> | null;
}

/**
 * Şemaya sonradan eklenen, sunucuda henüz olmayabilecek kolonlar (ör. supabase/seed-services.sql çalıştırılmadan
 * önce services.sort_order / is_active). Sunucu "kolon yok" derse kolon gönderimden çıkarılıp tekrar denenir;
 * yoksa kayıt "reddedildi" sayılıp yerelden geri alınırdı (eklenen hazır işlemler kaybolurdu).
 */
const OPTIONAL_COLUMNS: Partial<Record<DataTable, readonly string[]>> = {
  services: ["sort_order", "is_active"],
};
const missingColumns = new Set<string>();

function missingColumnOf(table: DataTable, error: PgError): string | null {
  if (error.code !== "PGRST204" && error.code !== "42703") return null;
  const m = error.message ?? "";
  return (OPTIONAL_COLUMNS[table] ?? []).find((c) => m.includes(`'${c}'`) || m.includes(`"${c}"`)) ?? null;
}

async function sendOp(op: OutboxOp): Promise<SendResult> {
  const optional = OPTIONAL_COLUMNS[op.table] ?? [];
  for (let attempt = 0; attempt <= optional.length; attempt++) {
    const payload = Object.fromEntries(
      Object.entries(op.payload).filter(([k]) => !missingColumns.has(`${op.table}.${k}`)),
    );
    if (op.kind === "update" && Object.keys(payload).length === 0) {
      // Yalnızca sunucuda olmayan kolonlar değişmişti: gönderilecek bir şey yok
      const row = await fetchServerRow(op.table, op.row_id);
      return row
        ? { type: "ok", row, overlaps: [] }
        : { type: "conflict", kind: "deleted", server_row: null, message: "Kayıt başka bir cihazda silinmiş." };
    }
    const res = await sendOpOnce({ ...op, payload });
    if (res.type !== "missing-column") return res;
    console.warn(
      `[sync] Sunucuda ${op.table}.${res.column} kolonu yok; onsuz gönderiliyor. supabase/seed-services.sql çalıştırılmalı.`,
    );
    missingColumns.add(`${op.table}.${res.column}`);
  }
  return { type: "transient", message: "Sunucu şeması uyumsuz" };
}

async function sendOpOnce(op: OutboxOp): Promise<SendResult | { type: "missing-column"; column: string }> {
  const t = op.table;
  const db = sb!;

  // Aynı personelin aynı saatinde başka randevu var mı? (kayıt yine gider; kullanıcı uyarılır)
  let overlaps: Appointment[] = [];
  if (t === "appointments" && op.kind !== "delete" && !op.allow_overlap) {
    const local = await getRow("appointments", op.row_id);
    if (local?.staff_id && local.status !== "cancelled") {
      const res = await db.rpc("find_appointment_conflicts", {
        p_staff_id: local.staff_id,
        p_date: local.appointment_date,
        p_start: local.start_time,
        p_end: local.end_time,
        p_exclude_id: op.row_id,
      });
      if (res.error && isTransient(res.error, res.status)) return { type: "transient", message: res.error.message };
      // Randevular tek bir başlangıç saatine bağlı: yalnızca AYNI saatteki randevu çakışmadır
      // (RPC aralık kesişimine bakar; eski uzun aralıklı kayıtlar yanlış uyarı vermesin)
      overlaps = ((res.data as Appointment[] | null) ?? []).filter((o) => sameStartTime(o.start_time, local.start_time));
    }
  }

  const conflict = (kind: Exclude<ConflictKind, "overlap">, server_row: Record<string, unknown> | null, message: string) =>
    ({ type: "conflict", kind, server_row, message }) as const;

  if (op.kind === "insert") {
    const res = await db.from(t).insert(op.payload).select().maybeSingle();
    if (res.error) {
      const missing = missingColumnOf(t, res.error);
      if (missing) return { type: "missing-column", column: missing };
      // Aynı id zaten sunucuda: önceki deneme yanıtı kaybolmuş ya da yedekten içe aktarılmış → başarılı say
      if (res.error.code === "23505") {
        const existing = await fetchServerRow(t, op.row_id);
        if (existing) return { type: "ok", row: existing, overlaps };
      }
      if (isTransient(res.error, res.status)) return { type: "transient", message: res.error.message };
      return conflict("rejected", null, translateError(res.error));
    }
    if (!res.data) return conflict("rejected", null, "Bu işlem için yetkiniz yok.");
    return { type: "ok", row: res.data as Record<string, unknown>, overlaps };
  }

  // Sürüm kontrolü (optimistic concurrency): updated_at = bildiğimiz son sürüm. Base null ise (yeni kayıt ya da
  // sunucuda henüz updated_at kolonu yok → supabase/updated-at.sql) son yazan kazanır.
  const guarded = VERSIONED_TABLES.includes(t) && op.base_updated_at !== null;

  if (op.kind === "update") {
    let q = db.from(t).update(op.payload).eq("id", op.row_id);
    if (guarded) q = q.eq("updated_at", op.base_updated_at);
    const res = await q.select();
    if (res.error) {
      const missing = missingColumnOf(t, res.error);
      if (missing) return { type: "missing-column", column: missing };
      if (isTransient(res.error, res.status)) return { type: "transient", message: res.error.message };
      return conflict("rejected", await fetchServerRow(t, op.row_id), translateError(res.error));
    }
    if (res.data?.length) return { type: "ok", row: res.data[0] as Record<string, unknown>, overlaps };
    // 0 satır: neden? (RLS engeli hata döndürmez)
    const current = await fetchServerRow(t, op.row_id);
    if (!current) return conflict("deleted", null, "Kayıt başka bir cihazda silinmiş.");
    if (guarded && current.updated_at !== op.base_updated_at) {
      return conflict("stale", current, "Başka bir cihaz bu kaydı daha yeni bir sürümle değiştirdi.");
    }
    return conflict("rejected", current, "Bu işlem için yetkiniz yok.");
  }

  // delete
  let q = db.from(t).delete().eq("id", op.row_id);
  if (guarded) q = q.eq("updated_at", op.base_updated_at);
  const res = await q.select("id");
  if (res.error) {
    if (isTransient(res.error, res.status)) return { type: "transient", message: res.error.message };
    return conflict("rejected", await fetchServerRow(t, op.row_id), translateError(res.error));
  }
  if (res.data?.length) return { type: "ok", row: null, overlaps: [] };
  const current = await fetchServerRow(t, op.row_id);
  if (!current) return { type: "ok", row: null, overlaps: [] }; // zaten silinmiş
  if (guarded && current.updated_at !== op.base_updated_at) {
    return conflict("stale", current, "Silmek istediğiniz kayıt başka bir cihazda değiştirildi.");
  }
  return conflict("rejected", current, "Bu işlem için yetkiniz yok.");
}

/** Sunucunun yönettiği alanlar (bekleyen yerel değişiklik varken satıra işlenir) */
const SERVER_FIELDS = ["salon_id", "created_at", "updated_at", "created_by_user_id", "created_by_name"];

async function completeHead(head: OutboxOp, result: Exclude<SendResult, { type: "transient" }>) {
  const t = head.table;
  await withTx([t, "outbox_queue", "conflicts"], "readwrite", async (tx) => {
    const queue = tx.objectStore("outbox_queue");
    const rows = tx.objectStore(t);
    await req(queue.delete(head.seq!));
    const remaining = await opsForRow(tx, t, head.row_id);
    const local = await txGet<Record<string, unknown>>(tx, t, head.row_id);

    if (result.type === "ok") {
      const row = result.row;
      if (row) {
        if (remaining.length) {
          // Gönderim sürerken yeni düzenleme yapılmış: yerel değerler kalsın, sunucu alanları güncellensin
          if (local) await req(rows.put({ ...local, ...pickFields(row, SERVER_FIELDS) }));
          for (const op of remaining) {
            if (op.kind !== "insert") await req(queue.put({ ...op, base_updated_at: (row.updated_at as string) ?? null }));
          }
        } else {
          await req(rows.put(row));
        }
      }
      if (result.overlaps.length) {
        const c: ConflictRecord = {
          id: newId(),
          kind: "overlap",
          table: t,
          row_id: head.row_id,
          op: { ...head, inflight: false },
          local_row: row ?? local ?? null,
          server_row: row,
          related: result.overlaps as unknown as Record<string, unknown>[],
          message: "Aynı personelin bu saatinde başka bir randevu var.",
          created_at: new Date().toISOString(),
        };
        await req(tx.objectStore("conflicts").put(c));
      }
      return;
    }

    // Çakışma / ret: kuyruğu kilitleme — kaydı listeye al, yerelde sunucu gerçeğine dön
    const c: ConflictRecord = {
      id: newId(),
      kind: result.kind,
      table: t,
      row_id: head.row_id,
      op: { ...head, inflight: false },
      local_row: local ?? (head.kind === "insert" ? head.payload : null),
      server_row: result.server_row,
      related: [],
      message: result.message,
      created_at: new Date().toISOString(),
    };
    await req(tx.objectStore("conflicts").put(c));
    for (const op of remaining) await req(queue.delete(op.seq!));
    if (result.server_row) await req(rows.put(result.server_row));
    else await req(rows.delete(head.row_id));
  });
  emitChange([t, "outbox_queue", "conflicts"]);
}

async function headOp(): Promise<OutboxOp | null> {
  return withTx(["outbox_queue"], "readonly", async (tx) => {
    const cursor = await req(tx.objectStore("outbox_queue").openCursor());
    return cursor ? (cursor.value as OutboxOp) : null;
  });
}

async function setInflight(op: OutboxOp, inflight: boolean, error?: string) {
  await withTx(["outbox_queue"], "readwrite", async (tx) => {
    const store = tx.objectStore("outbox_queue");
    const current = await txGet<OutboxOp>(tx, "outbox_queue", op.seq!);
    if (!current) return;
    await req(
      store.put({
        ...current,
        inflight,
        ...(error !== undefined ? { attempts: current.attempts + 1, last_error: error } : {}),
      }),
    );
  });
}

async function clearStaleInflight() {
  await withTx(["outbox_queue"], "readwrite", async (tx) => {
    const store = tx.objectStore("outbox_queue");
    const ops = (await req(store.getAll())) as OutboxOp[];
    for (const op of ops) if (op.inflight) await req(store.put({ ...op, inflight: false }));
  });
}

function scheduleRetry() {
  failures += 1;
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (failures - 1));
  const delay = Math.round(base * (0.75 + Math.random() * 0.5));
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void flush(), delay);
  setState({ nextRetryAt: Date.now() + delay });
}

const isForeign = (op: OutboxOp) => Boolean(cfg && op.user_id && op.user_id !== cfg.userId);

/** Başka hesabın bekleyen işlemlerini açık onayla bu hesaba devret (bu oturumun imzasıyla gönderilir) */
export async function adoptForeignOps() {
  if (!cfg) return;
  const userId = cfg.userId;
  await withTx(["outbox_queue"], "readwrite", async (tx) => {
    const queue = tx.objectStore("outbox_queue");
    for (const op of (await req(queue.getAll())) as OutboxOp[]) {
      if (op.user_id && op.user_id !== userId) await req(queue.put({ ...op, user_id: userId }));
    }
  });
  emitChange(["outbox_queue"]);
  requestSync();
}

/** Başka hesabın bekleyen işlemlerini sil; ilgili kayıtlar sunucudaki sürüme döner (sonraki pull) */
export async function discardForeignOps() {
  if (!cfg) return;
  const userId = cfg.userId;
  await withTx(["outbox_queue"], "readwrite", async (tx) => {
    const queue = tx.objectStore("outbox_queue");
    for (const op of (await req(queue.getAll())) as OutboxOp[]) {
      if (op.user_id && op.user_id !== userId) await req(queue.delete(op.seq!));
    }
  });
  emitChange(["outbox_queue"]);
  await pull();
  await flush();
}

async function runQueue() {
  await clearStaleInflight();
  for (;;) {
    if (!cfg || state.access === "auth-expired" || state.access === "inactive") return;
    const head = await headOp();
    if (!head) break;
    if (isForeign(head)) {
      // Başka hesabın işlemi: bu oturumun imzasıyla gönderme — kullanıcı onayı bekle (FIFO korunur)
      void refreshCounts();
      return;
    }
    setState({ syncing: true });
    await setInflight(head, true);
    let result: SendResult;
    try {
      result = await sendOp(head);
    } catch (err) {
      result = { type: "transient", message: err instanceof Error ? err.message : String(err) };
    }
    if (result.type === "transient") {
      await setInflight(head, false, result.message);
      const networkish = !navigator.onLine || /fetch|network|load failed|timeout|aborted/i.test(result.message);
      setState({ online: networkish ? false : state.online, lastError: result.message });
      scheduleRetry();
      return;
    }
    await completeHead(head, result);
    failures = 0;
    setState({ online: true, nextRetryAt: null, lastError: null });
  }
  setState({ lastSyncAt: Date.now() });
}

export async function flush() {
  if (!cfg || !sb || flushing) return;
  if (state.access === "auth-expired" || state.access === "inactive" || state.access === "no-salon") return;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setState({ online: false });
    return;
  }
  if (state.nextRetryAt && state.nextRetryAt > Date.now()) return;
  clearTimeout(retryTimer);
  setState({ nextRetryAt: null });
  flushing = true;
  try {
    if (typeof navigator !== "undefined" && navigator.locks?.request) {
      // Aynı cihazdaki diğer sekme gönderiyorsa bekleme: o tamamlar
      await navigator.locks.request("salon-randevu-sync", { ifAvailable: true }, async (lock) => {
        if (lock) await runQueue();
      });
    } else {
      await runQueue();
    }
  } catch (err) {
    setState({ lastError: err instanceof Error ? err.message : String(err) });
  } finally {
    flushing = false;
    setState({ syncing: false });
    void refreshCounts();
  }
}

/** Yerel yazmadan sonra çağrılır: kısa gecikmeyle kuyruğu göndermeye çalışır */
export function requestSync() {
  if (!cfg) return;
  clearTimeout(requestTimer);
  requestTimer = setTimeout(() => void flush(), 60);
}

/** "Şimdi eşitle": bekleme süresini sıfırlar, gönderir ve sunucudan tazeler */
export async function syncNow() {
  failures = 0;
  setState({ nextRetryAt: null });
  if (state.access === "auth-expired") await verifyAuth();
  await flush();
  await pull();
  await flush();
}

// ---------------------------------------------------------------------------------------------
// LIVE (realtime)

function applyRemote(table: DataTable, payload: RealtimePostgresChangesPayload<Record<string, unknown>>) {
  const apply = async () => {
    if (!cfg) return;
    const isDelete = payload.eventType === "DELETE";
    const row = (isDelete ? payload.old : payload.new) as Record<string, unknown>;
    const id = row?.id as string | undefined;
    if (!id) return;
    if (!isDelete && row.salon_id !== cfg.salonId) return;
    await withTx([table, "outbox_queue"], "readwrite", async (tx) => {
      // Bu kayıtta gönderilmemiş yerel değişiklik varsa yerel sürüm kazanır (gönderimden sonra sunucu satırı yazılır)
      if ((await opsForRow(tx, table, id)).length) return;
      const store = tx.objectStore(table);
      if (isDelete) await req(store.delete(id));
      else await req(store.put(row));
    });
    emitChange([table]);
  };
  if (pullBuffer) pullBuffer.push(apply);
  else void apply();
}

function subscribeRealtime() {
  if (!sb || !cfg) return;
  let ch = sb.channel(`local-first:${cfg.salonId}`);
  for (const table of LIVE_TABLES) {
    ch = ch.on("postgres_changes", { event: "*", schema: "public", table }, (p) =>
      applyRemote(table, p as RealtimePostgresChangesPayload<Record<string, unknown>>),
    );
  }
  let subscribedOnce = false;
  channel = ch.subscribe((status) => {
    if (status !== "SUBSCRIBED") return;
    setState({ online: true });
    // Yeniden bağlanma: kaçırılan olayları telafi et
    if (subscribedOnce) {
      void flush();
      void pull();
    }
    subscribedOnce = true;
  });
}

// ---------------------------------------------------------------------------------------------
// Oturum

async function verifyAuth() {
  if (!sb || !cfg) return;
  try {
    const { data, error } = await sb.auth.getUser();
    if (data.user) {
      if (data.user.id !== cfg.userId) setState({ access: "auth-expired" });
      else if (state.access === "auth-expired" || state.access === "unknown") setState({ access: "ok" });
      return;
    }
    if (!navigator.onLine || (error && (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500))) {
      setState({ online: false }); // Auth sunucusuna ulaşılamıyor: çevrimdışı mod, oturum korunur
      return;
    }
    setState({ access: "auth-expired" });
  } catch {
    setState({ online: false });
  }
}

// ---------------------------------------------------------------------------------------------
// Yaşam döngüsü

export function startSyncEngine(config: Config) {
  if (cfg && cfg.userId === config.userId && cfg.salonId === config.salonId) return stopSyncEngine;
  stopSyncEngine();
  cfg = config;
  sb = createClient() as unknown as LooseClient;
  signingOut = false;
  setState({
    ...SERVER_STATE,
    running: true,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
  });

  const on = <K extends keyof WindowEventMap>(type: K, fn: () => void) => {
    window.addEventListener(type, fn);
    cleanup.push(() => window.removeEventListener(type, fn));
  };

  on("online", () => {
    failures = 0;
    setState({ online: true, nextRetryAt: null });
    void syncNow();
  });
  on("offline", () => setState({ online: false }));
  on("focus", () => void flush());
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    void flush();
    if (Date.now() - lastPullAt > FOCUS_PULL_MIN_MS) void pull();
  };
  document.addEventListener("visibilitychange", onVisible);
  cleanup.push(() => document.removeEventListener("visibilitychange", onVisible));

  const flushTimer = setInterval(() => {
    if (state.pending > 0) void flush();
  }, PERIODIC_FLUSH_MS);
  const pullTimer = setInterval(() => {
    if (document.visibilityState === "visible") void pull();
  }, PERIODIC_PULL_MS);
  cleanup.push(() => clearInterval(flushTimer), () => clearInterval(pullTimer));

  cleanup.push(
    onChange((tables) => {
      if (tables.has("outbox_queue") || tables.has("conflicts")) void refreshCounts();
    }),
  );

  const { data: authSub } = sb.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" && !signingOut) {
      setState({ access: "auth-expired" });
    } else if ((event === "SIGNED_IN" || event === "TOKEN_REFRESHED") && session?.user.id === cfg?.userId) {
      if (state.access === "auth-expired") {
        setState({ access: "ok" });
        requestSync();
      }
    }
  });
  cleanup.push(() => authSub.subscription.unsubscribe());

  subscribeRealtime();
  void refreshCounts();
  void (async () => {
    await retrySchemaConflicts().catch(() => {});
    await verifyAuth();
    await flush();
    await pull();
    await flush();
  })();

  return stopSyncEngine;
}

export function stopSyncEngine() {
  cleanup.forEach((fn) => fn());
  cleanup = [];
  clearTimeout(retryTimer);
  clearTimeout(requestTimer);
  if (channel && sb) void sb.removeChannel(channel);
  channel = null;
  cfg = null;
  sb = null;
  failures = 0;
  setState({ running: false, syncing: false, pulling: false });
}

/** Bilinçli çıkış: SIGNED_OUT olayı "oturum süresi doldu" sayılmasın */
export function markSigningOut() {
  signingOut = true;
}

// ---------------------------------------------------------------------------------------------
// Çakışma çözümü

export type ConflictAction = "apply-mine" | "keep-server" | "dismiss";

/**
 * - stale:    "apply-mine" → benim sürümümü sunucunun güncel sürümü üzerine yeniden kuyruğa al
 * - deleted:  "apply-mine" → kaydı yeniden oluştur
 * - rejected: "apply-mine" → işlemi aynen tekrar dene
 * - "keep-server" / "dismiss" → kaydı listeden kaldır (yerel veri zaten sunucuya döndürüldü)
 */
export async function resolveConflict(id: string, action: ConflictAction) {
  const c = await withTx(["conflicts"], "readonly", (tx) => txGet<ConflictRecord>(tx, "conflicts", id));
  if (!c) return;
  const t = c.table;
  await withTx([t, "outbox_queue", "conflicts"], "readwrite", async (tx) => {
    await req(tx.objectStore("conflicts").delete(id));
    if (action !== "apply-mine" || c.kind === "overlap") return;
    const rows = tx.objectStore(t);
    const editable = EDITABLE[t];
    const server = c.server_row;
    const mine = c.local_row ?? {};
    const serverBase = (server?.updated_at as string | undefined) ?? null;

    if (c.op.kind === "delete") {
      await req(rows.delete(c.row_id));
      await enqueue(tx, { table: t, kind: "delete", row_id: c.row_id, payload: {}, base_updated_at: serverBase });
      return;
    }
    if (c.kind === "deleted" || (c.kind === "rejected" && c.op.kind === "insert")) {
      const row = { ...mine, id: c.row_id };
      await req(rows.put(row));
      await enqueue(tx, {
        table: t,
        kind: "insert",
        row_id: c.row_id,
        payload: pickFields(row, ["id", ...editable]),
        base_updated_at: null,
        allow_overlap: c.op.allow_overlap,
      });
      return;
    }
    // Güncelleme: sunucunun güncel sürümü üzerine benim alanlarım
    const desired = c.kind === "rejected" ? c.op.payload : pickFields(mine, editable);
    const base = server ?? mine;
    const diff = Object.fromEntries(Object.entries(desired).filter(([k, v]) => !Object.is(base[k], v)));
    await req(rows.put({ ...base, ...desired }));
    await enqueue(tx, {
      table: t,
      kind: "update",
      row_id: c.row_id,
      payload: Object.keys(diff).length ? diff : desired,
      base_updated_at: serverBase,
      allow_overlap: c.op.allow_overlap,
    });
  });
  emitChange([t, "outbox_queue", "conflicts"]);
  failures = 0;
  setState({ nextRetryAt: null });
  requestSync();
}

/**
 * Eski sürümün "kolon yok" (schema cache) yüzünden reddettiği kayıtlar artık gönderilebilir (eksik kolon
 * çıkarılır ya da SQL çalıştırılmıştır) → kullanıcı "Tekrar dene"ye basmadan kuyruğa geri alınır.
 * Hazır işlemlerin kimliği sabit olduğundan sunucuda zaten varsa (23505) kopya oluşmaz.
 */
async function retrySchemaConflicts() {
  const all = await listConflicts();
  for (const c of all) {
    if (c.kind === "rejected" && /could not find the '.+' column|column .+ does not exist/i.test(c.message ?? "")) {
      await resolveConflict(c.id, "apply-mine");
    }
  }
}

export async function listConflicts(): Promise<ConflictRecord[]> {
  const all = await withTx(["conflicts"], "readonly", (tx) =>
    req(tx.objectStore("conflicts").getAll() as IDBRequest<ConflictRecord[]>),
  );
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function listPending(): Promise<OutboxOp[]> {
  return withTx(["outbox_queue"], "readonly", (tx) =>
    req(tx.objectStore("outbox_queue").getAll() as IDBRequest<OutboxOp[]>),
  );
}
