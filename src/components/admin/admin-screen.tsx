"use client";

import { useState, type ReactNode } from "react";
import {
  ChevronRight,
  Clock,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Plus,
  Scissors,
  ShieldCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { setStaffActive } from "@/app/(app)/yonetim/actions";
import { useSalon } from "@/components/app/salon-provider";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import type { ProfileRole, Service, Staff } from "@/lib/database.types";
import { formatDuration, formatMoney } from "@/lib/format";
import { withAlpha } from "@/lib/colors";
import { canManageRole, ROLE_LABEL } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { BackupCard } from "./backup-card";
import { ServiceSheet } from "./service-sheet";
import { StaffSheet } from "./staff-sheet";

type SheetState<T> = { open: boolean; item: T | null; key: number };

export function AdminScreen() {
  const {
    salon,
    profile,
    isManager,
    memberRoles,
    memberNames,
    userEmail,
    staff,
    services,
    signOut,
    upsertStaffLocal,
  } = useSalon();
  const [staffSheet, setStaffSheet] = useState<SheetState<Staff>>({
    open: false,
    item: null,
    key: 0,
  });
  const [serviceSheet, setServiceSheet] = useState<SheetState<Service>>({
    open: false,
    item: null,
    key: 0,
  });
  const [signingOut, setSigningOut] = useState(false);

  // key artırılarak form her açılışta temiz/seçili kayıtla başlar
  const openStaff = (item: Staff | null) =>
    setStaffSheet((s) => ({ open: true, item, key: s.key + 1 }));
  const openService = (item: Service | null) =>
    setServiceSheet((s) => ({ open: true, item, key: s.key + 1 }));

  const displayName =
    (profile && memberNames[profile.id]) ||
    profile?.display_name ||
    profile?.full_name ||
    userEmail ||
    "Kullanıcı";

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
            <p className="truncate text-sm text-muted-foreground">
              {userEmail}
            </p>
          </div>
          {profile && (
            <span className="shrink-0 rounded-full border border-gold/40 px-3 py-1 text-xs font-medium text-gold">
              {ROLE_LABEL[profile.role]}
            </span>
          )}
        </section>

        {/* Personel yönetimi — yalnızca admin ve patron (staff için gizli; RLS + Server Action da engeller) */}
        {isManager && (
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
                description="Ekibinizi ekleyin; her birine giriş hesabı ve ayırt edici bir renk verin."
              />
            ) : (
              <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card">
                {staff.map((s) => (
                  <StaffRow
                    key={s.id}
                    staff={s}
                    displayName={s.profile_id ? (memberNames[s.profile_id] ?? null) : null}
                    isSelf={Boolean(
                      s.profile_id && s.profile_id === profile?.id,
                    )}
                    role={
                      s.profile_id
                        ? (memberRoles[s.profile_id] ?? "staff")
                        : null
                    }
                    canManage={
                      s.profile_id
                        ? s.profile_id !== profile?.id &&
                          canManageRole(
                            profile?.role,
                            memberRoles[s.profile_id] ?? "staff",
                          )
                        : true
                    }
                    onOpen={() => openStaff(s)}
                    onChanged={upsertStaffLocal}
                  />
                ))}
              </ul>
            )}
          </Section>
        )}

        {/* İşlemler + yedek — yönetim ayarları (admin ve patron) */}
        {isManager ? (
          <>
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
                        <span className="block truncate text-base font-medium">
                          {s.name}
                        </span>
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
          </>
        ) : (
          <p className="flex items-start gap-3 rounded-3xl border border-border bg-card p-4 text-sm text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-gold" />
            Ortak takvimi tam yetkiyle kullanabilirsiniz. Personel ve salon
            ayarları yalnızca admin ve patron içindir.
          </p>
        )}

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

      {isManager && (
        <StaffSheet
          key={`staff-${staffSheet.key}`}
          open={staffSheet.open}
          onOpenChange={(open) => setStaffSheet((s) => ({ ...s, open }))}
          staff={staffSheet.item}
        />
      )}
      {isManager && (
        <ServiceSheet
          key={`service-${serviceSheet.key}`}
          open={serviceSheet.open}
          onOpenChange={(open) => setServiceSheet((s) => ({ ...s, open }))}
          service={serviceSheet.item}
        />
      )}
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
    <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card">
      {children}
    </ul>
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

/** Personel satırı: dokun → düzenle; sağdaki düğme → tek dokunuşla Pasif / Aktif */
function StaffRow({
  staff: s,
  isSelf,
  role,
  displayName,
  canManage,
  onOpen,
  onChanged,
}: {
  staff: Staff;
  isSelf: boolean;
  /** Bağlı hesabın rolü (hesapsızsa null) */
  role: ProfileRole | null;
  /** Bağlı hesabın görünen adı (imza) */
  displayName: string | null;
  /** Oturumdaki kullanıcı bu personeli yönetebilir mi (hiyerarşi) */
  canManage: boolean;
  onOpen: () => void;
  onChanged: (row: Staff) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    const res = await setStaffActive(s.id, !s.is_active);
    setBusy(false);
    if (!res.ok) {
      toast.error("Değiştirilemedi", { description: res.error });
      return;
    }
    onChanged(res.data);
    toast.success(
      res.data.is_active ? `${s.name} aktif` : `${s.name} pasif yapıldı`,
      {
        description: res.data.is_active
          ? undefined
          : s.profile_id
            ? "Girişi kapatıldı; geçmiş randevuları duruyor."
            : "Yeni randevularda seçilemez; geçmiş randevuları duruyor.",
      },
    );
  }

  return (
    <li className="flex items-center">
      <button
        type="button"
        onClick={onOpen}
        disabled={!canManage && !isSelf}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left transition-colors active:bg-muted disabled:active:bg-transparent"
      >
        <span
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-full text-base font-semibold text-[#0F0F11]",
            !s.is_active && "opacity-40 grayscale",
          )}
          style={{
            backgroundColor: s.color_hex,
            boxShadow: `0 0 16px ${withAlpha(s.color_hex, 0.35)}`,
          }}
        >
          {s.name[0]?.toLocaleUpperCase("tr")}
        </span>
        <span className={cn("min-w-0 flex-1", !s.is_active && "opacity-55")}>
          <span className="block truncate text-base font-medium">{s.name}</span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            {s.profile_id ? (
              <>
                <KeyRound className="size-3" />{" "}
                {role ? ROLE_LABEL[role] : "Hesap"}
                {displayName && displayName !== s.name && ` · ${displayName}`}
                {isSelf && " · siz"}
              </>
            ) : (
              "Hesapsız"
            )}
            {!s.is_active && " · Pasif"}
          </span>
        </span>
      </button>
      {canManage && (
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          className={cn(
            "mr-3 ml-2 flex h-10 min-w-[5.5rem] shrink-0 items-center justify-center rounded-full border px-3 text-sm font-semibold active:scale-95 disabled:opacity-60",
            s.is_active
              ? "border-destructive/40 text-destructive"
              : "border-emerald-500/50 bg-emerald-500/10 text-emerald-400",
          )}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : s.is_active ? (
            "Pasif yap"
          ) : (
            "Aktif yap"
          )}
        </button>
      )}
      {isSelf && (
        <ChevronRight className="mr-4 size-5 shrink-0 text-muted-foreground" />
      )}
      {!canManage && !isSelf && (
        <span className="mr-4 flex items-center gap-1 text-xs text-muted-foreground">
          <Lock className="size-3.5" /> Korumalı
        </span>
      )}
    </li>
  );
}
