-- =====================================================================
--  customers / services / staff için updated_at + otomatik güncelleme tetikleyicisi
--  Supabase Dashboard > SQL Editor'da çalıştırın. Idempotent (tekrar çalıştırmak güvenli), veri silmez.
--
--  Neden: istemci eşitlemesi (src/lib/local/sync-engine.ts) güncelleme/silmeyi
--  "updated_at = bildiğim son sürüm" koşuluyla gönderir. Başka bir cihaz kaydı arada değiştirdiyse
--  yazma sessizce üzerine yazmaz; Eşitleme ekranında "eski veri" çakışması olarak gösterilir.
--  Bu SQL çalıştırılmadan önce bu üç tabloda son yazan kazanır (uygulama yine çalışır).
-- =====================================================================

-- 1) Ortak tetikleyici fonksiyonu (appointments da kullanır)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 2) Kolonlar (mevcut satırlar şimdiki zamanı alır)
alter table public.customers add column if not exists updated_at timestamptz not null default now();
alter table public.services  add column if not exists updated_at timestamptz not null default now();
alter table public.staff     add column if not exists updated_at timestamptz not null default now();

-- 3) Her UPDATE'te updated_at = now()
drop trigger if exists customers_set_updated_at on public.customers;
create trigger customers_set_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

drop trigger if exists services_set_updated_at on public.services;
create trigger services_set_updated_at
  before update on public.services
  for each row execute function public.set_updated_at();

drop trigger if exists staff_set_updated_at on public.staff;
create trigger staff_set_updated_at
  before update on public.staff
  for each row execute function public.set_updated_at();

-- 4) API şema önbelleğini yenile (yeni kolon hemen görünsün)
notify pgrst, 'reload schema';

-- Kontrol (üç satır, her birinde updated_at görünmeli):
-- select table_name, column_name from information_schema.columns
--  where table_schema = 'public' and column_name = 'updated_at'
--    and table_name in ('customers', 'services', 'staff');
