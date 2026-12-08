/**
 * Derleme kimliği: next.config.ts her `next build`'de üretir (git commit + zaman). Service Worker sürümü,
 * sayfadaki `<meta name="app-build">` ve istemci aynı değeri görür → SW yalnızca kendi sürümünün
 * sayfalarını önbelleğe alır, yeni deploy'da eski önbelleği temizler.
 */
export const APP_BUILD = process.env.NEXT_PUBLIC_APP_BUILD || "dev";
