"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, CalendarDays, ChevronDown, Loader2, PenLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppSheet } from "@/components/common/app-sheet";
import { useSalon } from "@/components/app/salon-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import type {
  Appointment,
  AppointmentStatus,
  CustomerLite,
  DayAppointment,
} from "@/lib/database.types";
import { formatTr } from "@/lib/dates";
import { formatDuration, parseMoney } from "@/lib/format";
import { minToDbTime, minToHHMM, timeToMin } from "@/lib/time";
import { withAlpha } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { CustomerFields } from "./customer-fields";
import { TimePicker } from "./time-picker";

const DEFAULT_DURATION = 30;

const STATUS_OPTIONS: { value: AppointmentStatus; label: string }[] = [
  { value: "scheduled", label: "Planlandı" },
  { value: "completed", label: "Geldi" },
  { value: "cancelled", label: "İptal" },
];

type Conflict = Appointment & { customerName: string | null };

/**
 * Hızlı randevu ekle/düzenle. Odak: NE ZAMAN → KİM (ad + telefon) → HANGİ İŞLEM.
 * Zorunlu: tarih, başlangıç saati, müşteri adı. Personel isteğe bağlı.
 * Personel seçiliyse çakışma kontrolü yapılır; "Yine de kaydet" ile geçilebilir.
 */
