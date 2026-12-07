import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { BrandMark } from "@/components/brand-mark";

export const metadata: Metadata = { title: "Giriş" };

export default function LoginPage() {
  return (
    <main className="relative isolate flex min-h-dvh flex-col overflow-hidden px-safe pt-safe pb-safe">
      {/* Arka plan: altın ışıltı */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-40 -z-10 mx-auto h-[28rem] max-w-xl rounded-full bg-gold/20 blur-[120px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_50%_0%,transparent_0%,var(--background)_70%)]"
      />

      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-6">
        {/* Üst: marka */}
        <section className="flex flex-1 flex-col items-center justify-center gap-6 pt-12 pb-8 text-center">
          <BrandMark className="size-20 animate-in fade-in zoom-in-95 duration-700" />
          <div className="space-y-2 animate-in fade-in slide-in-from-bottom-2 duration-700">
            <h1 className="font-display text-4xl font-semibold tracking-tight text-balance">
              Erol Yıldırım <span className="text-gold">Randevu Sistemi</span>
            </h1>
            <p className="text-base text-muted-foreground">
              Ekibinizin ortak randevu defteri — her telefonda, anında.
            </p>
          </div>
        </section>

        {/* Alt: form (başparmak bölgesi) */}
        <section className="pb-8 animate-in fade-in slide-in-from-bottom-6 duration-700">
          <LoginForm />
          <p className="mt-6 text-center text-sm text-muted-foreground">
            Hesabınız yok mu? Salon yöneticinizden davet isteyin.
          </p>
        </section>
      </div>
    </main>
  );
}
