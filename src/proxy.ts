import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Statik dosyalar, PWA varlıkları ve görseller hariç her şey
    "/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|icons/|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
