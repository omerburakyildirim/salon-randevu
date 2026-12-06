"use client";

import { useState, type ReactNode } from "react";
import { ChevronRight, Clock, LogOut, Plus, Scissors, Users } from "lucide-react";
import { useSalon } from "@/components/app/salon-provider";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import type { Service, Staff } from "@/lib/database.types";
import { formatDuration, formatMoney } from "@/lib/format";
import { withAlpha } from "@/lib/colors";
import { cn } from "@/lib/utils";
import { BackupCard } from "./backup-card";
import { ServiceSheet } from "./service-sheet";
import { StaffSheet } from "./staff-sheet";

const ROLE_LABEL = { owner: "Salon sahibi", admin: "Yönetici", staff: "Çalışan" } as const;

type SheetState<T> = { open: boolean; item: T | null; key: number };

export function AdminScreen() {
  const { salon, profile, userEmail, staff, services, signOut } = useSalon();
  const [staffSheet, setStaffSheet] = useState<SheetState<Staff>>({ open: false, item: null, key: 0 });
  const [serviceSheet, setServiceSheet] = useState<SheetState<Service>>({ open: false, item: null, key: 0 });
  const [signingOut, setSigningOut] = useState(false);

  // key artırılarak form her açılışta temiz/seçili kayıtla başlar
  const openStaff = (item: Staff | null) => setStaffSheet((s) => ({ open: true, item, key: s.key + 1 }));
  const openService = (item: Service | null) => setServiceSheet((s) => ({ open: true, item, key: s.key + 1 }));

  const displayName = profile?.full_name || userEmail || "Kullanıcı";

  return (
    <>
      <PageHeader title="Yönetim" subtitle={salon?.name} />

      <div className="space-y-8 px-5 py-5">
        {/* Hesap */}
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

        {/* Personel */}
        <Section
          title="Personel"
          count={staff.length}
          onAdd={() => openStaff(null)}
          addLabel="Personel ekle"
        >
          {staff.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Henüz personel yok"
              description="Ekibinizi ekleyin; her birine ayırt edici bir renk verin."
            />
          ) : (
            <List>
              {staff.map((s) => (
                <Row key={s.id} onClick={() => openStaff(s)} dimmed={!s.is_active}>
                  <span
                    className="grid size-10 shrink-0 place-items-center rounded-full text-base font-semibold text-[#0F0F11]"
                    style={{ backgroundColor: s.color_hex, boxShadow: `0 0 16px ${withAlpha(s.color_hex, 0.35)}` }}
                  >
                    {s.name[0]?.toLocaleUpperCase("tr")}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-base font-medium">{s.name}</span>
                  {!s.is_active && (
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">Pasif</span>
                  )}
                </Row>
              ))}
            </List>
          )}
        </Section>

        {/* İşlemler */}
        <Section
          title="İşlemler"
          count={services.length}
          onAdd={() => openService(null)}
          addLabel="İşlem ekle"
        >
          {services.length === 0 ? (
            <EmptyState
              icon={Scissors}
              title="Henüz işlem yok"
              description="Saç kesimi, boya, fön… Süre ve fiyatları randevuda otomatik dolsun."
            />
          ) : (
            <List>
              {services.map((s) => (
                <Row key={s.id} onClick={() => openService(s)}>
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-gold">
                    <Scissors className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium">{s.name}</span>
                    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Clock className="size-3.5" />
                      {formatDuration(s.default_duration_min)}
                      <span aria-hidden>·</span>
                      {formatMoney(Number(s.default_price))}
                    </span>
                  </span>
                </Row>
              ))}
            </List>
          )}
        </Section>

        <BackupCard />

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
      </div>

      <StaffSheet
        key={`staff-${staffSheet.key}`}
        open={staffSheet.open}
        onOpenChange={(open) => setStaffSheet((s) => ({ ...s, open }))}
        staff={staffSheet.item}
      />
      <ServiceSheet
        key={`service-${serviceSheet.key}`}
        open={serviceSheet.open}
        onOpenChange={(open) => setServiceSheet((s) => ({ ...s, open }))}
        service={serviceSheet.item}
      />
    </>
  );
}

function Section({
  title,
  count,
  onAdd,
  addLabel,
  children,
}: {
  title: string;
  count: number;
  onAdd: () => void;
  addLabel: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          {title} <span className="text-foreground/40">· {count}</span>
        </h2>
        <button
          type="button"
          onClick={onAdd}
          className="flex h-10 items-center gap-1.5 rounded-full bg-gold-soft px-4 text-sm font-semibold text-gold active:scale-95"
        >
          <Plus className="size-4" strokeWidth={2.5} /> {addLabel}
        </button>
      </div>
      {children}
    </section>
  );
}

function List({ children }: { children: ReactNode }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card">{children}</ul>
  );
}

function Row({
  children,
  onClick,
  dimmed,
}: {
  children: ReactNode;
  onClick: () => void;
  dimmed?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-muted",
          dimmed && "opacity-55",
        )}
      >
        {children}
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}
