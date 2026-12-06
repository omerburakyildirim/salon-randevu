"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { tr } from "date-fns/locale";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/brand-mark";
import { createClient } from "@/lib/supabase/client";

export function HomePlaceholder() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [today, setToday] = useState<string>("");

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data }) => {
        setEmail(data.user?.email ?? null);
        setToday(format(new Date(), "d MMMM yyyy, EEEE", { locale: tr }));
      });
  }, []);

  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-6 px-6 pt-safe pb-safe text-center">
      <BrandMark className="size-16" />
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground capitalize">
          {today || " "}
        </p>
        <h1 className="font-display text-3xl font-semibold">Giriş başarılı</h1>
        <p className="text-muted-foreground">{email ?? "…"}</p>
      </div>
      <p className="text-sm text-muted-foreground">Takvim ekranı Faz 2&apos;de burada olacak.</p>
      <Button variant="outline" onClick={signOut} className="h-12 rounded-2xl px-6 text-base">
        <LogOut className="size-5" /> Çıkış Yap
      </Button>
    </main>
  );
}
