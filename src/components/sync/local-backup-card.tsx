"use client";

import { useRef, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { ChevronRight, FileDown, FileUp, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useSalon } from "@/components/app/salon-provider";
import { downloadFile } from "@/lib/csv";
import { formatTr } from "@/lib/dates";
import { exportLocalBackup, importLocalBackup } from "@/lib/local/backup";
import { useSyncState } from "@/lib/local/sync-engine";
import { SyncSheet } from "./sync-sheet";

/**
 * Çevrimdışı / acil durum: eşitleme durumu + yerel verinin JSON yedeği.
 * Uzun internet kesintisinde bir telefonda alınan yedek, dosya paylaşımıyla (AirDrop, WhatsApp,
 * Bluetooth…) diğer telefona aktarılıp "Yedekten geri yükle" ile birleştirilebilir.
 */
export function LocalBackupCard() {
  const { isManager } = useSalon();
  const s = useSyncState();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [sheet, setSheet] = useState({ open: false, key: 0 });

  async function onExport() {
    setBusy("export");
    try {
      const backup = await exportLocalBackup();
      const stamp = formatTr(new Date(), "yyyy-MM-dd-HHmm");
      await downloadFile(`yerel-yedek-${stamp}.json`, JSON.stringify(backup), "application/json");
      const n = backup.tables.appointments.length;
      toast.success("Yerel yedek hazır", {
        description: `${n} randevu, ${backup.tables.customers.length} müşteri, ${backup.outbox.length} bekleyen işlem`,
      });
    } catch (err) {
      toast.error("Yedek alınamadı", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  }

  async function onImport(file: File) {
    setBusy("import");
    try {
      const summary = await importLocalBackup(await file.text(), { isManager });
      toast.success("Yedek birleştirildi", {
        description:
          `${summary.added} kayıt eklendi, ${summary.updated} güncellendi, ${summary.queued} işlem eşitleme sırasına alındı` +
          (summary.skipped ? ` (${summary.skipped} atlandı)` : ""),
      });
    } catch (err) {
      toast.error("Geri yüklenemedi", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const syncSummary = !s.online
    ? `Çevrimdışı · ${s.pending} işlem bekliyor`
    : s.pending
      ? `${s.pending} işlem bekliyor`
      : s.lastSyncAt
        ? `Eşit · ${formatDistanceToNow(s.lastSyncAt, { addSuffix: true, locale: tr })}`
        : "Eşit";

  return (
    <section className="space-y-3">
      <h2 className="px-1 text-sm font-semibold tracking-[0.14em] text-muted-foreground uppercase">
        Çevrimdışı & eşitleme
      </h2>
      <div className="space-y-2 rounded-3xl border border-border bg-card p-3">
        <button
          type="button"
          onClick={() => setSheet((v) => ({ open: true, key: v.key + 1 }))}
          className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 text-left active:bg-muted"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-gold">
            <RefreshCw className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-medium">Eşitleme durumu</span>
            <span className="block truncate text-sm text-muted-foreground">
              {syncSummary}
              {s.conflicts ? ` · ${s.conflicts} uyarı` : ""}
            </span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
        </button>

        <button
          type="button"
          disabled={busy !== null}
          onClick={onExport}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-surface-2 text-base font-semibold text-gold active:scale-[0.98] disabled:opacity-60"
        >
          {busy === "export" ? <Loader2 className="size-5 animate-spin" /> : <FileDown className="size-5" />}
          Yerel veriyi yedekle (JSON indir)
        </button>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => fileRef.current?.click()}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base font-medium text-gold active:bg-muted disabled:opacity-60"
        >
          {busy === "import" ? <Loader2 className="size-5 animate-spin" /> : <FileUp className="size-5" />}
          Yedekten geri yükle
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onImport(file);
          }}
        />
        <p className="px-2 pb-1 text-xs text-muted-foreground">
          Uygulama internetsiz de tam çalışır; kayıtlar bağlantı gelince otomatik eşitlenir. Uzun kesintide bu
          dosyayı başka telefona gönderip “Yedekten geri yükle” ile aktarabilirsiniz — mevcut veriler silinmez,
          birleştirilir.
        </p>
      </div>
      <SyncSheet key={sheet.key} open={sheet.open} onOpenChange={(open) => setSheet((v) => ({ ...v, open }))} />
    </section>
  );
}
