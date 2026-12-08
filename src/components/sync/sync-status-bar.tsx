"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CloudUpload, KeyRound, RefreshCw, WifiOff } from "lucide-react";
import { syncNow, useSyncState } from "@/lib/local/sync-engine";
import { cn } from "@/lib/utils";
import { SyncSheet } from "./sync-sheet";

/**
 * Üst bardaki eşitleme durumu (sayfa başlıklarının altında ince satır).
 *  - Çevrimiçi + kuyruk boş + uyarı yok → gizli
 *  - Çevrimdışı                         → "Çevrimdışı Mod (X işlem bekliyor)"
 *  - Gönderiliyor                       → "Eşitleniyor…" (dönen simge)
 *  - Çevrimiçi ama bekleyen var         → "X işlem bekliyor" + "Şimdi eşitle"
 *  - Çakışma / ret                      → "X eşitleme uyarısı" + "İncele"
 * Satıra dokununca ayrıntı (Eşitleme) çekmecesi açılır.
 */
export function SyncStatusBar({ className }: { className?: string }) {
  const s = useSyncState();
  const router = useRouter();
  const [sheet, setSheet] = useState({ open: false, key: 0 });
  const openSheet = () => setSheet((v) => ({ open: true, key: v.key + 1 }));

  if (!s.running) return null;

  const warnings = s.conflicts > 0 ? ` · ${s.conflicts} uyarı` : "";
  let tone: "muted" | "warn" | "busy" = "muted";
  let Icon = WifiOff;
  let label: string;
  let action: { label: string; run: () => void } | null = null;

  if (s.access === "auth-expired") {
    tone = "warn";
    Icon = KeyRound;
    label = `Oturum yenilenmeli · ${s.pending} işlem bekliyor`;
    action = { label: "Giriş yap", run: () => router.push("/login?reauth=1") };
  } else if (s.foreignPending > 0) {
    tone = "warn";
    Icon = AlertTriangle;
    label = `Başka hesabın ${s.foreignPending} işlemi onay bekliyor`;
    action = { label: "İncele", run: openSheet };
  } else if (!s.online) {
    tone = "warn";
    Icon = WifiOff;
    label = `Çevrimdışı Mod${s.pending ? ` (${s.pending} işlem bekliyor)` : ""}${warnings}`;
  } else if (s.syncing && s.pending > 0) {
    tone = "busy";
    Icon = RefreshCw;
    label = `Eşitleniyor… (${s.pending})${warnings}`;
  } else if (s.pending > 0) {
    tone = "muted";
    Icon = CloudUpload;
    label = `${s.pending} işlem bekliyor${warnings}`;
    action = { label: "Şimdi eşitle", run: () => void syncNow() };
  } else if (s.conflicts > 0) {
    tone = "warn";
    Icon = AlertTriangle;
    label = `${s.conflicts} eşitleme uyarısı`;
    action = { label: "İncele", run: openSheet };
  } else {
    return (
      <SyncSheet key={sheet.key} open={sheet.open} onOpenChange={(open) => setSheet((v) => ({ ...v, open }))} />
    );
  }

  return (
    <>
      <div className={cn("px-5 pb-2", className)}>
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "flex min-h-10 items-center gap-2 rounded-xl border px-3 text-sm",
            tone === "warn" && "border-amber-400/40 bg-amber-400/10 text-amber-200",
            tone === "busy" && "border-gold/40 bg-gold-soft text-gold",
            tone === "muted" && "border-border bg-surface-2 text-muted-foreground",
          )}
        >
          <button
            type="button"
            onClick={openSheet}
            className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left"
            aria-label="Eşitleme ayrıntıları"
          >
            <Icon className={cn("size-4 shrink-0", tone === "busy" && "animate-spin")} />
            <span className="truncate">{label}</span>
          </button>
          {action && (
            <button
              type="button"
              onClick={action.run}
              className="-mr-1 h-9 shrink-0 rounded-lg px-3 text-sm font-semibold text-gold active:bg-muted"
            >
              {action.label}
            </button>
          )}
        </div>
      </div>
      <SyncSheet key={sheet.key} open={sheet.open} onOpenChange={(open) => setSheet((v) => ({ ...v, open }))} />
    </>
  );
}
