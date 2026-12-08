/**
 * CSV üretimi ve indirme. Türkçe Excel uyumu: `;` ayırıcı, UTF-8 BOM, ondalıkta virgül.
 */
const SEP = ";";

function cell(value: string | number | null | undefined) {
  if (value === null || value === undefined) return "";
  let s = String(value);
  // Excel formül enjeksiyonuna karşı ("+90…" gibi telefonlar etkilenmez)
  if (/^[=@\t\r]/.test(s) || /^[+-](?![\d\s(])/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: (string | number | null | undefined)[][]) {
  const lines = [header, ...rows].map((r) => r.map(cell).join(SEP));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** 450.5 → "450,5" */
export const csvNumber = (n: number | string | null) => (n === null ? "" : String(n).replace(".", ","));

const isIOS = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Dosyayı indirir. iOS'ta (özellikle ana ekrana eklenmiş PWA'da) indirme bağlantısı güvenilir
 * çalışmadığından paylaşım sayfası açılır → "Dosyalar'a Kaydet".
 */
/** @returns false: kullanıcı paylaşım sayfasını kapattı (dosya kaydedilmedi) */
export async function downloadFile(filename: string, content: string, type = "text/csv;charset=utf-8"): Promise<boolean> {
  const blob = new Blob([content], { type });
  if (isIOS()) {
    const file = new File([blob], filename, { type });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return true;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return false;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
