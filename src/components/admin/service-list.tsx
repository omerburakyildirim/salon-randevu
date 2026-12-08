"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Clock, Loader2, Scissors, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/empty-state";
import type { Service } from "@/lib/database.types";
import { formatDuration, formatMoney } from "@/lib/format";
import { addMissingDefaultServices, saveService } from "@/lib/local/mutations";
import { isServiceActive, missingDefaultServices } from "@/lib/services";
import { cn } from "@/lib/utils";

/**
 * Yönetim → İşlemler: hazır işlem butonlarının listesi. Dokun → düzenle (ad, süre, fiyat, aktif);
 * oklar → randevu formundaki sıra. Tüm değişiklikler yerel veritabanı + kuyruk (çevrimdışı da çalışır).
 */
export function ServiceList({
  services,
  onOpen,
}: {
  /** sort_order'a göre sıralı */
  services: readonly Service[];
  onOpen: (s: Service) => void;
}) {
  const [busy, setBusy] = useState(false);
  const missing = missingDefaultServices(services);

  async function move(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= services.length) return;
    const order = [...services];
    [order[index], order[target]] = [order[target], order[index]];
    setBusy(true);
    try {
      // Sıra numaraları 10'ar aralıkla yeniden yazılır; yalnızca değişenler kuyruğa girer
      for (const [i, s] of order.entries()) {
        const sortOrder = (i + 1) * 10;
        if ((s.sort_order ?? 0) !== sortOrder) await saveService(s.id, { sort_order: sortOrder });
      }
    } catch (err) {
      toast.error("Sıra değiştirilemedi", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function seed() {
    setBusy(true);
    try {
      const n = await addMissingDefaultServices(services);
      toast.success(n ? `${n} hazır işlem eklendi` : "Hazır işlemler zaten ekli");
    } catch (err) {
      toast.error("Eklenemedi", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  const seedButton = missing.length > 0 && (
    <button
      type="button"
      onClick={seed}
      disabled={busy}
      className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-gold/50 text-base font-semibold text-gold active:scale-[0.98] disabled:opacity-60"
    >
      {busy ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
      {services.length === 0 ? "Hazır kuaför işlemlerini ekle" : `Eksik hazır işlemleri ekle (${missing.length})`}
    </button>
  );

  if (services.length === 0) {
    return (
      <div className="space-y-3">
        <EmptyState
          icon={Scissors}
          title="Henüz işlem yok"
          description="Kesim, fön, boya… Randevu formunda tek dokunuşla seçilen butonlar olur."
        />
        {seedButton}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card">
        {services.map((s, i) => {
          const active = isServiceActive(s);
          return (
            <li key={s.id} className="flex items-center">
              <button
                type="button"
                onClick={() => onOpen(s)}
                className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left transition-colors active:bg-muted"
              >
                <span
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-gold",
                    !active && "opacity-40 grayscale",
                  )}
                >
                  <Scissors className="size-5" />
                </span>
                <span className={cn("min-w-0 flex-1", !active && "opacity-55")}>
                  <span className="block truncate text-base font-medium">{s.name}</span>
                  <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Clock className="size-3.5" />
                    {formatDuration(s.default_duration_min)}
                    <span aria-hidden>·</span>
                    {formatMoney(Number(s.default_price))}
                    {!active && <span className="text-destructive">· Pasif</span>}
                  </span>
                </span>
              </button>
              <div className="mr-2 flex shrink-0 items-center">
                <button
                  type="button"
                  aria-label={`${s.name} yukarı`}
                  disabled={busy || i === 0}
                  onClick={() => move(i, -1)}
                  className="grid size-11 place-items-center rounded-full text-muted-foreground active:bg-muted disabled:opacity-25"
                >
                  <ChevronUp className="size-5" />
                </button>
                <button
                  type="button"
                  aria-label={`${s.name} aşağı`}
                  disabled={busy || i === services.length - 1}
                  onClick={() => move(i, 1)}
                  className="grid size-11 place-items-center rounded-full text-muted-foreground active:bg-muted disabled:opacity-25"
                >
                  <ChevronDown className="size-5" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {seedButton}
    </div>
  );
}
