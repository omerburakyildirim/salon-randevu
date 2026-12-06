"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { useSalon } from "@/components/app/salon-provider";
import { Button } from "@/components/ui/button";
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
