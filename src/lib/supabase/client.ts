"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";

type BrowserClient = SupabaseClient<Database>;

let browserClient: BrowserClient | undefined;

/**
 * Sunucu (SSR / prerender) için yer tutucu. Bileşenler render içinde `createClient()` çağırır;
 * sunucuda gerçek istemci kurulursa Supabase hemen `initialize()` başlatır (saat, depolama okur).
 * Bu, Cache Components prerender'ını ve anlık-gezinme doğrulamasını layout seviyesinde keser
 * ("Dropped segment" uyarısı). İstemci yalnızca effect / olay içinde kullanıldığı için sunucuda
 * hiçbir zaman çağrılmaz; yanlışlıkla çağrılırsa açık hata verir.
 */
const serverPlaceholder = new Proxy({} as BrowserClient, {
  get(_target, prop) {
    if (prop === "then") return undefined; // await / Promise.resolve güvenli kalsın
    throw new Error(
      `Supabase tarayıcı istemcisi sunucuda kullanılamaz ("${String(prop)}"). ` +
        "Effect veya olay işleyicisi içinde kullanın; sunucuda lib/supabase/server.ts.",
    );
  },
});

/** Tarayıcı tarafı tekil Supabase istemcisi (Auth + Realtime aynı bağlantıyı paylaşır). */
export function createClient(): BrowserClient {
  if (typeof window === "undefined") return serverPlaceholder;
  browserClient ??= createBrowserClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY);
  return browserClient;
}
