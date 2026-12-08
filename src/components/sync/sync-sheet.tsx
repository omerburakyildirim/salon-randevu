"use client";

import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { AppSheet } from "@/components/common/app-sheet";
import { Button } from "@/components/ui/button";
import type { CustomerLite } from "@/lib/database.types";
import { useLocalQuery } from "@/hooks/use-local-query";
import { getAll, type ConflictRecord, type OutboxOp, type StoreName } from "@/lib/local/db";
import { toLite } from "@/lib/local/queries";
import {
  adoptForeignOps,
  discardForeignOps,
  listConflicts,
  listPending,
  resolveConflict,
  syncNow,
  useSyncState,
  type ConflictAction,
} from "@/lib/local/sync-engine";
import { cn } from "@/lib/utils";
import { useBackupReminder } from "@/lib/local/backup-reminder";
import { CONFLICT_TITLE, describeOp, describeRow, TABLE_LABEL } from "./describe";
import { BackupReminderNote } from "./backup-reminder-note";

const TABLES: readonly StoreName[] = ["outbox_queue", "conflicts", "customers", "appointments"];
const MAX_PENDING_SHOWN = 30;

async function loadDetails() {
  const [pending, conflicts, customers, appointments] = await Promise.all([
    listPending(),
    listConflicts(),
    getAll("customers"),
    getAll("appointments"),
  ]);
  const apptById = new Map(appointments.map((a) => [a.id, a as unknown as Record<string, unknown>]));
  const custById = new Map(customers.map((c) => [c.id, c as unknown as Record<string, unknown>]));
  return {
    pending: pending.sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)),
    conflicts,
    customers: new Map(customers.map((c) => [c.id, toLite(c)])),
    rowFor: (op: OutboxOp) =>
      op.table === "appointments" ? (apptById.get(op.row_id) ?? null) : op.table === "customers" ? (custById.get(op.row_id) ?? null) : null,
  };
}

