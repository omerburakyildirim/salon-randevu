"use client";

import { Minus, Plus } from "lucide-react";
import { formatDuration } from "@/lib/format";
import { minToHHMM, WORK_END_MIN, WORK_START_MIN } from "@/lib/time";
import { cn } from "@/lib/utils";

// Çalışma aralığındaki başlangıç saatleri: 08 … 19 (12 saat → 6 sütunlu 2 satır)
const HOURS = Array.from(
  { length: (WORK_END_MIN - WORK_START_MIN) / 60 },
  (_, i) => WORK_START_MIN / 60 + i,
);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5); // 00, 05 … 55

/**
 * Klavyesiz, iki dokunuşla saat seçimi: önce saat, sonra dakika.
 * Izgara dikey akar; yatay kaydırma/taşma yok, her hücre ≥ 44px.
 */
export function TimePicker({
  startMin,
  onStartChange,
  durationMin,
  onDurationChange,
}: {
  startMin: number | null;
  onStartChange: (min: number) => void;
  durationMin: number;
  onDurationChange: (min: number) => void;
}) {
  const hour = startMin === null ? null : Math.floor(startMin / 60);
  const minute = startMin === null ? null : startMin % 60;
  const endMin = startMin === null ? null : startMin + durationMin;

  // Aralık dışındaki mevcut bir randevunun saati (ör. 20:30) düzenlemede kaybolmasın
  const hours = hour !== null && !HOURS.includes(hour) ? [...HOURS, hour].sort((a, b) => a - b) : HOURS;

  // 15 dk'nın altında 5'er, üstünde 15'er dakika
  const step = (dir: 1 | -1) => {
    const d = durationMin;
    const next =
      dir === 1 ? (d < 15 ? d + 5 : d + 15) : d > 15 ? Math.max(15, d - 15) : Math.max(5, d - 5);
    onDurationChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-6 gap-2" role="group" aria-label="Saat">
        {hours.map((h) => (
          <button
            key={h}
            type="button"
            aria-pressed={h === hour}
            onClick={() => onStartChange(h * 60 + (minute ?? 0))}
            className={cn(
              "h-12 rounded-xl text-base font-semibold tabular-nums transition-colors",
              h === hour ? "bg-gold text-primary-foreground" : "bg-surface-2 active:bg-muted",
            )}
          >
            {String(h).padStart(2, "0")}
          </button>
        ))}
      </div>

      <div
        className={cn("grid grid-cols-6 gap-2 transition-opacity", hour === null && "pointer-events-none opacity-40")}
        role="group"
        aria-label="Dakika"
      >
        {MINUTES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={m === minute}
            disabled={hour === null}
            onClick={() => hour !== null && onStartChange(hour * 60 + m)}
            className={cn(
              "h-11 rounded-xl text-sm font-medium tabular-nums transition-colors",
              m === minute ? "bg-gold-soft text-gold ring-1 ring-gold/60" : "bg-surface-2/70 active:bg-muted",
            )}
          >
            :{String(m).padStart(2, "0")}
          </button>
        ))}
      </div>

      {/* Süre ve özet */}
      <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-2">
        <button
          type="button"
          aria-label="Süreyi azalt"
          onClick={() => step(-1)}
          disabled={durationMin <= 5}
          className="grid size-12 shrink-0 place-items-center rounded-xl bg-card active:bg-muted disabled:opacity-40"
        >
          <Minus className="size-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="text-base font-semibold tabular-nums">
            {startMin === null || endMin === null ? (
              <span className="text-muted-foreground">Saat seçin</span>
            ) : (
              <>
                {minToHHMM(startMin)} – {endMin >= 24 * 60 ? "24:00" : minToHHMM(endMin)}
              </>
            )}
          </p>
          <p className="text-sm text-muted-foreground">{formatDuration(durationMin)}</p>
          {endMin !== null && endMin > WORK_END_MIN && (
            <p className="text-xs text-amber-400">Kapanış saatini ({minToHHMM(WORK_END_MIN)}) geçiyor</p>
          )}
        </div>
        <button
          type="button"
          aria-label="Süreyi artır"
          onClick={() => step(1)}
          className="grid size-12 shrink-0 place-items-center rounded-xl bg-card active:bg-muted"
        >
          <Plus className="size-5" />
        </button>
      </div>
    </div>
  );
}
