import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";

const PUBLIC_PATHS = ["/login"];

/** Supabase oturum çerezi (`sb-<ref>-auth-token`, parçalı olabilir: `.0`, `.1` …) */
function hasAuthCookie(request: NextRequest) {
  return request.cookies.getAll().some((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name) && c.value.length > 0);
}
/** Yalnızca admin + patron rollerine açık rotalar */
const MANAGER_PATHS = ["/yonetim"];

/** Oturum çerezlerini yeniler ve giriş yapmamış kullanıcıyı /login'e yönlendirir. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  if (!isSupabaseConfigured) return response;

  const supabase = createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // getClaims() JWT'yi doğrular; createServerClient ile çağrı arasına kod eklemeyin.
  let data: Awaited<ReturnType<typeof supabase.auth.getClaims>>["data"] = null;
  let authUnreachable = false;
  try {
    const res = await supabase.auth.getClaims();
    data = res.data;
    // Auth sunucusuna ulaşılamadı (token yenilenemedi): oturumu düşürme
    authUnreachable = Boolean(
      res.error && (isAuthRetryableFetchError(res.error) || (res.error.status ?? 0) >= 500),
    );
  } catch {
    authUnreachable = true;
  }
  // Supabase'e erişilemiyorken token yenileme hatası kullanıcıyı ASLA /login'e atmamalı:
  // oturum çerezi varsa giriş yapılmış sayılır (veri zaten IndexedDB'den, yetki sınırı RLS'te).
  const isLoggedIn = Boolean(data?.claims) || (authUnreachable && hasAuthCookie(request));

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  // Service Worker /login'i önbelleğe alırken (giriş yapılmış olsa bile) yönlendirme yapma
  const isPrecache = request.headers.get("x-sw-precache") === "1";

  const redirectWithCookies = (to: string) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  if (!isLoggedIn && !isPublic) return redirectWithCookies("/login");
  // ?reauth=1: süresi dolan oturumu yenilemek için bilinçli olarak giriş sayfası açıldı
  const reauth = request.nextUrl.searchParams.has("reauth");
  if (isLoggedIn && isPublic && !isPrecache && !reauth) return redirectWithCookies("/");

  // Yönetim yalnızca aktif admin / patron: diğerleri (staff, pasif, rolü okunamayan) ana takvime.
  // Rol okunamıyorsa (Supabase'e ulaşılamıyor) geçir: istemci de korur, asıl sınır RLS + Server Action.
  const isAdminArea = MANAGER_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isLoggedIn && isAdminArea && data?.claims) {
    const { data: me, error } = await supabase
      .from("profiles")
      .select("role, is_active")
      .eq("id", String(data.claims.sub ?? ""))
      .maybeSingle();
    const isManager = me?.is_active === true && (me.role === "admin" || me.role === "patron");
    if (!isManager && !(error && !me)) return redirectWithCookies("/");
  }

  return response;
}
