import { APP_BUILD } from "@/lib/build";
import { serviceWorkerSource } from "@/lib/pwa/sw-source";

/**
 * `/sw.js` — sürümlü Service Worker. İçerik derleme kimliğini (APP_BUILD) taşıdığı için her deploy'da
 * değişir; tarayıcı güncellemeyi bu bayt farkından anlar. Proxy bu yolu atlar (src/proxy.ts matcher).
 */
export function GET() {
  return new Response(serviceWorkerSource(APP_BUILD), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
