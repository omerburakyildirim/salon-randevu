"use client";

import Link from "next/link";
import { UserPlus } from "lucide-react";
import { useCalendar } from "@/components/app/calendar-provider";
import { useSalon } from "@/components/app/salon-provider";
import { withAlpha } from "@/lib/colors";
import { cn } from "@/lib/utils";

/** "Tümü" + her aktif personel için renkli hap butonlar */
export function StaffFilter() {
  const { activeStaff } = useSalon();
  const { staffFilter, setStaffFilter } = useCalendar();

  // Seçili personel pasife alındı/silindiyse "Tümü" gibi davran
  const current = activeStaff.some((s) => s.id === staffFilter) ? staffFilter : "all";

  const pill =
    "flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-all duration-200 select-none active:scale-95";

  return (
    <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-1" role="tablist" aria-label="Personel filtresi">
      <button
        type="button"
        role="tab"
        aria-selected={current === "all"}
        onClick={() => setStaffFilter("all")}
        className={cn(
          pill,
          current === "all"
            ? "border-foreground bg-foreground text-background"
            : "border-border bg-surface text-muted-foreground",
        )}
      >
        Tümü
      </button>

      {activeStaff.map((s) => {
        const active = current === s.id;
        return (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setStaffFilter(active ? "all" : s.id)}
            className={cn(pill, active ? "text-foreground" : "border-border bg-surface text-muted-foreground")}
            style={
              active
                ? { backgroundColor: withAlpha(s.color_hex, 0.18), borderColor: withAlpha(s.color_hex, 0.7) }
                : undefined
            }
          >
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: s.color_hex, boxShadow: `0 0 10px ${withAlpha(s.color_hex, 0.6)}` }}
            />
            {s.name}
          </button>
        );
      })}

      {activeStaff.length === 0 && (
        <Link href="/yonetim" className={cn(pill, "border-dashed border-gold/50 text-gold")}>
          <UserPlus className="size-4" /> Personel ekle
        </Link>
      )}
    </div>
  );
}
