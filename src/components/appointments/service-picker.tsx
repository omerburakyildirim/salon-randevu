"use client";

import { useState } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { Service } from "@/lib/database.types";
import { formatDuration } from "@/lib/format";
import { addMissingDefaultServices } from "@/lib/local/mutations";
import { isServiceActive, serviceKey } from "@/lib/services";
import { cn } from "@/lib/utils";

/**
 * Hazır işlemler için çoklu seçim butonları (toggle). Seçim sırası korunur ("Kesim + Keratin Bakım + Fön").
 * Gösterilen: aktif işlemler + (düzenlemede) kayıtta olup artık listede olmayan / pasif işlemler.
 */
export function ServicePicker({
  services,
  selected,
  extraNames,
  onToggle,
  canSeed,
  invalid,
}: {
  services: readonly Service[];
  selected: readonly string[];
  /** Kayıtta olup aktif hazır işlemlerde bulunmayan adlar (eski serbest metin, pasif işlem) */
  extraNames: readonly string[];
  onToggle: (name: string) => void;
  /** admin/patron: liste boşsa hazır işlemleri tek dokunuşla ekleyebilir */
  canSeed: boolean;
  invalid: boolean;
}) {
  const [seeding, setSeeding] = useState(false);
  const selectedKeys = new Set(selected.map(serviceKey));
  const active = services.filter(isServiceActive);
  const activeKeys = new Set(active.map((s) => serviceKey(s.name)));
  const extras = extraNames.filter((n) => !activeKeys.has(serviceKey(n)));

  async function seed() {
    setSeeding(true);
    try {
      const n = await addMissingDefaultServices(services);
      toast.success(n ? `${n} hazır işlem eklendi` : "Hazır işlemler zaten ekli");
    } catch (err) {
      toast.error("Eklenemedi", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setSeeding(false);
    }
  }

  if (active.length === 0 && extras.length === 0) {
    return (
      <div className="space-y-3 rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
        <p>Henüz hazır işlem yok. {canSeed ? "Temel kuaför işlemlerini ekleyin:" : "Yöneticiden Yönetim → İşlemler'den eklemesini isteyin."}</p>
        {canSeed && (
          <button
            type="button"
            onClick={seed}
            disabled={seeding}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gold-soft text-base font-semibold text-gold active:scale-[0.98] disabled:opacity-60"
          >
            {seeding ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="size-5" />}
            Hazır işlemleri ekle
          </button>
        )}
      </div>
    );
  }

  const chip = (key: string, name: string, sub: string | null) => {
    const on = selectedKeys.has(serviceKey(name));
    return (
      <button
        key={key}
        type="button"
        aria-pressed={on}
        onClick={() => onToggle(name)}
        className={cn(
          "relative flex min-h-14 flex-col justify-center rounded-2xl border-2 py-2 pr-9 pl-3 text-left transition-all active:scale-[0.97]",
          on
            ? "border-gold bg-gold-soft shadow-md shadow-gold/15"
            : cn("bg-surface-2 active:bg-muted", invalid ? "border-destructive/40" : "border-transparent"),
        )}
      >
        <span className={cn("block text-base leading-tight font-medium", on && "font-semibold text-gold")}>
          {name}
        </span>
        {sub && <span className="mt-0.5 block text-xs text-muted-foreground">{sub}</span>}
        <span
          aria-hidden
          className={cn(
            "absolute top-1/2 right-2.5 grid size-6 -translate-y-1/2 place-items-center rounded-full border-2 transition-colors",
            on ? "border-gold bg-gold text-primary-foreground" : "border-border",
          )}
        >
          {on && <Check className="size-3.5" strokeWidth={3} />}
        </span>
      </button>
    );
  };

  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="İşlemler">
      {active.map((s) => chip(s.id, s.name, formatDuration(s.default_duration_min)))}
      {extras.map((n) => chip(`extra-${n}`, n, "Listede yok"))}
    </div>
  );
}
