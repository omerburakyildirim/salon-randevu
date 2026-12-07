"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Loader2, Phone, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useCalendar } from "@/components/app/calendar-provider";
import { useSalon } from "@/components/app/salon-provider";
import { AppointmentCard } from "@/components/appointments/appointment-card";
import { AppSheet } from "@/components/common/app-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Customer, DayAppointment, Staff } from "@/lib/database.types";
import { formatTr } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Müşteri ekle / düzenle + randevu geçmişi. Geçmişteki bir randevuya dokununca takvimde o gün açılır.
 */
export function CustomerSheet({
  open,
  onOpenChange,
  customer,
  today,
  onSaved,
  onDeleted,
  onNewAppointment,
  onShowDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: Customer | null;
  today: string | null;
  onSaved: (row: Customer) => void;
  onDeleted: (id: string) => void;
  onNewAppointment: (row: Customer) => void;
  onShowDate: (date: string) => void;
}) {
  const supabase = createClient();
  const { staff } = useSalon();
  const { showPast } = useCalendar();
  const isEdit = customer !== null;

  const [name, setName] = useState(customer?.full_name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [notes, setNotes] = useState(customer?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [history, setHistory] = useState<DayAppointment[] | null>(null);

  useEffect(() => {
    if (!customer) return;
    let cancelled = false;
    void supabase
      .from("appointments")
      .select("*")
      .eq("customer_id", customer.id)
      .order("appointment_date", { ascending: false })
      .order("start_time", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) toast.error("Geçmiş yüklenemedi", { description: error.message });
        const lite = { id: customer.id, full_name: customer.full_name, phone: customer.phone };
        setHistory((data ?? []).map((a) => ({ ...a, customer: lite })));
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, customer]);

  const staffById = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const upcoming = history && today ? history.filter((a) => a.appointment_date >= today).reverse() : [];
  const past = history && today ? history.filter((a) => a.appointment_date < today) : (history ?? []);
  const visits = past.filter((a) => a.status !== "cancelled").length;

  const dirty =
    !isEdit ||
    name.trim() !== customer.full_name ||
    (phone.trim() || null) !== (customer.phone ?? null) ||
    (notes.trim() || null) !== (customer.notes ?? null);

  async function save() {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Müşteri adını yazın");
      return;
    }
    setSaving(true);
    const payload = { full_name: trimmed, phone: phone.trim() || null, notes: notes.trim() || null };
    const result = isEdit
      ? await supabase.from("customers").update(payload).eq("id", customer.id).select().single()
      : await supabase.from("customers").insert(payload).select().single();
    setSaving(false);
    if (result.error) {
      toast.error("Kaydedilemedi", { description: result.error.message });
      return;
    }
    onSaved(result.data);
    toast.success(isEdit ? "Müşteri güncellendi" : `${trimmed} eklendi`);
    onOpenChange(false);
  }

  async function remove() {
    if (!isEdit) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    // RLS engellerse Supabase hata DÖNMEZ, 0 satır siler → silinen satırı geri isteyip doğrula
    const { data: deleted, error } = await supabase.from("customers").delete().eq("id", customer.id).select("id");
    setSaving(false);
    if (error || !deleted?.length) {
      toast.error("Silinemedi", { description: error?.message ?? "Bu işlem için yetkiniz yok." });
      return;
    }
    onDeleted(customer.id);
    toast.success("Müşteri silindi");
    onOpenChange(false);
  }

  const footer = (
    <div className="space-y-2">
      {confirmDelete && (
        <p className="text-center text-sm text-muted-foreground">
          Randevular silinmez; “İsimsiz müşteri” olarak kalır.
        </p>
      )}
      <div className="flex gap-3">
        {isEdit && (
          <Button
            type="button"
            variant="destructive"
            onClick={remove}
            disabled={saving}
            aria-label="Müşteriyi sil"
            className={cn("h-14 rounded-2xl text-base", confirmDelete ? "flex-1" : "w-14 px-0")}
          >
            <Trash2 className="size-5" />
            {confirmDelete && "Emin misiniz? Sil"}
          </Button>
        )}
        <Button
          type="button"
          disabled={saving || !dirty}
          onClick={save}
          className="h-14 flex-1 rounded-2xl bg-gradient-to-b from-[#E6C661] to-gold text-base font-semibold text-primary-foreground shadow-lg shadow-gold/20"
        >
          {saving ? <Loader2 className="size-5 animate-spin" /> : isEdit ? "Kaydet" : "Müşteriyi ekle"}
        </Button>
      </div>
    </div>
  );

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? customer.full_name : "Yeni müşteri"}
      footer={footer}
      className="data-[swipe-axis=y]:[--drawer-content-max-height:calc(100dvh-2.5rem)]"
    >
      <div className="space-y-6">
        {isEdit && (
          <div className="grid grid-cols-2 gap-2">
            <a
              href={customer.phone ? `tel:${customer.phone.replace(/[^\d+]/g, "")}` : undefined}
              aria-disabled={!customer.phone}
              className={cn(
                "flex h-14 items-center justify-center gap-2 rounded-2xl border border-border bg-surface-2 text-base font-medium active:bg-muted",
                customer.phone ? "text-gold" : "pointer-events-none text-muted-foreground opacity-60",
              )}
            >
              <Phone className="size-5" /> Ara
            </a>
            <button
              type="button"
              onClick={() => onNewAppointment(customer)}
              className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-gold-soft text-base font-semibold text-gold active:scale-[0.98]"
            >
              <CalendarPlus className="size-5" /> Randevu ver
            </button>
          </div>
        )}

        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-3"
        >
          <Input
            aria-label="Ad soyad"
            placeholder="Ad soyad"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="next"
            className="h-14 rounded-2xl bg-surface-2 px-4 text-base dark:bg-surface-2"
          />
          <Input
            aria-label="Telefon"
            placeholder="Telefon"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="off"
            enterKeyHint="done"
            className="h-14 rounded-2xl bg-surface-2 px-4 text-base dark:bg-surface-2"
          />
          <textarea
            aria-label="Not"
            placeholder="Not (ör. boya formülü, alerji)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className="w-full resize-none rounded-2xl border border-input bg-surface-2 px-4 py-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
        </form>

        {isEdit && (
          <section className="space-y-4">
            {history === null ? (
              <div className="space-y-2" aria-hidden>
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="h-16 animate-pulse rounded-2xl bg-surface" />
                ))}
              </div>
            ) : history.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                Henüz randevusu yok.
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  {visits} ziyaret
                  {past[0] && ` · son: ${formatTr(past[0].appointment_date, "d MMMM yyyy")}`}
                </p>
                {upcoming.length > 0 && (
                  <HistoryGroup
                    title="Yaklaşan"
                    items={upcoming}
                    staffById={staffById}
                    onShowDate={onShowDate}
                  />
                )}
                {past.length > 0 &&
                  (showPast ? (
                    <HistoryGroup title="Geçmiş" items={past} staffById={staffById} onShowDate={onShowDate} />
                  ) : (
                    // Arşiv: geçmiş randevular silinmez, yalnızca gizlenir (Yönetim → Geçmiş randevuları göster)
                    <p className="rounded-2xl border border-dashed border-border px-4 py-4 text-center text-sm text-muted-foreground">
                      {past.length} geçmiş randevu arşivde.
                    </p>
                  ))}
              </>
            )}
          </section>
        )}
      </div>
    </AppSheet>
  );
}

function HistoryGroup({
  title,
  items,
  staffById,
  onShowDate,
}: {
  title: string;
  items: DayAppointment[];
  staffById: Map<string, Staff>;
  onShowDate: (date: string) => void;
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold tracking-[0.12em] text-muted-foreground uppercase">
        {title} <span className="text-foreground/40">· {items.length}</span>
      </h3>
      {items.map((a) => (
        <div key={a.id} className="space-y-1">
          <p className="px-1 text-sm font-medium">{formatTr(a.appointment_date, "d MMMM yyyy, EEEE")}</p>
          <AppointmentCard
            appointment={a}
            staff={a.staff_id ? staffById.get(a.staff_id) : undefined}
            showCustomer={false}
            onEdit={() => onShowDate(a.appointment_date)}
          />
        </div>
      ))}
    </div>
  );
}
