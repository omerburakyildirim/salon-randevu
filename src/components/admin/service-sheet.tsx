"use client";

import { useState, type FormEvent } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppSheet } from "@/components/common/app-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSalon } from "@/components/app/salon-provider";
import { deleteService, saveService } from "@/lib/local/mutations";
import type { Service } from "@/lib/database.types";
import { formatDuration, parseMoney } from "@/lib/format";
import { isServiceActive, serviceKey } from "@/lib/services";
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
  const isEdit = service !== null;
  const { services } = useSalon();

  const [name, setName] = useState(service?.name ?? "");
  const [duration, setDuration] = useState(String(service?.default_duration_min ?? 30));
  const [price, setPrice] = useState(
    service ? String(service.default_price).replace(".", ",") : "",
  );
  const [active, setActive] = useState(service ? isServiceActive(service) : true);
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
    // Randevuda birden fazla işlem " + " ile birleştirilerek saklanır
    if (trimmed.includes("+")) return toast.error("İşlem adında \"+\" kullanılamaz", { description: "Örn. \"Kesim ve Fön\" yazın." });
    if (services.some((x) => x.id !== service?.id && serviceKey(x.name) === serviceKey(trimmed))) {
      return toast.error("Bu adla bir işlem zaten var");
    }
    if (!durationValid) return toast.error("Süre 0'dan büyük bir dakika değeri olmalı");
    if (priceNum === null) return toast.error("Fiyat geçersiz");

    setSaving(true);
    // Yeni işlem listenin sonuna eklenir
    const nextOrder = services.reduce((max, x) => Math.max(max, x.sort_order ?? 0), 0) + 10;
    const payload = {
      name: trimmed,
      default_duration_min: durationNum,
      default_price: priceNum,
      is_active: active,
      ...(isEdit ? {} : { sort_order: nextOrder }),
    };
    try {
      await saveService(isEdit ? service.id : null, payload);
    } catch (err) {
      toast.error("Kaydedilemedi", { description: err instanceof Error ? err.message : String(err) });
      return;
    } finally {
      setSaving(false);
    }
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
    try {
      await deleteService(service.id);
    } catch (err) {
      toast.error("Silinemedi", { description: err instanceof Error ? err.message : String(err) });
      return;
    } finally {
      setSaving(false);
    }
    toast.success(`${service.name} silindi`);
    onOpenChange(false);
  }

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? "İşlemi düzenle" : "Yeni işlem"}
      description="Randevu formunda hazır işlem butonu olarak görünür; süre otomatik dolar"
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
            placeholder="Örn. Gelin başı"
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

        <label className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-surface-2 px-4 py-3">
          <span className="min-w-0">
            <span className="block text-base font-medium">Randevu formunda göster</span>
            <span className="block text-sm text-muted-foreground">
              Kapalıysa yeni randevuda seçilemez; eski kayıtlar etkilenmez.
            </span>
          </span>
          <Switch checked={active} onCheckedChange={setActive} aria-label="Aktif" />
        </label>
      </form>
    </AppSheet>
  );
}
