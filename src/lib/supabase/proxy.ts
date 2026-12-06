import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "./env";

const PUBLIC_PATHS = ["/login"];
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
  const { data } = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims);

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  const redirectWithCookies = (to: string) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  if (!isLoggedIn && !isPublic) return redirectWithCookies("/login");
  if (isLoggedIn && isPublic) return redirectWithCookies("/");

  // Yönetim yalnızca aktif admin / patron: diğerleri (staff, pasif, rolü okunamayan) ana takvime
  const isAdminArea = MANAGER_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isLoggedIn && isAdminArea) {
    const { data: me } = await supabase
      .from("profiles")
      .select("role, is_active")
      .eq("id", String(data?.claims?.sub ?? ""))
      .maybeSingle();
    const isManager = me?.is_active === true && (me.role === "admin" || me.role === "patron");
    if (!isManager) return redirectWithCookies("/");
  }

  return response;
}
