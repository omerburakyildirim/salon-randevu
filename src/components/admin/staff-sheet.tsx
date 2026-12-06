"use client";

import { useState, type FormEvent } from "react";
import { Check, Loader2, Pipette, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppSheet } from "@/components/common/app-sheet";
import { useSalon } from "@/components/app/salon-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createClient } from "@/lib/supabase/client";
import { nextStaffColor, STAFF_COLORS, withAlpha } from "@/lib/colors";
import type { Staff } from "@/lib/database.types";
import { cn } from "@/lib/utils";

/** Personel ekle / düzenle. `staff` verilmezse yeni kayıt. */
export function StaffSheet({
  open,
  onOpenChange,
  staff,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  staff: Staff | null;
}) {
  const supabase = createClient();
  const { staff: allStaff, upsertStaffLocal, removeStaffLocal } = useSalon();
  const isEdit = staff !== null;

  const [name, setName] = useState(staff?.name ?? "");
  const [color, setColor] = useState(
    staff?.color_hex ?? nextStaffColor(allStaff.map((s) => s.color_hex)),
  );
  const [active, setActive] = useState(staff?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isCustomColor = !STAFF_COLORS.some((c) => c.toUpperCase() === color.toUpperCase());

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Personel adı boş olamaz");
      return;
    }
    setSaving(true);

    const result = isEdit
      ? await supabase
          .from("staff")
          .update({ name: trimmed, color_hex: color.toUpperCase(), is_active: active })
          .eq("id", staff.id)
          .select()
          .single()
      : await supabase
          .from("staff")
          .insert({
            name: trimmed,
            color_hex: color.toUpperCase(),
            sort_order: allStaff.reduce((m, s) => Math.max(m, s.sort_order), -1) + 1,
          })
          .select()
          .single();

    setSaving(false);
    if (result.error) {
      toast.error("Kaydedilemedi", { description: result.error.message });
      return;
    }
    upsertStaffLocal(result.data);
    toast.success(isEdit ? "Personel güncellendi" : `${trimmed} eklendi`);
    onOpenChange(false);
  }

  async function onDelete() {
    if (!isEdit) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("staff").delete().eq("id", staff.id);
    setSaving(false);
    if (error) {
      toast.error("Silinemedi", { description: error.message });
      return;
    }
    removeStaffLocal(staff.id);
    toast.success(`${staff.name} silindi`);
    onOpenChange(false);
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? "Personeli düzenle" : "Yeni personel"}
      description="Takvimde bu renkle görünecek"
      footer={
        <div className="flex gap-3">
          {isEdit && (
            <Button
              type="button"
              variant="destructive"
              onClick={onDelete}
              disabled={saving}
              className={cn("h-12 rounded-2xl text-base", confirmDelete ? "flex-1" : "w-12 px-0")}
              aria-label="Personeli sil"
            >
              <Trash2 className="size-5" />
              {confirmDelete && "Emin misiniz? Sil"}
            </Button>
          )}
          <Button
            type="submit"
            form="staff-form"
            disabled={saving || !name.trim()}
            className="h-12 flex-1 rounded-2xl text-base font-semibold"
          >
            {saving ? <Loader2 className="size-5 animate-spin" /> : "Kaydet"}
          </Button>
        </div>
      }
    >
      <form id="staff-form" onSubmit={onSubmit} className="space-y-6">
        {/* Önizleme */}
        <div
          className="flex items-center gap-3 rounded-2xl border p-4 transition-colors"
          style={{ borderColor: withAlpha(color, 0.5), backgroundColor: withAlpha(color, 0.1) }}
        >
          <span
            className="grid size-11 place-items-center rounded-full text-lg font-semibold text-[#0F0F11]"
            style={{ backgroundColor: color }}
          >
            {(name.trim()[0] ?? "?").toLocaleUpperCase("tr")}
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold">{name.trim() || "Personel adı"}</p>
            <p className="text-sm text-muted-foreground">Takvim önizlemesi</p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="staff-name" className="text-sm text-muted-foreground">
            Ad
          </Label>
          <Input
            id="staff-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Örn. Ayşe"
            autoComplete="off"
            autoCapitalize="words"
            className="h-12 rounded-2xl bg-surface-2 px-4 text-base dark:bg-surface-2"
          />
        </div>

        <div className="space-y-3">
          <Label className="text-sm text-muted-foreground">Renk</Label>
          <div className="grid grid-cols-6 gap-3">
            {STAFF_COLORS.map((c) => {
              const selected = c.toUpperCase() === color.toUpperCase();
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={`Renk ${c}`}
                  aria-pressed={selected}
                  onClick={() => setColor(c)}
                  className={cn(
                    "grid aspect-square place-items-center rounded-full transition-transform active:scale-90",
                    selected && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
                  )}
                  style={{ backgroundColor: c }}
                >
                  {selected && <Check className="size-5 text-[#0F0F11]" strokeWidth={3} />}
                </button>
              );
            })}
            {/* Özel renk */}
            <label
              className={cn(
                "relative grid aspect-square cursor-pointer place-items-center rounded-full border border-dashed border-muted-foreground/50",
                isCustomColor && "border-solid ring-2 ring-foreground ring-offset-2 ring-offset-card",
              )}
              style={isCustomColor ? { backgroundColor: color } : undefined}
              aria-label="Özel renk seç"
            >
              <Pipette className={cn("size-5", isCustomColor ? "text-[#0F0F11]" : "text-muted-foreground")} />
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value.toUpperCase())}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        {isEdit && (
          <label className="flex items-center justify-between gap-4 rounded-2xl bg-surface-2 px-4 py-3">
            <div>
              <p className="font-medium">Aktif</p>
              <p className="text-sm text-muted-foreground">Pasif personel filtrede ve yeni randevuda görünmez</p>
            </div>
            <Switch checked={active} onCheckedChange={setActive} />
          </label>
        )}
      </form>
    </AppSheet>
  );
}
