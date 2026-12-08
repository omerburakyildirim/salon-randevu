/**
 * Service Worker kaynağı. `/sw.js` rota işleyicisi (src/app/sw.js/route.ts) bunu derleme kimliğiyle
 * (`APP_BUILD`) servis eder: her deploy'da dosyanın baytları değişir → tarayıcı yeni SW'yi kurar,
 * yeni sürümün tüm sayfalarını ve JS/CSS/font dosyalarını önbelleğe alır, eskisini siler.
 *
 * Strateji
 *  - Sayfalar (navigasyon): önce önbellek (aynı sürümün HTML'i) → internetsiz / yeniden başlatılmış
 *    telefonda bile anında açılır. Önbellekte yoksa ağ; ağ da yoksa sade çevrimdışı sayfası.
 *  - /_next/static/* (içerik hash'li, değişmez): önce önbellek, yoksa ağdan alıp sakla.
 *  - İkonlar / manifest: önbellek + arka planda tazele.
 *  - RSC (istemci tarafı gezinme) istekleri: dokunulmaz; çevrimdışıyken Next tam sayfa gezinmeye
 *    düşer ve o istek önbellekten karşılanır.
 *  - Supabase (başka origin) ve POST istekleri: hiç karışılmaz (veri katmanı IndexedDB + outbox).
 *
 * Not: Bu dosya düz JS üretir; içinde ters tırnak (`) ve dolar-süslü parantez kullanmayın.
 */
export const SW_ROUTES = ["/", "/ara", "/musteriler", "/hesap", "/yonetim", "/login"];

export function serviceWorkerSource(build: string) {
  return SOURCE.replace("__APP_BUILD__", JSON.stringify(build)).replace(
    "__ROUTES__",
    JSON.stringify(SW_ROUTES),
  );
}

