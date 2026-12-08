"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Search, UserPlus, Users, X } from "lucide-react";
import { useCalendar } from "@/components/app/calendar-provider";
import { AppointmentSheet } from "@/components/appointments/appointment-sheet";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { useLocalQuery } from "@/hooks/use-local-query";
import type { Customer, CustomerLite } from "@/lib/database.types";
import type { StoreName } from "@/lib/local/db";
import { allCustomers } from "@/lib/local/queries";
import { CustomerSheet } from "./customer-sheet";

const LIVE_TABLES: readonly StoreName[] = ["customers"];

const fold = (s: string) => s.toLocaleLowerCase("tr");

type CustomerSheetState = { open: boolean; key: number; customer: Customer | null };
type AppointmentSheetState = { open: boolean; key: number; customer: CustomerLite | null };

/** Müşteri listesi (harf gruplu, anlık filtre) → detay: bilgiler, randevu geçmişi, "Randevu ver". */
export function CustomersScreen() {
  const router = useRouter();
  const { today, setSelectedDate } = useCalendar();

  // Yerel veritabanından; başka cihazdaki değişiklikler eşitlenince kendiliğinden yenilenir
  const customers = useLocalQuery(LIVE_TABLES, "all", allCustomers).data ?? null;
  const [text, setText] = useState("");
  const [sheet, setSheet] = useState<CustomerSheetState>({ open: false, key: 0, customer: null });
  const [apptSheet, setApptSheet] = useState<AppointmentSheetState>({ open: false, key: 0, customer: null });

  const filtered = useMemo(() => {
    if (!customers) return [];
    const q = fold(text.trim());
    if (!q) return customers;
    const digits = q.replace(/\D/g, "");
    return customers.filter(
      (c) =>
        fold(c.full_name).includes(q) ||
        (c.phone &&
          (c.phone.includes(q) || (digits.length >= 3 && c.phone.replace(/\D/g, "").includes(digits)))),
    );
  }, [customers, text]);

  const groups = useMemo(() => {
    const map = new Map<string, Customer[]>();
    for (const c of filtered) {
      const letter = c.full_name.trim()[0]?.toLocaleUpperCase("tr") ?? "#";
      const key = /\p{L}/u.test(letter) ? letter : "#";
      const list = map.get(key);
      if (list) list.push(c);
      else map.set(key, [c]);
    }
    return [...map.entries()];
  }, [filtered]);

  const openCustomer = (customer: Customer | null) =>
    setSheet((s) => ({ open: true, key: s.key + 1, customer }));

  function showOnCalendar(date: string) {
    setSelectedDate(date);
    router.push("/");
  }


  return (
    <>
      <PageHeader
        title="Müşteriler"
        subtitle={customers ? `${customers.length} kayıtlı müşteri` : "Yükleniyor…"}
        action={
          <button
            type="button"
            onClick={() => openCustomer(null)}
            aria-label="Müşteri ekle"
            className="grid size-12 shrink-0 place-items-center rounded-full bg-gold-soft text-gold active:scale-95"
          >
            <UserPlus className="size-5" />
          </button>
        }
      />

      <div className="px-5 pt-4">
        <label className="relative flex h-14 items-center rounded-2xl border border-border bg-card focus-within:border-gold/70">
          <Search className="pointer-events-none absolute left-4 size-5 text-muted-foreground" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="İsim veya telefon"
            aria-label="Müşteri ara"
            autoComplete="off"
            enterKeyHint="search"
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="h-full w-full rounded-2xl bg-transparent pr-12 pl-12 text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
          />
          {text && (
            <button
              type="button"
              onClick={() => setText("")}
              aria-label="Aramayı temizle"
              className="absolute right-1 grid size-12 place-items-center rounded-xl text-muted-foreground active:bg-muted"
            >
              <X className="size-5" />
            </button>
          )}
        </label>
      </div>

      <section className="flex-1 px-5 pt-5 pb-10">
        {customers === null ? (
          <div className="space-y-2" aria-hidden>
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="h-16 animate-pulse rounded-2xl bg-surface" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Users}
            title={text ? "Eşleşen müşteri yok" : "Henüz müşteri yok"}
            description={
              text
                ? "Farklı bir isim ya da telefon deneyin."
                : "Randevu kaydederken yazdığınız müşteriler burada otomatik birikir."
            }
            action={
              <button
                type="button"
                onClick={() => openCustomer(null)}
                className="mt-1 flex h-11 items-center gap-2 rounded-full bg-gold-soft px-5 text-sm font-semibold text-gold active:scale-95"
              >
                <UserPlus className="size-4" /> Müşteri ekle
              </button>
            }
          />
        ) : (
          <div className="space-y-5">
            {groups.map(([letter, list]) => (
              <div key={letter} className="space-y-2">
                <h2 className="px-1 font-display text-lg font-semibold text-gold">{letter}</h2>
                <ul className="divide-y divide-border overflow-hidden rounded-3xl border border-border bg-card">
                  {list.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => openCustomer(c)}
                        className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-muted"
                      >
                        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 font-display text-base font-semibold text-gold">
                          {c.full_name.trim()[0]?.toLocaleUpperCase("tr") ?? "?"}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-base font-medium">{c.full_name}</span>
                          <span className="block truncate text-sm text-muted-foreground tabular-nums">
                            {c.phone || "Telefon yok"}
                          </span>
                        </span>
                        <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      <CustomerSheet
        key={`customer-${sheet.key}`}
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        customer={sheet.customer}
        today={today}
        onSaved={() => {}}
        onDeleted={() => {}}
        onNewAppointment={(c) => {
          setSheet((s) => ({ ...s, open: false }));
          setApptSheet((s) => ({
            open: true,
            key: s.key + 1,
            customer: { id: c.id, full_name: c.full_name, phone: c.phone },
          }));
        }}
        onShowDate={showOnCalendar}
      />

      {today && (
        <AppointmentSheet
          key={`appt-${apptSheet.key}`}
          open={apptSheet.open}
          onOpenChange={(open) => setApptSheet((s) => ({ ...s, open }))}
          appointment={null}
          defaultDate={today}
          presetStartMin={null}
          defaultStaffId={null}
          presetCustomer={apptSheet.customer}
          onSaved={() => {}}
          onDeleted={() => {}}
          onShowDate={showOnCalendar}
        />
      )}
    </>
  );
}
