"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, CircleUserRound, Search, Settings2, Users, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSalon } from "./salon-provider";

type Tab = { href: string; label: string; icon: LucideIcon };

const COMMON_TABS: Tab[] = [
  { href: "/", label: "Takvim", icon: CalendarDays },
  { href: "/ara", label: "Ara / Uzak", icon: Search },
  { href: "/musteriler", label: "Müşteriler", icon: Users },
];
/** Yalnızca admin + patron */
const MANAGER_TAB: Tab = { href: "/yonetim", label: "Yönetim", icon: Settings2 };
/** staff (ve rol yüklenirken): yalnızca hesap bilgisi + çıkış */
const ACCOUNT_TAB: Tab = { href: "/hesap", label: "Hesabım", icon: CircleUserRound };

export function BottomNav() {
  const pathname = usePathname();
  const { isManager } = useSalon();
  // Yönetim sekmesi rol doğrulanmadan asla gösterilmez
  const tabs = [...COMMON_TABS, isManager ? MANAGER_TAB : ACCOUNT_TAB];

  return (
    <nav
      aria-label="Ana menü"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/85 pb-safe backdrop-blur-xl supports-[backdrop-filter]:bg-background/70"
    >
      <ul className="mx-auto grid max-w-2xl grid-cols-4 px-safe">
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className="group flex h-16 flex-col items-center justify-center gap-1 select-none"
              >
                <span
                  className={cn(
                    "grid h-8 w-14 place-items-center rounded-full transition-all duration-300",
                    active ? "bg-gold-soft text-gold" : "text-muted-foreground group-active:scale-90",
                  )}
                >
                  <Icon className="size-[22px]" strokeWidth={active ? 2.2 : 1.8} />
                </span>
                <span
                  className={cn(
                    "text-[11px] leading-none font-medium tracking-wide transition-colors",
                    active ? "text-gold" : "text-muted-foreground",
                  )}
                >
                  {label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