export function AppointmentSheet({
  open,
  onOpenChange,
  appointment,
  defaultDate,
  presetStartMin,
  defaultStaffId,
  presetCustomer,
  onSaved,
  onDeleted,
  onShowDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Düzenlenecek randevu; null ise yeni kayıt */
  appointment: DayAppointment | null;
  defaultDate: string;
  presetStartMin: number | null;
  defaultStaffId: string | null;
  /** Yeni randevuda önceden seçili müşteri (Müşteriler ekranından) */
  presetCustomer?: CustomerLite | null;
  onSaved: (row: Appointment, customer: CustomerLite | null) => void;
  onDeleted: (id: string) => void;
  onShowDate: (date: string) => void;
}) {
  const supabase = createClient();
  const { staff, activeStaff, services } = useSalon();
  const isEdit = appointment !== null;

  const [date, setDate] = useState(appointment?.appointment_date ?? defaultDate);
  const [startMin, setStartMin] = useState<number | null>(
    appointment ? timeToMin(appointment.start_time) : presetStartMin,
  );
  const [durationMin, setDurationMin] = useState(
    appointment
      ? timeToMin(appointment.end_time) - timeToMin(appointment.start_time)
      : DEFAULT_DURATION,
  );
  const initialCustomer = appointment ? appointment.customer : (presetCustomer ?? null);
  const [customer, setCustomer] = useState<CustomerLite | null>(initialCustomer);
  const [name, setName] = useState(initialCustomer?.full_name ?? "");
  const [phone, setPhone] = useState(initialCustomer?.phone ?? "");
  const [serviceName, setServiceName] = useState(appointment?.service_name ?? "");
  const [staffId, setStaffId] = useState<string | null>(
    appointment ? appointment.staff_id : defaultStaffId,
  );
  const [status, setStatus] = useState<AppointmentStatus>(appointment?.status ?? "scheduled");
  const [deposit, setDeposit] = useState(
    appointment?.deposit_amount ? String(appointment.deposit_amount).replace(".", ",") : "",
  );
  const [notes, setNotes] = useState(appointment?.notes ?? "");
  const [extrasOpen, setExtrasOpen] = useState(
    Boolean(appointment?.notes || appointment?.deposit_amount),
  );
  const [saving, setSaving] = useState(false);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Seçilebilir personel: aktifler + (düzenlemede) randevunun mevcut personeli pasif olsa bile
  const staffOptions = staff.filter((s) => s.is_active || s.id === appointment?.staff_id);
  const matchedService = services.find((s) => s.name === serviceName);
  const customService = serviceName !== "" && !matchedService;
  const [otherOpen, setOtherOpen] = useState(customService);

  function pickService(id: string) {
    const s = services.find((x) => x.id === id);
    if (!s) return;
    if (matchedService?.id === s.id) {
      setServiceName("");
      return;
    }
    setServiceName(s.name);
    setDurationMin(s.default_duration_min);
    setOtherOpen(false);
  }

  // Formdaki bir değer değişince bekleyen çakışma uyarısını kapat
  const touch = <T,>(setter: (v: T) => void) => (v: T) => {
    setConflicts(null);
    setter(v);
  };

  async function save(force: boolean) {
    const trimmedName = name.trim();
    if (startMin === null) {
      toast.error("Saat seçin");
      return;
    }
    if (!trimmedName) {
      toast.error("Müşteri adını yazın");
      return;
    }
    const endMin = startMin + durationMin;
    if (endMin > 24 * 60) {
      toast.error("Randevu gece yarısını geçemez");
      return;
    }
    const depositNum = parseMoney(deposit);
    if (depositNum === null) {
      toast.error("Kapora tutarı geçersiz");
      return;
    }

    setSaving(true);
    try {
      const start = minToDbTime(startMin);
      const end = endMin === 24 * 60 ? "24:00:00" : minToDbTime(endMin);

      // 1) Çakışma (yalnızca personel seçiliyse ve iptal değilse)
      if (!force && staffId && status !== "cancelled") {
        const { data: found, error } = await supabase.rpc("find_appointment_conflicts", {
          p_staff_id: staffId,
          p_date: date,
          p_start: start,
          p_end: end,
          p_exclude_id: appointment?.id ?? null,
        });
        if (error) throw error;
        if (found && found.length > 0) {
          const ids = found.map((a) => a.customer_id).filter((x): x is string => !!x);
          const { data: names } = ids.length
            ? await supabase.from("customers").select("id, full_name").in("id", ids)
            : { data: [] as { id: string; full_name: string }[] };
          const nameById = new Map((names ?? []).map((c) => [c.id, c.full_name]));
          setConflicts(
            found.map((a) => ({ ...a, customerName: a.customer_id ? (nameById.get(a.customer_id) ?? null) : null })),
          );
          return;
        }
      }

      // 2) Müşteri: seçili kayıt → gerekirse telefonu güncelle; yoksa telefonla eşleştir ya da yeni oluştur
      const trimmedPhone = phone.trim() || null;
      let cust: CustomerLite | null = customer;
      if (cust) {
        if ((cust.phone ?? null) !== trimmedPhone) {
          const { data: upd, error } = await supabase
            .from("customers")
            .update({ phone: trimmedPhone })
            .eq("id", cust.id)
            .select("id, full_name, phone")
            .single();
          if (error) throw error;
          cust = upd;
        }
      } else {
        if (trimmedPhone) {
          const { data: byPhone } = await supabase
            .from("customers")
            .select("id, full_name, phone")
            .eq("phone", trimmedPhone)
            .limit(1)
            .maybeSingle();
          // Aynı telefon + aynı isim → mevcut müşteri (aynı telefonu paylaşan farklı kişiler ayrı kalır)
          if (byPhone && byPhone.full_name.toLocaleLowerCase("tr") === trimmedName.toLocaleLowerCase("tr")) {
            cust = byPhone;
          }
        }
        if (!cust) {
          const { data: created, error } = await supabase
            .from("customers")
            .insert({ full_name: trimmedName, phone: trimmedPhone })
            .select("id, full_name, phone")
            .single();
          if (error) throw error;
          cust = created;
        }
      }

      // 3) Randevu
      const payload = {
        customer_id: cust.id,
        staff_id: staffId,
        service_name: serviceName.trim() || null,
        appointment_date: date,
        start_time: start,
        end_time: end,
        deposit_amount: depositNum,
        notes: notes.trim() || null,
        status,
      };
      const result = isEdit
        ? await supabase.from("appointments").update(payload).eq("id", appointment.id).select().single()
        : await supabase.from("appointments").insert(payload).select().single();
      if (result.error) throw result.error;

      onSaved(result.data, cust);
      const when = `${formatTr(date, "d MMMM")} ${minToHHMM(startMin)}`;
      if (date !== defaultDate) {
        toast.success(`${cust.full_name} · ${when}`, {
          description: "Başka bir güne kaydedildi",
          action: { label: "Göster", onClick: () => onShowDate(date) },
        });
      } else {
        toast.success(isEdit ? "Randevu güncellendi" : `${cust.full_name} · ${when}`);
      }
      onOpenChange(false);
    } catch (err) {
      toast.error("Kaydedilemedi", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!isEdit) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    // RLS engellerse Supabase hata DÖNMEZ, 0 satır siler → silinen satırı geri isteyip doğrula
    const { data: deleted, error } = await supabase.from("appointments").delete().eq("id", appointment.id).select("id");
    setSaving(false);
    if (error || !deleted?.length) {
      toast.error("Silinemedi", { description: error?.message ?? "Bu işlem için yetkiniz yok." });
      return;
    }
    onDeleted(appointment.id);
    toast.success("Randevu silindi");
    onOpenChange(false);
  }

  const conflictStaff = staff.find((s) => s.id === staffId);

  const footer = conflicts ? (
    <div className="space-y-3">
      <div className="flex gap-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3 text-sm">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-400" />
        <div className="min-w-0">
          <p className="font-semibold text-amber-200">
            {conflictStaff?.name ?? "Personel"} bu saatte dolu
          </p>
          <ul className="mt-1 space-y-0.5 text-amber-100/80">
            {conflicts.map((c) => (
              <li key={c.id} className="truncate tabular-nums">
                {minToHHMM(timeToMin(c.start_time))}–{minToHHMM(timeToMin(c.end_time))} ·{" "}
                {c.customerName ?? "Randevu"}
                {c.service_name ? ` (${c.service_name})` : ""}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="flex gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => setConflicts(null)}
          className="h-12 flex-1 rounded-2xl text-base"
        >
          Düzenle
        </Button>
        <Button
          type="button"
          disabled={saving}
          onClick={() => save(true)}
          className="h-12 flex-1 rounded-2xl bg-amber-400 text-base font-semibold text-[#0F0F11] hover:bg-amber-400/90"
        >
          {saving ? <Loader2 className="size-5 animate-spin" /> : "Yine de kaydet"}
        </Button>
      </div>
    </div>
  ) : (
    <div className="flex gap-3">
      {isEdit && (
        <Button
          type="button"
          variant="destructive"
          onClick={remove}
          disabled={saving}
          aria-label="Randevuyu sil"
          className={cn("h-14 rounded-2xl text-base", confirmDelete ? "flex-1" : "w-14 px-0")}
        >
          <Trash2 className="size-5" />
          {confirmDelete && "Emin misiniz? Sil"}
        </Button>
      )}
      <Button
        type="button"
        disabled={saving}
        onClick={() => save(false)}
        className="h-14 flex-1 rounded-2xl bg-gradient-to-b from-[#E6C661] to-gold text-base font-semibold text-primary-foreground shadow-lg shadow-gold/20"
      >
        {saving ? (
          <Loader2 className="size-5 animate-spin" />
        ) : startMin !== null ? (
          `Kaydet · ${minToHHMM(startMin)}`
        ) : (
          "Kaydet"
        )}
      </Button>
    </div>
  );

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? "Randevuyu düzenle" : "Yeni randevu"}
      footer={footer}
      className="data-[swipe-axis=y]:[--drawer-content-max-height:calc(100dvh-2.5rem)]"
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
        className="space-y-6"
      >
        {/* NE ZAMAN */}
        <section className="space-y-3">
          <SectionTitle>Ne zaman?</SectionTitle>
          <label className="relative flex h-12 items-center gap-3 rounded-2xl bg-surface-2 px-4">
            <CalendarDays className="size-5 text-gold" />
            <span className="flex-1 text-base font-medium">{formatTr(date, "d MMMM yyyy, EEEE")}</span>
            <span className="text-sm text-muted-foreground">Değiştir</span>
            {/* Yerel tarih seçici (iOS/Android çarkı) — görünmez ama tüm satırı kaplar */}
            <input
              type="date"
              aria-label="Tarih"
              value={date}
              onChange={(e) => e.target.value && touch(setDate)(e.target.value)}
              onClick={(e) => {
                // Masaüstü Chrome görünmez alana tıklanınca takvimi kendiliğinden açmaz
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  /* bazı tarayıcılar izin vermez; yerel davranış devam eder */
                }
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
          <TimePicker
            startMin={startMin}
            onStartChange={touch(setStartMin)}
            durationMin={durationMin}
            onDurationChange={touch(setDurationMin)}
          />
        </section>

        {/* KİM */}
        <section className="space-y-3">
          <SectionTitle>Kim geliyor?</SectionTitle>
          <CustomerFields
            name={name}
            phone={phone}
            selected={customer}
            onNameChange={setName}
            onPhoneChange={setPhone}
            onSelect={setCustomer}
          />
        </section>

        {/* HANGİ İŞLEM */}
        <section className="space-y-3">
          <SectionTitle>Hangi işlem?</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            {services.map((s) => {
              const active = matchedService?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pickService(s.id)}
                  className={cn(
                    "min-h-14 rounded-2xl border px-3 py-2 text-left transition-colors",
                    active ? "border-gold bg-gold-soft" : "border-transparent bg-surface-2 active:bg-muted",
                  )}
                >
                  <span className={cn("block truncate text-base font-medium", active && "text-gold")}>{s.name}</span>
                  <span className="block text-xs text-muted-foreground">{formatDuration(s.default_duration_min)}</span>
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={otherOpen}
              onClick={() => {
                setOtherOpen((v) => !v);
                if (matchedService) setServiceName("");
              }}
              className={cn(
                "min-h-14 rounded-2xl border border-dashed px-3 py-2 text-left text-base transition-colors",
                otherOpen ? "border-gold text-gold" : "border-border text-muted-foreground active:bg-muted",
              )}
            >
              {services.length ? "Diğer…" : "İşlem yaz…"}
            </button>
          </div>
          {otherOpen && (
            <Input
              aria-label="İşlem adı"
              placeholder="Örn. Gelin başı"
              value={matchedService ? "" : serviceName}
              onChange={(e) => setServiceName(e.target.value)}
              autoComplete="off"
              enterKeyHint="done"
              className="h-14 rounded-2xl bg-surface-2 px-4 text-base dark:bg-surface-2"
            />
          )}
        </section>

        {/* PERSONEL (isteğe bağlı) */}
        <section className="space-y-3">
          <SectionTitle hint="İsteğe bağlı">Personel</SectionTitle>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={staffId === null}
              onClick={() => touch(setStaffId)(null)}
              className={cn(
                "h-11 rounded-full border px-4 text-sm font-medium transition-colors",
                staffId === null
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-surface-2 text-muted-foreground",
              )}
            >
              Atanmamış
            </button>
            {staffOptions.map((s) => {
              const active = staffId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => touch(setStaffId)(active ? null : s.id)}
                  className={cn(
                    "flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors",
                    active ? "text-foreground" : "border-border bg-surface-2 text-muted-foreground",
                  )}
                  style={
                    active
                      ? { backgroundColor: withAlpha(s.color_hex, 0.18), borderColor: withAlpha(s.color_hex, 0.75) }
                      : undefined
                  }
                >
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: s.color_hex }} />
                  {s.name}
                </button>
              );
            })}
          </div>
          {activeStaff.length === 0 && (
            <p className="text-sm text-muted-foreground">Personel eklemeden de randevu kaydedebilirsiniz.</p>
          )}
        </section>

        {/* DURUM (düzenlemede) */}
        {isEdit && (
          <section className="space-y-3">
            <SectionTitle>Durum</SectionTitle>
            <div className="grid grid-cols-3 gap-2 rounded-2xl bg-surface-2 p-1">
              {STATUS_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={status === o.value}
                  onClick={() => touch(setStatus)(o.value)}
                  className={cn(
                    "h-11 rounded-xl text-sm font-medium transition-colors",
                    status === o.value
                      ? o.value === "cancelled"
                        ? "bg-destructive/20 text-destructive"
                        : "bg-card text-foreground shadow"
                      : "text-muted-foreground",
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* EK BİLGİLER (kapalı başlar — hızlı kayıt yorulmasın) */}
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setExtrasOpen((v) => !v)}
            aria-expanded={extrasOpen}
            className="flex h-11 w-full items-center justify-between rounded-xl text-sm font-semibold tracking-[0.12em] text-muted-foreground uppercase"
          >
            Kapora ve not
            <ChevronDown className={cn("size-5 transition-transform", extrasOpen && "rotate-180")} />
          </button>
          {extrasOpen && (
            <div className="space-y-3">
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted-foreground">
                  ₺
                </span>
                <Input
                  aria-label="Kapora"
                  placeholder="Kapora (0)"
                  inputMode="decimal"
                  value={deposit}
                  onChange={(e) => setDeposit(e.target.value)}
                  className="h-14 rounded-2xl bg-surface-2 pl-9 text-base dark:bg-surface-2"
                />
              </div>
              <textarea
                aria-label="Not"
                placeholder="Not (ör. boya formülü, özel istek)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                className="w-full resize-none rounded-2xl border border-input bg-surface-2 px-4 py-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
          )}
        </section>

        {/* İMZA: kaydı sisteme giren hesap (işlemi yapacak personel değil) — yalnızca detayda, sade */}
        {isEdit && (
          <p className="flex items-center gap-2 border-t border-border/60 pt-4 text-sm text-muted-foreground">
            <PenLine className="size-4 shrink-0" />
            <span className="min-w-0 truncate">
              Kaydı oluşturan:{" "}
              <span className="text-foreground">{appointment.created_by_name ?? "Bilinmiyor"}</span>
              <span aria-hidden> · </span>
              {formatTr(new Date(appointment.created_at), "d MMM yyyy HH:mm")}
            </span>
          </p>
        )}
      </form>
    </AppSheet>
  );
}

function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <h3 className="flex items-baseline gap-2 text-sm font-semibold tracking-[0.12em] text-muted-foreground uppercase">
      {children}
      {hint && <span className="text-xs font-normal tracking-normal normal-case opacity-70">{hint}</span>}
    </h3>
  );
}
