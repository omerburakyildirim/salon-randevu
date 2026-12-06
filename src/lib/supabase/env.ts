const FALLBACK_SUPABASE_URL = "https://rxybphteuutvvxzfnbrnp.supabase.co";
const FALLBACK_SUPABASE_ANON_KEY = "sb_publishable_XaasczhR-JWml30cbZl_6g_J8RUs_D1";

const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const rawKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

const isValidHttpUrl =
  typeof rawUrl === "string" &&
  (rawUrl.startsWith("https://") || rawUrl.startsWith("http://"));

export const SUPABASE_URL = isValidHttpUrl ? rawUrl : FALLBACK_SUPABASE_URL;
export const SUPABASE_ANON_KEY =
  typeof rawKey === "string" && rawKey.length > 0 ? rawKey : FALLBACK_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);