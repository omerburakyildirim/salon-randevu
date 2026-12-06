import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { SUPABASE_URL } from "./env";

/**
 * Service role istemcisi: RLS'i atlar, Auth yönetim API'sine erişir.
 * YALNIZCA sunucuda (Server Action) ve yetki kontrolünden SONRA kullanın.
 * Anahtar `NEXT_PUBLIC_` ile başlamaz → tarayıcı paketine asla girmez.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key || !SUPABASE_URL) return null;
  return createClient<Database>(SUPABASE_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
