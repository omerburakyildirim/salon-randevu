"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Pipette,
  Power,
  Trash2,
  UserRoundCheck,
} from "lucide-react";
import { toast } from "sonner";
import {
  createStaffAccount,
  getStaffAccount,
  setStaffActive,
  updateDisplayName,
  updateStaffPassword,
} from "@/app/(app)/yonetim/actions";
import { AppSheet } from "@/components/common/app-sheet";
import { useSalon } from "@/components/app/salon-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createClient } from "@/lib/supabase/client";
import { nextStaffColor, STAFF_COLORS, withAlpha } from "@/lib/colors";
import type { Staff } from "@/lib/database.types";
import { formatTr } from "@/lib/dates";
import { canManageRole, ROLE_LABEL } from "@/lib/roles";
import { cn } from "@/lib/utils";

const MIN_PASSWORD = 6;
const FIELD = "h-14 rounded-2xl bg-surface-2 px-4 text-base dark:bg-surface-2";

type Account = { email: string | null; lastSignInAt: string | null };

/**
 * Personel ekle / düzenle (yalnızca yönetici).
 * Yeni: Ad Soyad + Renk (+ isteğe bağlı giriş hesabı: E-posta + Şifre → anında aktif).
 * Düzenle: ad/renk, şifre değiştir, hesapsız personele hesap aç, Pasif / Aktif.
 */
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
  const {
    staff: allStaff,
    profile,
    memberRoles,
    setMemberRole,
    memberNames,
    setMemberName,
    upsertStaffLocal,
    removeStaffLocal,
  } = useSalon();
  const isEdit = staff !== null;
  const hasAccount = Boolean(staff?.profile_id);
  const isSelf = Boolean(staff?.profile_id && staff.profile_id === profile?.id);
  const targetRole = staff?.profile_id
    ? (memberRoles[staff.profile_id] ?? "staff")
    : null;
  // Hiyerarşi: admin → admin olmayan herkes; patron → yalnızca staff; kimse kendini / admin hesabını yönetemez
  const canManageAccount =
    hasAccount && !isSelf && canManageRole(profile?.role, targetRole);
  // Görünen ad (imza): kendisi veya yönetebildiği hesap
  const canEditDisplayName = hasAccount && (isSelf || canManageAccount);
  const initialDisplayName = staff?.profile_id ? (memberNames[staff.profile_id] ?? "") : "";

  const [name, setName] = useState(staff?.name ?? "");
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [color, setColor] = useState(
    staff?.color_hex ?? nextStaffColor(allStaff.map((s) => s.color_hex)),
  );
  const [withAccount, setWithAccount] = useState(!isEdit);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [account, setAccount] = useState<Account | null | undefined>(
    hasAccount ? undefined : null,
  );
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<"password" | "active" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isCustomColor = !STAFF_COLORS.some(
    (c) => c.toUpperCase() === color.toUpperCase(),
  );

  // Hesaplı personelin e-postası (yalnızca Auth'ta tutulur → sunucudan)
  useEffect(() => {
    if (!staff?.profile_id) return;
    let cancelled = false;
    void getStaffAccount(staff.id).then((res) => {
      if (cancelled) return;
      if (!res.ok)
        toast.error("Hesap bilgisi alınamadı", { description: res.error });
      setAccount(res.ok ? res.data : null);
    });
    return () => {
      cancelled = true;
    };
  }, [staff]);

  const accountFormValid =
    email.trim().length > 3 && password.length >= MIN_PASSWORD;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Ad soyad boş olamaz");
      return;
    }
    // Görünen ad düzenlenebiliyorsa boş / yalnızca boşluk kabul edilmez (sunucu ve DB de reddeder)
    const trimmedDisplay = displayName.trim().replace(/\s+/g, " ");
    if (staff?.profile_id && canEditDisplayName && !trimmedDisplay && displayName !== initialDisplayName) {
      toast.error("Görünen ad boş olamaz");
      return;
    }

    // Giriş hesabıyla birlikte (yeni personel veya hesapsız personele hesap açma)
    if (withAccount && !hasAccount) {
      if (!accountFormValid) {
        toast.error(`E-posta ve en az ${MIN_PASSWORD} karakterli şifre girin`);
        return;
      }
      setSaving(true);
      const res = await createStaffAccount({
        fullName: trimmed,
        email,
        password,
        color,
        existingStaffId: staff?.id ?? null,
      });
      setSaving(false);
      if (!res.ok) {
        toast.error("Hesap oluşturulamadı", { description: res.error });
        return;
      }
      if (res.data.profile_id) setMemberRole(res.data.profile_id, "staff");
      upsertStaffLocal(res.data);
      toast.success(`${trimmed} eklendi`, {
        description: `${email.trim().toLowerCase()} ile giriş yapabilir`,
      });
      onOpenChange(false);
      return;
    }

    setSaving(true);
    const result = isEdit
      ? await supabase
          .from("staff")
          .update({ name: trimmed, color_hex: color.toUpperCase() })
          .eq("id", staff.id)
          .select()
          .single()
      : await supabase
          .from("staff")
          .insert({
            name: trimmed,
            color_hex: color.toUpperCase(),
            sort_order:
              allStaff.reduce((m, s) => Math.max(m, s.sort_order), -1) + 1,
          })
          .select()
          .single();
    setSaving(false);
    if (result.error) {
      toast.error("Kaydedilemedi", { description: result.error.message });
      return;
    }
    // Görünen ad (imza) ayrı: profiles.display_name — sunucu eylemiyle
    if (
      staff?.profile_id &&
      canEditDisplayName &&
      trimmedDisplay !== initialDisplayName
    ) {
      const res = await updateDisplayName(staff.id, trimmedDisplay);
      if (!res.ok) {
        upsertStaffLocal(result.data);
        toast.error("Görünen ad güncellenemedi", { description: res.error });
        return;
      }
      setMemberName(staff.profile_id, res.data);
    }
    upsertStaffLocal(result.data);
    toast.success(isEdit ? "Personel güncellendi" : `${trimmed} eklendi`);
    onOpenChange(false);
  }

  async function changePassword() {
    if (!staff || password.length < MIN_PASSWORD) {
      toast.error(`Şifre en az ${MIN_PASSWORD} karakter olmalı`);
      return;
    }
    setBusy("password");
    const res = await updateStaffPassword(staff.id, password);
    setBusy(null);
    if (!res.ok) {
      toast.error("Şifre değiştirilemedi", { description: res.error });
      return;
    }
    setPassword("");
    toast.success("Şifre güncellendi", {
      description: `${staff.name} yeni şifreyle giriş yapabilir`,
    });
  }

  async function toggleActive() {
    if (!staff) return;
    setBusy("active");
    const res = await setStaffActive(staff.id, !staff.is_active);
    setBusy(null);
    if (!res.ok) {
      toast.error("Değiştirilemedi", { description: res.error });
      return;
    }
    upsertStaffLocal(res.data);
    toast.success(
      res.data.is_active
        ? `${staff.name} aktif`
        : `${staff.name} pasif yapıldı`,
    );
    onOpenChange(false);
  }

  async function onDelete() {
    if (!staff) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    // RLS engellerse Supabase hata DÖNMEZ, 0 satır siler → silinen satırı geri isteyip doğrula
    const { data: deleted, error } = await supabase.from("staff").delete().eq("id", staff.id).select("id");
    setSaving(false);
    if (error || !deleted?.length) {
      toast.error("Silinemedi", { description: error?.message ?? "Bu işlem için yetkiniz yok." });
      return;
    }
    removeStaffLocal(staff.id);
    toast.success(`${staff.name} silindi`);
    onOpenChange(false);
  }

  const passwordInput = (placeholder: string) => (
    <div className="relative">
      <KeyRound className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
      <Input
        type={showPassword ? "text" : "password"}
        aria-label="Şifre"
        placeholder={placeholder}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="new-password"
        className={cn(FIELD, "pr-14 pl-12")}
      />
      <button
        type="button"
        onClick={() => setShowPassword((v) => !v)}
        aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
        className="absolute top-1/2 right-1 grid size-12 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground active:bg-muted"
      >
        {showPassword ? (
          <EyeOff className="size-5" />
        ) : (
          <Eye className="size-5" />
        )}
      </button>
    </div>
  );

  return (
    <AppSheet
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? staff.name : "Yeni personel"}
      description={
        isEdit
          ? staff.is_active
            ? "Aktif"
            : "Pasif — giriş yapamaz"
          : "Takvimde bu renkle görünecek"
      }
      className="data-[swipe-axis=y]:[--drawer-content-max-height:calc(100dvh-2.5rem)]"
      footer={
        <div className="flex gap-3">
          {isEdit && !hasAccount && (
            <Button
              type="button"
              variant="destructive"
              onClick={onDelete}
              disabled={saving}
              className={cn(
                "h-14 rounded-2xl text-base",
                confirmDelete ? "flex-1" : "w-14 px-0",
              )}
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
            className="h-14 flex-1 rounded-2xl bg-gradient-to-b from-[#E6C661] to-gold text-base font-semibold text-primary-foreground shadow-lg shadow-gold/20"
          >
            {saving ? (
              <Loader2 className="size-5 animate-spin" />
            ) : withAccount && !hasAccount ? (
              isEdit ? (
                "Hesabı oluştur ve kaydet"
              ) : (
                "Personeli ve hesabı oluştur"
              )
            ) : (
              "Kaydet"
            )}
          </Button>
        </div>
      }
    >
      <form
        id="staff-form"
        noValidate
        onSubmit={onSubmit}
        className="space-y-6"
      >
        {/* Önizleme */}
        <div
          className="flex items-center gap-3 rounded-2xl border p-4 transition-colors"
          style={{
            borderColor: withAlpha(color, 0.5),
            backgroundColor: withAlpha(color, 0.1),
          }}
        >
          <span
            className="grid size-11 place-items-center rounded-full text-lg font-semibold text-[#0F0F11]"
            style={{ backgroundColor: color }}
          >
            {(name.trim()[0] ?? "?").toLocaleUpperCase("tr")}
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold">
              {name.trim() || "Ad Soyad"}
            </p>
            <p className="text-sm text-muted-foreground">Takvim önizlemesi</p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="staff-name" className="text-sm text-muted-foreground">
            {isEdit ? "Takvim adı (koltuk)" : "Ad Soyad"}
          </Label>
          <Input
            id="staff-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Örn. Erol Yılmaz"
            autoComplete="off"
            autoCapitalize="words"
            className={FIELD}
          />
        </div>

        <div className="space-y-3">
          <Label className="text-sm text-muted-foreground">Takvim rengi</Label>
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
                    selected &&
                      "ring-2 ring-foreground ring-offset-2 ring-offset-card",
                  )}
                  style={{ backgroundColor: c }}
                >
                  {selected && (
                    <Check className="size-5 text-[#0F0F11]" strokeWidth={3} />
                  )}
                </button>
              );
            })}
            <label
              className={cn(
                "relative grid aspect-square cursor-pointer place-items-center rounded-full border border-dashed border-muted-foreground/50",
                isCustomColor &&
                  "border-solid ring-2 ring-foreground ring-offset-2 ring-offset-card",
              )}
              style={isCustomColor ? { backgroundColor: color } : undefined}
              aria-label="Özel renk seç"
            >
              <Pipette
                className={cn(
                  "size-5",
                  isCustomColor ? "text-[#0F0F11]" : "text-muted-foreground",
                )}
              />
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value.toUpperCase())}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        {/* GİRİŞ HESABI */}
        <section className="space-y-3 rounded-3xl border border-border bg-surface-2/40 p-4">
          {hasAccount ? (
            <>
              <div className="flex items-center gap-3">
                <UserRoundCheck className="size-5 shrink-0 text-gold" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    Giriş hesabı{targetRole && ` · ${ROLE_LABEL[targetRole]}`}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">
                    {account === undefined
                      ? "Yükleniyor…"
                      : (account?.email ?? "E-posta alınamadı")}
                  </p>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="staff-display-name" className="text-sm text-muted-foreground">
                  Görünen ad (kullanıcı adı / imza)
                </Label>
                {canEditDisplayName ? (
                  <Input
                    id="staff-display-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Örn. Ahmet"
                    maxLength={60}
                    autoComplete="off"
                    autoCapitalize="words"
                    className={FIELD}
                  />
                ) : (
                  <p className="px-1 text-base">{initialDisplayName || "—"}</p>
                )}
                <p className="px-1 text-xs text-muted-foreground">
                  Randevulardaki “Kaydı oluşturan” imzası bu addır. Değiştirince giriş e-postası aynı kalır; eski
                  randevulardaki imzalar o günkü adla kalır.
                </p>
              </div>
              {account?.lastSignInAt && (
                <p className="text-xs text-muted-foreground">
                  Son giriş:{" "}
                  {formatTr(
                    new Date(account.lastSignInAt),
                    "d MMMM yyyy HH:mm",
                  )}
                </p>
              )}
              {canManageAccount && (
                <div className="space-y-2 pt-1">
                  {passwordInput("Yeni şifre")}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy !== null || password.length < MIN_PASSWORD}
                    onClick={changePassword}
                    className="h-12 w-full rounded-2xl text-base"
                  >
                    {busy === "password" ? (
                      <Loader2 className="size-5 animate-spin" />
                    ) : (
                      "Şifreyi güncelle"
                    )}
                  </Button>
                </div>
              )}
            </>
          ) : (
            <>
              <label className="flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium">
                    {isEdit ? "Giriş hesabı aç" : "Giriş hesabı oluştur"}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Kendi telefonundan giriş yapıp ortak takvimi kullanır
                  </p>
                </div>
                <Switch
                  checked={withAccount}
                  onCheckedChange={setWithAccount}
                />
              </label>
              {withAccount && (
                <div className="space-y-2">
                  <div className="relative">
                    <Mail className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="email"
                      inputMode="email"
                      aria-label="E-posta"
                      placeholder="E-posta"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className={cn(FIELD, "pl-12")}
                    />
                  </div>
                  {passwordInput(`Şifre (en az ${MIN_PASSWORD} karakter)`)}
                  <p className="px-1 text-xs text-muted-foreground">
                    E-posta onayı gerekmez; hesap hemen aktif olur. Şifreyi
                    elemana kendiniz iletin.
                  </p>
                </div>
              )}
            </>
          )}
        </section>

        {/* PASİF / AKTİF */}
        {isEdit && (hasAccount ? canManageAccount : true) && (
          <section className="space-y-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              onClick={toggleActive}
              className={cn(
                "h-14 w-full rounded-2xl text-base font-semibold",
                staff.is_active
                  ? "border-destructive/50 text-destructive"
                  : "border-emerald-500/50 text-emerald-400",
              )}
            >
              {busy === "active" ? (
                <Loader2 className="size-5 animate-spin" />
              ) : (
                <>
                  <Power className="size-5" />{" "}
                  {staff.is_active ? "Pasif yap" : "Aktif yap"}
                </>
              )}
            </Button>
            <p className="px-1 text-xs text-muted-foreground">
              {staff.is_active
                ? hasAccount
                  ? "Pasif eleman giriş yapamaz ve yeni randevularda seçilemez. Geçmiş randevuları silinmez."
                  : "Pasif personel yeni randevularda seçilemez. Geçmiş randevuları silinmez."
                : "Aktif yapınca tekrar giriş yapabilir ve randevularda seçilebilir."}
            </p>
          </section>
        )}
      </form>
    </AppSheet>
  );
}