/** Eşitleme ayrıntıları: durum, "Şimdi eşitle", bekleyen işlemler ve çakışma listesi (çözüm düğmeleriyle) */
export function SyncSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const s = useSyncState();
  const { data } = useLocalQuery(TABLES, open ? "details" : null, loadDetails);
  const [busy, setBusy] = useState(false);
  const reminder = useBackupReminder();
  const [foreignBusy, setForeignBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  async function handleForeign(action: "adopt" | "discard") {
    setForeignBusy(true);
    try {
      if (action === "adopt") await adoptForeignOps();
      else await discardForeignOps();
      toast.success(action === "adopt" ? "Bekleyen işlemler bu hesapla gönderilecek" : "Bekleyen işlemler silindi");
    } finally {
      setForeignBusy(false);
      setConfirmDiscard(false);
    }
  }

  async function runSync() {
    setBusy(true);
    try {
      await syncNow();
    } finally {
      setBusy(false);
    }
  }

  const statusLine = !s.online
    ? "Çevrimdışı — kayıtlar bu cihazda güvende, internet gelince gönderilecek."
    : s.foreignPending > 0
      ? "Başka hesabın bekleyen işlemleri var; onayınız olmadan gönderilmez."
      : s.access === "auth-expired"
      ? "Oturumun yenilenmesi gerekiyor; eşitleme durdu (veriler bu cihazda duruyor)."
      : s.syncing || s.pulling
        ? "Eşitleniyor…"
        : s.pending > 0
          ? "Gönderilmeyi bekleyen işlemler var."
          : "Tüm cihazlarla eşit.";

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Eşitleme"
      description={statusLine}
      footer={
        <Button
          type="button"
          onClick={runSync}
          disabled={busy || s.syncing}
          className="h-14 w-full rounded-2xl bg-gradient-to-b from-[#E6C661] to-gold text-base font-semibold text-primary-foreground"
        >
          {busy || s.syncing ? <Loader2 className="size-5 animate-spin" /> : <RefreshCw className="size-5" />}
          Şimdi eşitle
        </Button>
      }
    >
      <div className="space-y-6">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <Stat label="Bağlantı" value={s.online ? "Çevrimiçi" : "Çevrimdışı"} tone={s.online ? "ok" : "warn"} />
          <Stat label="Bekleyen işlem" value={String(s.pending)} tone={s.pending ? "warn" : "ok"} />
          <Stat
            label="Son eşitleme"
            value={s.lastSyncAt ? formatDistanceToNow(s.lastSyncAt, { addSuffix: true, locale: tr }) : "—"}
          />
          <Stat
            label="Sonraki deneme"
            value={
              s.nextRetryAt && s.pending
                ? formatDistanceToNow(s.nextRetryAt, { addSuffix: true, locale: tr })
                : s.pending && !s.online
                  ? "bağlantı gelince"
                  : "—"
            }
          />
        </dl>

        {s.foreignPending > 0 && (
          <section className="space-y-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm">
            <p className="flex gap-2 font-semibold text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              Bu cihazda başka bir hesabın {s.foreignPending} gönderilmemiş işlemi var
            </p>
            <p className="text-muted-foreground">
              Bu işlemler o hesapla girildi. Gönderirseniz kayıtların imzası SİZİN hesabınız olur. Mümkünse o hesapla
              giriş yapıp eşitleyin.
            </p>
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={foreignBusy}
                onClick={() => handleForeign("adopt")}
                className="h-12 rounded-2xl text-base"
              >
                Bu hesabın imzasıyla gönder
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={foreignBusy}
                onClick={() => (confirmDiscard ? handleForeign("discard") : setConfirmDiscard(true))}
                className="h-12 rounded-2xl text-base"
              >
                {confirmDiscard ? "Emin misiniz? Kalıcı olarak sil" : "Bu işlemleri sil"}
              </Button>
            </div>
          </section>
        )}

        <BackupReminderNote reminder={reminder} />

        {s.lastError && s.pending > 0 && (
          <p className="flex gap-2 rounded-2xl border border-border bg-surface-2 px-4 py-3 text-xs text-muted-foreground">
            <CloudOff className="mt-0.5 size-4 shrink-0" /> Son hata: {s.lastError}
          </p>
        )}

        {data && data.conflicts.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Uyarılar · {data.conflicts.length}
            </h3>
            {data.conflicts.map((c) => (
              <ConflictItem key={c.id} conflict={c} customers={data.customers} />
            ))}
          </section>
        )}

        {data && data.pending.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold tracking-[0.12em] text-muted-foreground uppercase">
              Sırada · {data.pending.length}
            </h3>
            <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {data.pending.slice(0, MAX_PENDING_SHOWN).map((op) => {
                const d = describeOp(op, data.rowFor(op), data.customers);
                return (
                  <li key={op.seq} className="px-4 py-3">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      {op.inflight && <Loader2 className="size-3.5 animate-spin text-gold" />}
                      {d.title}
                      {op.attempts > 0 && (
                        <span className="text-xs font-normal text-muted-foreground">· {op.attempts}. deneme</span>
                      )}
                    </p>
                    {d.detail && <p className="truncate text-sm text-muted-foreground">{d.detail}</p>}
                  </li>
                );
              })}
            </ul>
            {data.pending.length > MAX_PENDING_SHOWN && (
              <p className="px-1 text-xs text-muted-foreground">
                … ve {data.pending.length - MAX_PENDING_SHOWN} işlem daha
              </p>
            )}
          </section>
        )}

        {data && data.pending.length === 0 && data.conflicts.length === 0 && (
          <p className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-emerald-400" /> Bekleyen işlem ya da uyarı yok.
          </p>
        )}
      </div>
    </AppSheet>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" }) {
  return (
    <div className="rounded-2xl bg-surface-2 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "truncate font-medium",
          tone === "ok" && "text-emerald-400",
          tone === "warn" && "text-amber-300",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function ConflictItem({
  conflict: c,
  customers,
}: {
  conflict: ConflictRecord;
  customers: Map<string, CustomerLite>;
}) {
  const [busy, setBusy] = useState(false);
  const mine = describeRow(c.table, c.local_row ?? c.op.payload, customers);
  const theirs = c.server_row ? describeRow(c.table, c.server_row, customers) : null;

  async function act(action: ConflictAction, done: string) {
    setBusy(true);
    try {
      await resolveConflict(c.id, action);
      toast.success(done);
    } catch (err) {
      toast.error("Uygulanamadı", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  const actions: { label: string; action: ConflictAction; done: string; primary?: boolean }[] =
    c.kind === "overlap"
      ? [{ label: "Tamam", action: "dismiss", done: "Uyarı kapatıldı" }]
      : c.kind === "stale"
        ? [
            { label: "Sunucudakini koru", action: "keep-server", done: "Diğer cihazın sürümü korundu" },
            {
              label: c.op.kind === "delete" ? "Yine de sil" : "Benimkini uygula",
              action: "apply-mine",
              done: "Sizin sürümünüz kuyruğa alındı",
              primary: true,
            },
          ]
        : c.kind === "deleted"
          ? [
              { label: "Silinmiş kalsın", action: "keep-server", done: "Kayıt silinmiş kaldı" },
              { label: "Yeniden oluştur", action: "apply-mine", done: "Kayıt yeniden oluşturulacak", primary: true },
            ]
          : [
              { label: "Yok say", action: "dismiss", done: "İşlem iptal edildi" },
              { label: "Tekrar dene", action: "apply-mine", done: "Tekrar kuyruğa alındı", primary: true },
            ];

  return (
    <div className="space-y-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3">
      <div className="flex gap-3 text-sm">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-400" />
        <div className="min-w-0 space-y-1">
          <p className="font-semibold text-amber-200">
            {TABLE_LABEL[c.table]} · {CONFLICT_TITLE[c.kind]}
          </p>
          <p className="text-amber-100/80">{c.message}</p>
          {mine && (
            <p className="truncate text-amber-100/80">
              <span className="text-amber-100">Bu cihaz:</span> {mine}
            </p>
          )}
          {theirs && theirs !== mine && (
            <p className="truncate text-amber-100/80">
              <span className="text-amber-100">Sunucu:</span> {theirs}
            </p>
          )}
          {c.kind === "overlap" &&
            c.related.map((r) => (
              <p key={String(r.id)} className="truncate text-amber-100/80 tabular-nums">
                Çakışan: {describeRow("appointments", r, customers)}
              </p>
            ))}
        </div>
      </div>
      <div className="flex gap-2">
        {actions.map((a) => (
          <Button
            key={a.label}
            type="button"
            variant={a.primary ? "default" : "outline"}
            disabled={busy}
            onClick={() => act(a.action, a.done)}
            className={cn(
              "h-11 flex-1 rounded-xl text-sm",
              a.primary && "bg-amber-400 font-semibold text-[#0F0F11] hover:bg-amber-400/90",
            )}
          >
            {a.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
