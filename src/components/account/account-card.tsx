"use client";

import { useState, type FormEvent } from "react";
import { Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useSalon } from "@/components/app/salon-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import { ROLE_LABEL } from "@/lib/roles";

/** Oturumdaki hesabın kartı: görünen ad, e-posta, rol. */
export function AccountCard() {
  const { profile, memberNames, userEmail } = useSalon();
  const displayName =
    (profile && memberNames[profile.id]) ||
    profile?.display_name ||
    profile?.full_name ||
    userEmail ||
    "Kullanıcı";

  return (
    <section className="flex items-center gap-4 rounded-3xl border border-border bg-card p-4">
      <div className="grid size-12 shrink-0 place-items-center rounded-full bg-gold-soft font-display text-xl font-semibold text-gold">
        {displayName[0]?.toLocaleUpperCase("tr")}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{displayName}</p>
        <p className="truncate text-sm text-muted-foreground">{userEmail}</p>
      </div>
      {profile && (
        <span className="shrink-0 rounded-full border border-gold/40 px-3 py-1 text-xs font-medium text-gold">
          {ROLE_LABEL[profile.role]}
        </span>
      )}
    </section>
  );
}

const MAX_DISPLAY_NAME = 60;

/**
 * Oturumdaki kullanıcının KENDİ görünen adı (randevu imzası). Yalnızca display_name yazılır;
 * RLS `profiles_update_self` + kolon yetkisi + tetikleyici rol/salon/e-posta değişikliğini engeller.
 * Yeni randevuların imzası yeni adı alır; eski randevulardaki imzalar o günkü adla kalır.
 */
export function DisplayNameForm() {
  const supabase = createClient();
  const { profile, memberNames, setMemberName } = useSalon();
  const current = (profile && memberNames[profile.id]) || profile?.display_name || profile?.full_name || "";
  const [value, setValue] = useState(current);
  const [saving, setSaving] = useState(false);

  const trimmed = value.trim().replace(/\s+/g, " ");
  const dirty = trimmed !== current;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!profile || !dirty) return;
    if (!trimmed) {
      toast.error("Görünen ad boş olamaz");
      return;
    }
    setSaving(true);
    // RLS engellerse hata dönmeyebilir → güncellenen satırı geri isteyip doğrula
    const { data, error } = await supabase
      .from("profiles")
      .update({ display_name: trimmed })
      .eq("id", profile.id)
      .select("display_name")
      .maybeSingle();
    setSaving(false);
    if (error || !data?.display_name) {
      toast.error("Kaydedilemedi", { description: error?.message ?? "Bu işlem için yetkiniz yok." });
      return;
    }
    setMemberName(profile.id, data.display_name);
    setValue(data.display_name);
    (document.activeElement as HTMLElement | null)?.blur();
    toast.success("Görünen adınız güncellendi", {
      description: "Yeni randevularınızda bu ad görünecek; eski kayıtlar değişmez.",
    });
  }

  return (
    <form noValidate onSubmit={save} className="space-y-2 rounded-3xl border border-border bg-card p-4">
      <Label htmlFor="own-display-name" className="text-sm text-muted-foreground">
        Görünen adınız
      </Label>
      <div className="flex gap-2">
        <Input
          id="own-display-name"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Örn. Zeynep"
          maxLength={MAX_DISPLAY_NAME}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="done"
          className="h-12 flex-1 rounded-2xl bg-surface-2 px-4 text-base dark:bg-surface-2"
        />
        <Button
          type="submit"
          disabled={saving || !dirty || !trimmed}
          className="h-12 shrink-0 rounded-2xl px-5 text-base font-semibold"
        >
          {saving ? <Loader2 className="size-5 animate-spin" /> : "Kaydet"}
        </Button>
      </div>
      <p className="px-1 text-xs text-muted-foreground">
        Randevulardaki “Kaydı oluşturan” imzası bu addır. E-posta ve rolünüz buradan değiştirilemez.
      </p>
    </form>
  );
}

export function SignOutButton() {
  const { signOut } = useSalon();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={signingOut}
      onClick={async () => {
        setSigningOut(true);
        await signOut();
      }}
      className="h-12 w-full rounded-2xl text-base text-destructive"
    >
      <LogOut className="size-5" /> Çıkış yap
    </Button>
  );
}
