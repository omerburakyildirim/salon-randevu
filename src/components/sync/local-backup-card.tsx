"use client";

import { useRef, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { AlertTriangle, ChevronRight, FileDown, FileUp, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useSalon } from "@/components/app/salon-provider";
import { Button } from "@/components/ui/button";
import { downloadFile } from "@/lib/csv";
import { formatTr } from "@/lib/dates";
import {
  exportLocalBackup,
  importLocalBackup,
  inspectBackup,
  type BackupPreview,
  type ImportSummary,
} from "@/lib/local/backup";
import { markBackupDone, useBackupReminder } from "@/lib/local/backup-reminder";
import { useSyncState } from "@/lib/local/sync-engine";
import { cn } from "@/lib/utils";
import { BackupReminderNote } from "./backup-reminder-note";
import { SyncSheet } from "./sync-sheet";

const COUNT_LABELS: [keyof ImportSummary["before"], string][] = [
  ["appointments", "Randevu"],
  ["customers", "Müşteri"],
  ["services", "İşlem"],
  ["staff", "Personel"],
];

/**
 * Çevrimdışı / acil durum: eşitleme durumu + yerel verinin JSON yedeği.
 * Uzun internet kesintisinde bir telefonda alınan yedek, dosya paylaşımıyla (AirDrop, WhatsApp,
 * Bluetooth…) diğer telefona aktarılıp "Yedekten geri yükle" ile birleştirilebilir.
 * Geri yükleme: dosya doğrulanır → önizleme + onay → birleştirme → önce/sonra özeti.
 */
export function LocalBackupCard() {
  const { isManager } = useSalon();
  const s = useSyncState();
  const reminder = useBackupReminder();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [sheet, setSheet] = useState({ open: false, key: 0 });
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  async function onExport() {
    setBusy("export");
    try {
      const backup = await exportLocalBackup();
      const stamp = formatTr(new Date(), "yyyy-MM-dd-HHmm");
      const saved = await downloadFile(`yerel-yedek-${stamp}.json`, JSON.stringify(backup), "application/json");
      if (!saved) return;
      markBackupDone();
      const c = backup.counts;
      toast.success("Yerel yedek hazır", {
        description: c
          ? `${c.appointments} randevu, ${c.customers} müşteri, ${c.services} işlem, ${c.staff} personel · ${c.outbox} bekleyen işlem`
          : undefined,
      });
    } catch (err) {
      toast.error("Yedek alınamadı", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  }

  /** 1) Dosyayı oku + doğrula → önizleme (henüz hiçbir şey yazılmaz) */
  async function onPick(file: File) {
    setResult(null);
    setImportError(null);
    try {
      setPreview(inspectBackup(await file.text()));
    } catch (err) {
      setPreview(null);
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  /** 2) Onaylandı → birleştir */
  async function onConfirmImport() {
    if (!preview) return;
    setBusy("import");
    try {
      const summary = await importLocalBackup(preview, { isManager });
      setResult(summary);
      setPreview(null);
      toast.success("Yedek birleştirildi");
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
      setPreview(null);
    } finally {
      setBusy(null);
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

        <BackupReminderNote reminder={reminder} />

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
          <FileUp className="size-5" />
          Yedekten geri yükle
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onPick(file);
          }}
        />

        {importError && (
          <p role="alert" className="flex gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 px-3 py-3 text-sm text-destructive">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="font-semibold">Geri yüklenemedi.</span> {importError} Hiçbir veri değiştirilmedi.
            </span>
          </p>
        )}

        {preview && (
          <div className="space-y-3 rounded-2xl border border-gold/40 bg-gold-soft/40 p-3">
            <p className="text-sm font-semibold">Bu yedek birleştirilsin mi?</p>
            <ul className="space-y-1 text-sm text-muted-foreground">
              <li>
                Alınma: <span className="text-foreground">{preview.exported_at ? formatTr(new Date(preview.exported_at), "d MMMM yyyy HH:mm") : "bilinmiyor"}</span>
                {preview.exported_by && <> · {preview.exported_by}</>}
              </li>
              <li>
                {preview.counts.appointments} randevu · {preview.counts.customers} müşteri · {preview.counts.services} işlem ·{" "}
                {preview.counts.staff} personel
              </li>
              <li>{preview.counts.outbox} gönderilmemiş işlem bu cihazın eşitleme sırasına eklenecek</li>
            </ul>
            {preview.otherAccount && (
              <p className="flex gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                Bu yedek başka bir hesaptan alınmış; içindeki bekleyen işlemler SİZİN hesabınızın imzasıyla gönderilecek.
              </p>
            )}
            <p className="text-xs text-muted-foreground">Mevcut veriler silinmez; yalnızca eksikler eklenir, eski sürümler güncellenir.</p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setPreview(null)} className="h-12 flex-1 rounded-2xl text-base">
                Vazgeç
              </Button>
              <Button
                type="button"
                disabled={busy !== null}
                onClick={onConfirmImport}
                className="h-12 flex-1 rounded-2xl text-base font-semibold"
              >
                {busy === "import" ? <Loader2 className="size-5 animate-spin" /> : "Birleştir"}
              </Button>
            </div>
          </div>
        )}

        {result && (
          <div className="space-y-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">
            <p className="font-semibold text-emerald-300">Yedek birleştirildi</p>
            <p className="text-muted-foreground">
              {result.added} kayıt eklendi · {result.updated} güncellendi · {result.queued} işlem eşitleme sırasına alındı
              {result.skipped ? ` · ${result.skipped} atlandı` : ""}
            </p>
            <table className="w-full text-left tabular-nums">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="font-normal" />
                  <th className="font-normal">Önce</th>
                  <th className="font-normal">Sonra</th>
                </tr>
              </thead>
              <tbody>
                {COUNT_LABELS.map(([k, label]) => (
                  <tr key={k}>
                    <td>{label}</td>
                    <td>{result.before[k]}</td>
                    <td className={cn(result.after[k] !== result.before[k] && "font-semibold text-emerald-300")}>
                      {result.after[k]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" onClick={() => setResult(null)} className="h-10 text-sm text-muted-foreground">
              Kapat
            </button>
          </div>
        )}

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
