"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Phone, User, UserPlus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import type { CustomerLite } from "@/lib/database.types";
import { cn } from "@/lib/utils";

/** PostgREST `or()` filtresini bozabilecek karakterleri temizler */
const sanitize = (q: string) => q.replace(/[,()%*\\]/g, " ").trim();

type Query = { text: string; field: "name" | "phone" };

/**
 * Müşteri adı + telefon. Ad (2+ harf) veya telefon (4+ rakam) yazılırken kayıtlı müşteriler
 * hemen altta önerilir (açılır menü değil — klavye açıkken de görünür kalır).
 * Öneri seçilmezse kayıt sırasında yeni müşteri oluşturulur.
 */
export function CustomerFields({
  name,
  phone,
  selected,
  onNameChange,
  onPhoneChange,
  onSelect,
}: {
  name: string;
  phone: string;
  selected: CustomerLite | null;
  onNameChange: (v: string) => void;
  onPhoneChange: (v: string) => void;
  onSelect: (c: CustomerLite | null) => void;
}) {
  const supabase = createClient();
  const [query, setQuery] = useState<Query | null>(null);
  const [results, setResults] = useState<{ for: Query; items: CustomerLite[] } | null>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!query) return;
    const q = sanitize(query.text);
    const id = window.setTimeout(async () => {
      const filter =
        query.field === "phone"
          ? `phone.ilike.%${q.replace(/\D/g, "")}%`
          : `full_name.ilike.%${q}%,phone.ilike.%${q}%`;
      const { data } = await supabase
        .from("customers")
        .select("id, full_name, phone")
        .or(filter)
        .order("full_name")
        .limit(5);
      setResults({ for: query, items: data ?? [] });
    }, 180);
    return () => window.clearTimeout(id);
  }, [query, supabase]);

  function changeName(v: string) {
    onNameChange(v);
    if (selected) onSelect(null); // isim değişti → artık kayıtlı müşteri değil
    setQuery(v.trim().length >= 2 ? { text: v, field: "name" } : null);
  }

  function changePhone(v: string) {
    onPhoneChange(v);
    // Kayıtlı müşteri seçiliyken telefon düzeltmesi o müşteriyi günceller; öneri arama yapma
    if (selected) return;
    setQuery(v.replace(/\D/g, "").length >= 4 ? { text: v, field: "phone" } : null);
  }

  function pick(c: CustomerLite) {
    onSelect(c);
    onNameChange(c.full_name);
    onPhoneChange(c.phone ?? "");
    setQuery(null);
    (document.activeElement as HTMLElement | null)?.blur(); // klavyeyi kapat, form görünür kalsın
  }

  const suggestions = query && results?.for === query ? results.items : [];
  const exact = suggestions.some(
    (c) => c.full_name.toLocaleLowerCase("tr") === name.trim().toLocaleLowerCase("tr"),
  );

  return (
    <div className="space-y-2">
      <div className="relative">
        <User className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Müşteri adı"
          placeholder="Müşteri adı"
          value={name}
          onChange={(e) => changeName(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="words"
          enterKeyHint="next"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              phoneRef.current?.focus();
            }
          }}
          className="h-14 rounded-2xl bg-surface-2 pr-12 pl-12 text-base dark:bg-surface-2"
        />
        {selected && (
          <BadgeCheck
            className="absolute top-1/2 right-4 size-5 -translate-y-1/2 text-gold"
            aria-label="Kayıtlı müşteri"
          />
        )}
      </div>

      {suggestions.length > 0 && (
        <ul className="overflow-hidden rounded-2xl border border-border bg-background/60">
          {suggestions.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => pick(c)}
                className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:bg-muted"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gold-soft text-sm font-semibold text-gold">
                  {c.full_name[0]?.toLocaleUpperCase("tr")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.full_name}</span>
                  <span className="block truncate text-sm text-muted-foreground">{c.phone || "Telefon yok"}</span>
                </span>
              </button>
            </li>
          ))}
          {!exact && name.trim() && (
            <li className="flex items-center gap-2 border-t border-border px-4 py-3 text-sm text-muted-foreground">
              <UserPlus className="size-4 text-gold" />
              Seçmezseniz &quot;{name.trim()}&quot; yeni müşteri olarak kaydedilir
            </li>
          )}
        </ul>
      )}

      <div className="relative">
        <Phone className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={phoneRef}
          aria-label="Telefon"
          placeholder="Telefon (isteğe bağlı)"
          type="tel"
          inputMode="tel"
          autoComplete="off"
          enterKeyHint="done"
          value={phone}
          onChange={(e) => changePhone(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          className={cn("h-14 rounded-2xl bg-surface-2 pl-12 text-base dark:bg-surface-2", selected && "pr-12")}
        />
        {selected && (
          <button
            type="button"
            aria-label="Kayıtlı müşteri seçimini kaldır"
            onClick={() => onSelect(null)}
            className="absolute top-1/2 right-2 grid size-10 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground active:bg-muted"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
