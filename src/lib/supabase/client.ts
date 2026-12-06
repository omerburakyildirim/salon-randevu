"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";

let browserClient: SupabaseClient<Database> | undefined;

function hasValidSupabaseConfig(): boolean {
  return (
    typeof SUPABASE_URL === "string" &&
    (SUPABASE_URL.startsWith("https://") || SUPABASE_URL.startsWith("http://")) &&
    typeof SUPABASE_ANON_KEY === "string" &&
    SUPABASE_ANON_KEY.trim().length > 0
  );
}

/** Tarayıcı tarafı tekil Supabase istemcisi (Auth + Realtime aynı bağlantıyı paylaşır). */
export function createClient() {
  if (!hasValidSupabaseConfig()) {
    // Build/prerender sırasında env eksikse veya geçersizse bile derlemeyi kırmamak için
    // geçerli bir URL geldiğinde gerçek istemci üretilecek şekilde ele alırız.
    if (typeof window === "undefined") {
      return createBrowserClient<Database>(
        "https://placeholder.supabase.co",
        SUPABASE_ANON_KEY || "placeholder-anon-key"
      );
    }
  }

  if (!browserClient) {
    browserClient = createBrowserClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return browserClient;
}