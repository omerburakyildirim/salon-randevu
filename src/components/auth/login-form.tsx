"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Eye, EyeOff, FileDown, Loader2, Lock, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { clearSession, readSession, type SessionSnapshot } from "@/lib/local/session";
import { deleteLocalDatabase, localQueueStats } from "@/lib/local/db";
import { exportLocalBackup } from "@/lib/local/backup";
import { downloadFile } from "@/lib/csv";

/** Aynı cihazda başka hesaba geçerken önceki hesabın gönderilmemiş işleri */
type SwitchGuard = { previous: SessionSnapshot; pending: number; conflicts: number };

function translateAuthError(message: string) {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "E-posta veya şifre hatalı.";
  if (m.includes("email not confirmed")) return "E-posta adresi henüz doğrulanmamış.";
  if (m.includes("banned")) return "Hesabınız pasif durumda. Salon yöneticinizle görüşün.";
  if (m.includes("too many requests") || m.includes("rate limit")) {
    return "Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar deneyin.";
  }
  if (m.includes("failed to fetch") || m.includes("network")) {
    return `Sunucuya ulaşılamadı (${message}). İnternet bağlantınızı kontrol edin.`;
  }
  return "Giriş yapılamadı. Lütfen tekrar deneyin.";
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guard, setGuard] = useState<SwitchGuard | null>(null);
  const [discardAck, setDiscardAck] = useState(false);
  const [exporting, setExporting] = useState(false);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    void signIn();
  }

  async function signIn() {
    setError(null);

    if (!isSupabaseConfigured) {
      setError("Supabase bağlantısı yapılandırılmamış (.env.local).");
      return;
    }

    setLoading(true);
    const supabase = createClient();
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (signInError) {
      setError(translateAuthError(signInError.message));
      setLoading(false);
      return;
    }

    // Oturum yenileme (aynı kullanıcı): yerel veri ve bekleyen işlemler korunur.
    // Farklı hesap: önceki hesabın gönderilmemiş işlemleri / uyarıları varsa bunlar YENİ hesabın imzasıyla
    // gitmesin → yeni oturum hemen kapatılır, kullanıcı açıkça seçer (önceki hesapla eşitle / yedekle / sil).
    const previous = readSession();
    if (previous && previous.user_id !== data.user?.id) {
      const stats = await localQueueStats();
      if (stats.pending + stats.conflicts > 0) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => {});
        setGuard({ previous, ...stats });
        setDiscardAck(false);
        setLoading(false);
        return;
      }
      clearSession();
    }

    toast.success("Hoş geldiniz");
    router.replace("/");
    
  }

  async function exportPrevious() {
    setExporting(true);
    try {
      const backup = await exportLocalBackup();
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
      if (await downloadFile(`yerel-yedek-${stamp}.json`, JSON.stringify(backup), "application/json")) {
        toast.success("Yedek indirildi");
      }
    } catch (err) {
      toast.error("Yedek alınamadı", { description: err instanceof Error ? err.message : String(err) });
    } finally {
      setExporting(false);
    }
  }

  /** Açık onay: önceki hesabın yerel verisi + kuyruğu silinir, sonra yeni hesapla giriş yapılır */
  async function discardAndContinue() {
    setLoading(true);
    await deleteLocalDatabase();
    clearSession();
    setGuard(null);
    // Aynı bilgilerle tekrar giriş (artık önceki oturum ve kuyruk yok)
    await signIn();
  }

  if (guard) {
    const who = guard.previous.display_name || guard.previous.full_name || guard.previous.email || "Önceki hesap";
    const parts = [
      guard.pending ? `${guard.pending} gönderilmemiş işlem` : null,
      guard.conflicts ? `${guard.conflicts} çözülmemiş uyarı` : null,
    ].filter(Boolean);
    return (
      <div className="space-y-4 rounded-3xl border border-amber-400/40 bg-card/90 p-5 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="flex gap-3">
          <AlertTriangle className="mt-0.5 size-6 shrink-0 text-amber-400" />
          <div className="space-y-1">
            <p className="text-base font-semibold text-amber-200">Bu cihazda başka hesabın bekleyen kayıtları var</p>
            <p className="text-sm text-muted-foreground">
              <span className="text-foreground">{who}</span> hesabının {parts.join(" ve ")} henüz sunucuya gitmedi.
              Başka hesapla devam ederseniz bu kayıtlar o hesabın imzasıyla karışmasın diye silinir.
            </p>
          </div>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEmail(guard.previous.email ?? "");
            setPassword("");
            setGuard(null);
          }}
          className="h-14 w-full rounded-2xl bg-gradient-to-b from-[#E6C661] to-gold text-base font-semibold text-primary-foreground"
        >
          Önce {guard.previous.email ? guard.previous.email : "önceki hesapla"} giriş yapıp eşitle
        </Button>

        <Button
          type="button"
          variant="outline"
          disabled={exporting}
          onClick={exportPrevious}
          className="h-12 w-full rounded-2xl text-base"
        >
          {exporting ? <Loader2 className="size-5 animate-spin" /> : <FileDown className="size-5" />}
          Yerel yedeği indir (JSON)
        </Button>

        <div className="space-y-3 rounded-2xl border border-destructive/30 p-3">
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={discardAck}
              onChange={(e) => setDiscardAck(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-[#D4AF37]"
            />
            <span>Bekleyen kayıtların bu cihazdan kalıcı olarak silineceğini anlıyorum.</span>
          </label>
          <Button
            type="button"
            variant="destructive"
            disabled={!discardAck || loading}
            onClick={discardAndContinue}
            className="h-12 w-full rounded-2xl text-base"
          >
            {loading ? <Loader2 className="size-5 animate-spin" /> : `Sil ve ${email.trim() || "yeni hesap"} ile devam et`}
          </Button>
        </div>

        <button
          type="button"
          onClick={() => setGuard(null)}
          className="h-11 w-full rounded-xl text-sm text-muted-foreground active:bg-muted"
        >
          Vazgeç
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="space-y-4 rounded-3xl border border-border bg-card/80 p-5 shadow-2xl shadow-black/40 backdrop-blur-xl"
    >
      <div className="space-y-2">
        <Label htmlFor="email" className="text-sm text-muted-foreground">
          E-posta
        </Label>
        <div className="relative">
          <Mail className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            placeholder="ornek@salon.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-14 rounded-2xl bg-surface-2 pl-12 text-base dark:bg-surface-2"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="password" className="text-sm text-muted-foreground">
          Şifre
        </Label>
        <div className="relative">
          <Lock className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-14 rounded-2xl bg-surface-2 pr-14 pl-12 text-base dark:bg-surface-2"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
            className="absolute top-1/2 right-2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground transition-colors active:bg-muted"
          >
            {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive animate-in fade-in"
        >
          {error}
        </p>
      )}

      <Button
        type="submit"
        disabled={loading || !email || !password}
        className="h-14 w-full rounded-2xl bg-gradient-to-b from-[#E6C661] to-gold text-base font-semibold text-primary-foreground shadow-lg shadow-gold/20 hover:opacity-95"
      >
        {loading ? <Loader2 className="size-5 animate-spin" /> : "Giriş Yap"}
      </Button>
    </form>
  );
}
