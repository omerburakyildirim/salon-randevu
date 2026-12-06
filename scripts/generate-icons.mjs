// PWA ikonlarını tek bir SVG kaynağından üretir:  node scripts/generate-icons.mjs
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";

const BG = "#0F0F11";
const GOLD = "#D4AF37";

/** scale: makas çiziminin tuvaldeki oranı (maskable için güvenli alan küçük tutulur) */
const svg = ({ rounded = true, scale = 0.56 } = {}) => {
  const size = 512;
  const g = (size * scale) / 24; // lucide 24x24 grid
  const offset = (size - 24 * g) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <radialGradient id="glow" cx="50%" cy="35%" r="75%">
      <stop offset="0%" stop-color="#1F1D19"/>
      <stop offset="100%" stop-color="${BG}"/>
    </radialGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F1D77A"/>
      <stop offset="55%" stop-color="${GOLD}"/>
      <stop offset="100%" stop-color="#A8862A"/>
    </linearGradient>
  </defs>
  <rect width="${size}" height="${size}" rx="${rounded ? 112 : 0}" fill="url(#glow)"/>
  <g transform="translate(${offset} ${offset}) scale(${g})" fill="none" stroke="url(#gold)"
     stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="6" cy="6" r="3"/>
    <path d="M8.12 8.12 12 12"/>
    <path d="M20 4 8.12 15.88"/>
    <circle cx="6" cy="18" r="3"/>
    <path d="M14.8 14.8 20 20"/>
  </g>
</svg>`;
};

await mkdir("public/icons", { recursive: true });
const render = (s, size, out) => sharp(Buffer.from(s)).resize(size, size).png().toFile(out);

await render(svg(), 192, "public/icons/icon-192.png");
await render(svg(), 512, "public/icons/icon-512.png");
await render(svg({ rounded: false, scale: 0.44 }), 512, "public/icons/maskable-512.png");
await render(svg({ rounded: false }), 180, "public/icons/apple-touch-icon.png");
await writeFile("src/app/icon.svg", svg());
console.log("İkonlar üretildi.");
