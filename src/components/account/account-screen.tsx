"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { useSalon } from "@/components/app/salon-provider";
import { PageHeader } from "@/components/common/page-header";
import { LocalBackupCard } from "@/components/sync/local-backup-card";
import { AccountCard, DisplayNameForm, SignOutButton } from "./account-card";

/** Hesabım (staff): yalnızca hesap bilgisi + çıkış. Yönetim ayarları yok. */
export function AccountScreen() {
  const router = useRouter();
  const { salon, isManager } = useSalon();

  // Yöneticinin hesap ekranı Yönetim içinde
  useEffect(() => {
    if (isManager) router.replace("/yonetim");
  }, [isManager, router]);

  return (
    <>
      <PageHeader title="Hesabım" subtitle={salon?.name} />
      <div className="space-y-6 px-5 py-5">
        <AccountCard />
        <DisplayNameForm />
        <p className="flex items-start gap-3 rounded-3xl border border-border bg-card p-4 text-sm text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-gold" />
          Ortak takvimi, aramayı ve müşterileri tam yetkiyle kullanabilirsiniz. Personel, işlem ve salon ayarları
          yalnızca admin ve patron içindir.
        </p>
        <LocalBackupCard />
        <SignOutButton />
      </div>
    </>
  );
}
