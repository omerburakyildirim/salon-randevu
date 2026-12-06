"use client";

import type { ReactNode } from "react";
import { AlertTriangle, LogOut, RefreshCw, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/brand-mark";
import { BottomNav } from "./bottom-nav";
import { CalendarProvider } from "./calendar-provider";
import { SalonProvider, useSalon } from "./salon-provider";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <SalonProvider>
      <CalendarProvider>
        <div className="relative mx-auto flex min-h-dvh w-full max-w-2xl flex-col md:border-x md:border-border/60">
          <div className="flex flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))]">{children}</div>
          <BottomNav />
        </div>
      </CalendarProvider>
    </SalonProvider>
  );
}

/**
 * Salon verisine bağlı sayfa içeriğini korur: veri gelene kadar yükleme ekranı,
 * hesap salona bağlı değilse ya da hata varsa açıklayıcı ekran gösterir.
 * Layout yerine sayfaların içinde kullanılır; layout her zaman `{children}` render etmelidir.
 */
export function SalonGate({ children }: { children: ReactNode }) {
  const { status, error, userEmail, reload, signOut } = useSalon();

  if (status === "loading") return <LoadingState />;

  if (status === "no-salon" || status === "inactive" || status === "error") {
    const noSalon = status === "no-salon";
    const inactive = status === "inactive";
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 px-6 pt-safe text-center">
        <div className="grid size-16 place-items-center rounded-2xl bg-surface-2 text-gold">
          {noSalon || inactive ? <UserX className="size-8" /> : <AlertTriangle className="size-8" />}
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-2xl font-semibold">
            {inactive
              ? "Hesabınız pasif"
              : noSalon
                ? "Hesabınız bir salona bağlı değil"
                : "Veriler yüklenemedi"}
          </h1>
          <p className="text-muted-foreground">
            {inactive
              ? "Bu hesabın erişimi salon yöneticisi tarafından kapatıldı."
              : noSalon
              ? `${userEmail ?? "Bu hesap"} henüz bir salona eklenmemiş. Salon yöneticinizden hesabınızı bağlamasını isteyin.`
              : (error ?? "Bilinmeyen bir hata oluştu.")}
          </p>
        </div>
        <div className="flex w-full flex-col gap-3">
          <Button onClick={reload} className="h-12 rounded-2xl text-base">
            <RefreshCw className="size-5" /> Tekrar dene
          </Button>
          <Button variant="outline" onClick={signOut} className="h-12 rounded-2xl text-base">
            <LogOut className="size-5" /> Çıkış yap
          </Button>
        </div>
      </main>
    );
  }

  return children;
}

function LoadingState() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-5 pt-safe">
      <BrandMark className="size-16 animate-pulse" />
      <p className="text-sm tracking-[0.2em] text-muted-foreground uppercase">Yükleniyor</p>
    </main>
  );
}
