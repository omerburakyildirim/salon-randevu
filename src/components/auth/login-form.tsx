"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { clearSession, readSession } from "@/lib/local/session";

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

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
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
    // Farklı hesap: yerel oturum görüntüsü yeniden kurulur (başka salonun verisi açılışta temizlenir).
    const previous = readSession();
    if (previous && previous.user_id !== data.user?.id) clearSession();

    toast.success("Hoş geldiniz");
    router.replace("/");
    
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
