import { Scissors } from "lucide-react";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "relative grid place-items-center rounded-[1.75rem] border border-gold/30 bg-gradient-to-b from-surface-2 to-surface shadow-[0_20px_60px_-20px_rgb(212_175_55/0.45)]",
        className,
      )}
    >
      <div className="absolute inset-px rounded-[calc(1.75rem-1px)] bg-gradient-to-b from-white/[0.06] to-transparent" />
      <Scissors className="relative size-1/2 -rotate-90 text-gold" strokeWidth={1.6} />
    </div>
  );
}
