import type { ReactNode } from "react";
import { SyncStatusBar } from "@/components/sync/sync-status-bar";

/** Sekme sayfaları için yapışkan, bulanık arka planlı başlık (altında eşitleme durumu) */
export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-border/60 bg-background/85 pt-safe backdrop-blur-xl">
      <div className="flex min-h-16 items-center justify-between gap-3 px-5 py-3">
        <div className="min-w-0">
          <h1 className="truncate font-display text-[1.7rem] leading-tight font-semibold">{title}</h1>
          {subtitle && <p className="truncate text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      <SyncStatusBar />
    </header>
  );
}