const SOURCE = String.raw`/* Erol Yıldırım Randevu Sistemi — service worker */
"use strict";
var VERSION = __APP_BUILD__;
var ROUTES = __ROUTES__;
var PREFIX = "salon-shell-";
var CACHE = PREFIX + VERSION;
var ASSET_RE = /(?:\/_next\/)?static\/(?:chunks|css|media)\/[A-Za-z0-9_\-.~%@+\[\]\/]+?\.(?:js|css|woff2?|ttf|otf|png|jpe?g|svg|webp|ico)/g;
var ATTR_RE = /(?:href|src)="(\/(?:icons\/|icon|apple-icon|favicon|manifest)[^"#]*)"/g;
var CSS_URL_RE = /url\(\s*["']?([^"')]+)["']?\s*\)/g;
var warming = null;

function normalizePath(pathname) {
  if (pathname.length > 1 && pathname.charAt(pathname.length - 1) === "/") return pathname.slice(0, -1);
  return pathname;
}

function collectAssets(text, out) {
  var m;
  ASSET_RE.lastIndex = 0;
  while ((m = ASSET_RE.exec(text))) {
    var p = m[0];
    out.add(p.indexOf("/_next/") === 0 ? p : "/_next/" + p);
  }
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(text))) out.add(m[1].replace(/&amp;/g, "&"));
}

/** CSS içindeki url(...) referansları (fontlar "../media/x.woff2" gibi göreli gelir) */
function collectCssAssets(css, cssUrl, out) {
  var m;
  CSS_URL_RE.lastIndex = 0;
  while ((m = CSS_URL_RE.exec(css))) {
    if (m[1].indexOf("data:") === 0) continue;
    try {
      var resolved = new URL(m[1], self.location.origin + cssUrl);
      if (resolved.origin === self.location.origin && resolved.pathname.indexOf("/_next/static/") === 0) {
        out.add(resolved.pathname);
      }
    } catch (e) {
      // geçersiz url
    }
  }
}

async function cacheAsset(cache, url) {
  try {
    var isCss = /\.css(\?|$)/.test(url);
    var res = await cache.match(url, { ignoreSearch: true });
    if (res && !isCss) return;
    if (!res) {
      // Önceki sürümün önbelleğinde varsa (değişmeyen, hash'li dosya) ağa gitmeden kopyala
      res = await caches.match(url, { ignoreSearch: true });
      if (!res) res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) return;
      await cache.put(url, res.clone());
    }
    if (isCss) {
      // CSS'in fontları da (hepsi) önbelleğe girsin: çevrimdışı açılışta yazı tipi kaybolmasın
      var extra = new Set();
      collectCssAssets(await res.text(), url, extra);
      await Promise.all(Array.from(extra).map(function (u) { return cacheAsset(cache, u); }));
    }
  } catch (e) {
    // tek dosya alınamadı: ilk kullanımda çalışma anında önbelleğe girer
  }
}

async function cachePage(cache, route, res, assets) {
  var html = await res.clone().text();
  // Deploy sırasında farklı sürümün sayfası gelirse saklama (JS dosyaları eşleşmez)
  if (html.indexOf(VERSION) === -1) return false;
  await cache.put(route, res);
  collectAssets(html, assets);
  return true;
}

async function precache(strict) {
  var cache = await caches.open(CACHE);
  var assets = new Set(["/manifest.json"]);
  for (var i = 0; i < ROUTES.length; i++) {
    var route = ROUTES[i];
    var res;
    try {
      res = await fetch(route, {
        credentials: "same-origin",
        redirect: "manual",
        cache: "no-store",
        headers: { "x-sw-precache": "1" },
      });
    } catch (e) {
      if (strict) throw e; // kurulum: ağ yoksa bu sürüm kurulmaz, sonra yeniden denenir
      continue;
    }
    // Yönlendirme (oturum yok / yetki yok) ya da hata: o sayfa şimdilik atlanır
    if (res.type === "opaqueredirect" || !res.ok) continue;
    var ok = await cachePage(cache, route, res, assets);
    if (!ok && strict) throw new Error("Sürüm uyuşmazlığı");
  }
  try {
    var manifest = await (await fetch("/manifest.json", { cache: "no-store" })).json();
    (manifest.icons || []).forEach(function (icon) { if (icon && icon.src) assets.add(icon.src); });
  } catch (e) {
    // manifest okunamadı
  }
  var list = Array.from(assets);
  // Aynı anda en fazla 6 indirme
  var index = 0;
  async function worker() {
    while (index < list.length) {
      var url = list[index++];
      await cacheAsset(cache, url);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
}

self.addEventListener("install", function (event) {
  event.waitUntil(precache(true).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (k) { return (k.indexOf(PREFIX) === 0 && k !== CACHE) || k.indexOf("salon-static-") === 0; })
            .map(function (k) { return caches.delete(k); }),
        );
      })
      .then(function () { return self.clients.claim(); }),
  );
});

self.addEventListener("message", function (event) {
  var data = event.data || {};
  if (data.type === "warm") {
    // Giriş yapıldıktan sonra: oturum gerektiren sayfaları da önbelleğe al
    warming = warming || precache(false).finally(function () { warming = null; });
    event.waitUntil(warming);
  } else if (data.type === "skip-waiting") {
    self.skipWaiting();
  }
});

function offlinePage() {
  var html =
    '<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<title>Çevrimdışı</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#0F0F11;color:#F5F5F7;font-family:system-ui,sans-serif;text-align:center;padding:24px}' +
    'a{display:inline-block;margin-top:20px;padding:14px 24px;border-radius:16px;background:#D4AF37;color:#0F0F11;font-weight:600;text-decoration:none}</style></head>' +
    '<body><main><h1 style="font-size:22px">Bu sayfa henüz çevrimdışı kullanıma hazır değil</h1>' +
    '<p style="color:#A1A1AA">İnternet gelince bir kez açılması yeterli. Takvim internetsiz çalışmaya devam eder.</p>' +
    '<a href="/">Takvime dön</a></main></body></html>';
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function handleNavigate(event, url) {
  var cache = await caches.open(CACHE);
  var key = normalizePath(url.pathname);
  var cached = await cache.match(key);
  if (cached) return cached;
  try {
    var res = await fetch(event.request);
    if (res.ok && res.type === "basic" && !res.redirected && ROUTES.indexOf(key) !== -1) {
      var assets = new Set();
      var copy = res.clone();
      event.waitUntil(
        cachePage(cache, key, copy, assets).then(function (ok) {
          if (!ok) return;
          return Promise.all(Array.from(assets).map(function (u) { return cacheAsset(cache, u); }));
        }),
      );
    }
    return res;
  } catch (e) {
    // Bu sürümde hiç açılmamış sayfa: başka bir önbellekte (eski sürüm) varsa onu dene
    var any = await caches.match(key);
    return any || offlinePage();
  }
}

async function cacheFirst(event) {
  var hit = await caches.match(event.request, { ignoreSearch: true });
  if (hit) return hit;
  var res = await fetch(event.request);
  if (res.ok && res.type === "basic") {
    var copy = res.clone();
    event.waitUntil(caches.open(CACHE).then(function (c) { return c.put(event.request, copy); }));
  }
  return res;
}

async function staleWhileRevalidate(event) {
  var cache = await caches.open(CACHE);
  var hit = await cache.match(event.request);
  var refresh = fetch(event.request)
    .then(function (res) {
      if (res.ok) return cache.put(event.request, res.clone()).then(function () { return res; });
      return res;
    })
    .catch(function () { return null; });
  if (hit) {
    event.waitUntil(refresh);
    return hit;
  }
  var res = await refresh;
  return res || new Response("", { status: 504 });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/sw.js") return;

  if (req.mode === "navigate") {
    event.respondWith(handleNavigate(event, url));
    return;
  }
  // İstemci tarafı gezinme (RSC) — çevrimdışıyken Next tam sayfa gezinmeye düşer
  if (req.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return;

  if (url.pathname.indexOf("/_next/static/") === 0) {
    event.respondWith(cacheFirst(event));
    return;
  }
  if (
    url.pathname.indexOf("/icons/") === 0 ||
    url.pathname === "/manifest.json" ||
    /^\/(icon|apple-icon|favicon)/.test(url.pathname)
  ) {
    event.respondWith(staleWhileRevalidate(event));
  }
});
`;
