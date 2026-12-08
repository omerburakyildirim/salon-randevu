import { execSync } from "node:child_process";
import type { NextConfig } from "next";

/**
 * Derleme kimliği (Service Worker sürümü). Ana süreçte bir kez üretilir; derleme işçileri ortam
 * değişkenini devraldığı için yapılandırma yeniden yüklense de aynı değer kullanılır.
 */
function computeBuildId() {
  let sha = process.env.VERCEL_GIT_COMMIT_SHA ?? "";
  if (!sha) {
    try {
      sha = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    } catch {
      sha = "local";
    }
  }
  return `${sha.slice(0, 7)}-${Date.now().toString(36)}`;
}
process.env.NEXT_PUBLIC_APP_BUILD ??= computeBuildId();

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  env: {
    NEXT_PUBLIC_APP_BUILD: process.env.NEXT_PUBLIC_APP_BUILD,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
