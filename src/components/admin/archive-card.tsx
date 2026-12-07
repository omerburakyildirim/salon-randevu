"use client";

import { Archive } from "lucide-react";
import { useCalendar } from "@/components/app/calendar-provider";
import { Switch } from "@/components/ui/switch";

/**
 * Yönetim → "Geçmiş randevuları göster" (varsayılan kapalı, yalnızca admin/patron).
 * Günü geçen randevular (Türkiye saatine göre bugünden önce) veritabanından silinmez;
 * kapalıyken takvim, Ara / Uzak ve müşteri geçmişinde gizlenir. Tercih bu cihazda saklanır.
 */
export function ArchiveCard() {
  const { showPast, setShowPast } = useCalendar();

  return (
    <section className="space-y-3">
      <h2 className="px-1 text-sm font-semibold tracking-[0.14em] text-muted-foreground uppercase">Arşiv</h2>
      <label className="flex min-h-16 cursor-pointer items-center gap-4 rounded-3xl border border-border bg-card px-4 py-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-gold">
          <Archive className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-medium">Geçmiş randevuları göster</span>
          <span className="block text-sm text-muted-foreground">
            {showPast
              ? "Takvim ve listelerde geçmiş günler görünüyor."
              : "Kapalı: yalnızca bugün ve sonrası görünür. Geçmiş kayıtlar silinmez."}
          </span>
        </span>
        <Switch checked={showPast} onCheckedChange={setShowPast} aria-label="Geçmiş randevuları göster" />
      </label>
    </section>
  );
}
