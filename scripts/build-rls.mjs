// supabase/rls.sql'i supabase/schema.sql'den üretir (tek kaynak schema.sql).
//   npm run db:rls
// rls.sql: SQL Editor'da tek başına çalıştırılabilen güvenlik güncellemesi
// (önkoşul kolonlar + rol yardımcı fonksiyonları + RLS bölümü). Elle düzenlemeyin.

import { readFileSync, writeFileSync } from "node:fs";

const schema = readFileSync("supabase/schema.sql", "utf8").replace(/\r\n/g, "\n");
const lines = schema.split("\n");

const indexOf = (predicate, from = 0, label = "") => {
  const i = lines.findIndex((l, idx) => idx >= from && predicate(l));
  if (i === -1) throw new Error(`schema.sql içinde bulunamadı: ${label}`);
  return i;
};

// 1) Önkoşul kolonlar (profiles)
const prereqStart = indexOf((l) => l.startsWith("alter table public.profiles add column if not exists is_active"), 0, "is_active");
const prereqEnd = indexOf((l) => l.includes("where display_name is null"), prereqStart, "display_name backfill");
// 2) Rol yardımcıları: current_salon_id … can_manage_profile (staff tablosundan hemen önce biter)
const helpersStart = indexOf((l) => l.startsWith("-- Oturumdaki kullanıcının salonu"), 0, "current_salon_id");
const helpersEnd = indexOf((l) => l.startsWith("create table if not exists public.staff"), helpersStart, "staff tablosu");
// 3) RLS bölümü
const rlsStart = indexOf((l) => l.startsWith("--  ROW LEVEL SECURITY"), 0, "RLS başlığı") - 1;
const rlsEnd = indexOf((l) => l.startsWith("--  REALTIME"), rlsStart, "REALTIME başlığı") - 1;

const slice = (a, b) => lines.slice(a, b).join("\n").trimEnd();

const out = `-- =====================================================================
--  Erol Yıldırım Randevu Sistemi — GÜVENLİK (RLS) GÜNCELLEMESİ
--  Supabase Dashboard > SQL Editor'da TAMAMINI çalıştırın. Tekrar çalıştırılabilir (idempotent). Veri silmez.
--  BU DOSYA ÜRETİLİR: kaynak supabase/schema.sql → \`npm run db:rls\`. Elle düzenlemeyin.
-- =====================================================================

-- Önkoşul kolonlar (eski kurulumlar için)
${slice(prereqStart, prereqEnd + 1)}
alter table public.staff add column if not exists profile_id uuid unique references public.profiles (id) on delete set null;

${slice(helpersStart, helpersEnd)}

${slice(rlsStart, rlsEnd)}

-- =====================================================================
--  Kontrol (isteğe bağlı): kalan politikaları listeler
--    select tablename, policyname, cmd from pg_policies
--     where schemaname = 'public' order by tablename, policyname;
-- =====================================================================
`;

writeFileSync("supabase/rls.sql", out);
console.log(`supabase/rls.sql üretildi (${out.split("\n").length} satır, ${(out.match(/create policy/g) ?? []).length} politika)`);
