"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppSheet } from "@/components/common/app-sheet";
import { useSalon } from "@/components/app/salon-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import type { Service } from "@/lib/database.types";
import { formatDuration, parseMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

/** İşlem türü ekle / düzenle. `service` verilmezse yeni kayıt. */
export function ServiceSheet({
  open,
  onOpenChange,
  service,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  service: Service | null;
}) {
  const supabase = createClient();
  const { upsertServiceLocal, removeServiceLocal } = useSalon();
  const isEdit = service !== null;

  const [name, setName] = useState(service?.name ?? "");
  const [duration, setDuration] = useState(String(service?.default_duration_min ?? 30));
  const [price, setPrice] = useState(
    service ? String(service.default_price).replace(".", ",") : "",
  );
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const durationNum = Number(duration);
  // Herhangi bir pozitif tam sayı dakika kabul edilir (5, 10, 17, 180 …)
  const durationValid = duration !== "" && Number.isInteger(durationNum) && durationNum > 0;
  const priceNum = parseMoney(price);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return toast.error("İşlem adı boş olamaz");
    if (!durationValid) return toast.error("Süre 0'dan büyük bir dakika değeri olmalı");
    if (priceNum === null) return toast.error("Fiyat geçersiz");

    setSaving(true);
    const payload = { name: trimmed, default_duration_min: durationNum, default_price: priceNum };
    const result = isEdit
      ? await supabase.from("services").update(payload).eq("id", service.id).select().single()
      : await supabase.from("services").insert(payload).select().single();
    setSaving(false);

    if (result.error) {
      toast.error("Kaydedilemedi", { description: result.error.message });
      return;
    }
    upsertServiceLocal(result.data);
    toast.success(isEdit ? "İşlem güncellendi" : `${trimmed} eklendi`);
    onOpenChange(false);
  }

  async function onDelete() {
    if (!isEdit) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    // RLS engellerse Supabase hata DÖNMEZ, 0 satır siler → silinen satırı geri isteyip doğrula
    const { data: deleted, error } = await supabase.from("services").delete().eq("id", service.id).select("id");
    setSaving(false);
    if (error || !deleted?.length) {
      toast.error("Silinemedi", { description: error?.message ?? "Bu işlem için yetkiniz yok." });
      return;
    }
    removeServiceLocal(service.id);
    toast.success(`${service.name} silindi`);
    onOpenChange(false);
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? "İşlemi düzenle" : "Yeni işlem"}
      description="Randevu eklerken süre ve fiyat otomatik dolar"
      footer={
        <div className="flex gap-3">
          {isEdit && (
            <Button
              type="button"
              variant="destructive"
              onClick={onDelete}
              disabled={saving}
              className={cn("h-12 rounded-2xl text-base", confirmDelete ? "flex-1" : "w-12 px-0")}
              aria-label="İşlemi sil"
            >
              <Trash2 className="size-5" />
              {confirmDelete && "Emin misiniz? Sil"}
            </Button>
          )}
          <Button
            type="submit"
            form="service-form"
            disabled={saving || !name.trim()}
            className="h-12 flex-1 rounded-2xl text-base font-semibold"
          >
            {saving ? <Loader2 className="size-5 animate-spin" /> : "Kaydet"}
          </Button>
        </div>
      }
    >
      <form id="service-form" onSubmit={onSubmit} noValidate className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="service-name" className="text-sm text-muted-foreground">
            İşlem adı
          </Label>
          <Input
            id="service-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Örn. Saç kesimi, Dip boya, Fön"
            autoComplete="off"
            className="h-12 rounded-2xl bg-surface-2 px-4 text-base dark:bg-surface-2"
          />
        </div>

        <div className="space-y-3">
          <Label htmlFor="service-duration" className="text-sm text-muted-foreground">
            Varsayılan süre
          </Label>
          <div className="grid grid-cols-4 gap-2">
            {DURATIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDuration(String(d))}
                className={cn(
                  "h-11 rounded-xl text-sm font-medium transition-colors",
                  durationNum === d ? "bg-gold text-primary-foreground" : "bg-surface-2 active:bg-muted",
                )}
              >
                {formatDuration(d)}
              </button>
            ))}
          </div>
          <div className="relative">
            <Input
              id="service-duration"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              value={duration}
              onChange={(e) => setDuration(e.target.value.replace(/\D/g, ""))}
              aria-invalid={duration !== "" && !durationValid}
              className="h-12 rounded-2xl bg-surface-2 pr-14 pl-4 text-base dark:bg-surface-2"
            />
            <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground">
              dk
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="service-price" className="text-sm text-muted-foreground">
            Varsayılan fiyat
          </Label>
          <div className="relative">
            <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground">
              ₺
            </span>
            <Input
              id="service-price"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="0"
              aria-invalid={priceNum === null}
              className="h-12 rounded-2xl bg-surface-2 pr-4 pl-9 text-base dark:bg-surface-2"
            />
          </div>
        </div>
      </form>
    </AppSheet>
  );
}
