-- =====================================================================
--  Eksik kolon onarımı — Supabase Dashboard > SQL Editor'da çalıştırın.
--  Uygulamanın okuduğu/yazdığı TÜM kolonları (src/lib/database.types.ts) eski kurulumlara ekler.
--  Idempotent: kolon zaten varsa hiçbir şey yapmaz, tekrar çalıştırmak güvenlidir. Veri silmez.
--  Tam şema: supabase/schema.sql · Hazır işlemler: supabase/seed-services.sql
-- =====================================================================

-- profiles
alter table public.profiles     add column if not exists full_name          text;
alter table public.profiles     add column if not exists display_name       text;
alter table public.profiles     add column if not exists is_active          boolean not null default true;

-- staff
alter table public.staff        add column if not exists is_active          boolean not null default true;
alter table public.staff        add column if not exists sort_order         integer not null default 0;
alter table public.staff        add column if not exists profile_id         uuid unique references public.profiles (id) on delete set null;

-- services (randevu formundaki hazır işlem butonları: sıra + aktif/pasif)
alter table public.services     add column if not exists default_duration_min integer not null default 30;
alter table public.services     add column if not exists default_price      numeric(10, 2) not null default 0;
alter table public.services     add column if not exists sort_order         integer not null default 0;
alter table public.services     add column if not exists is_active          boolean not null default true;

-- customers
alter table public.customers    add column if not exists phone              text;
alter table public.customers    add column if not exists notes              text;

-- appointments
alter table public.appointments add column if not exists service_name       text;
alter table public.appointments add column if not exists deposit_amount     numeric(10, 2) not null default 0;
alter table public.appointments add column if not exists notes              text;
alter table public.appointments add column if not exists created_by_user_id uuid references auth.users (id) on delete set null;
alter table public.appointments add column if not exists created_by_name    text;
alter table public.appointments add column if not exists updated_at         timestamptz not null default now();

-- PostgREST (Supabase API) şema önbelleğini yenile: yoksa yeni kolonlar bir süre
-- "Could not find the '…' column of '…' in the schema cache" hatası vermeye devam edebilir.
notify pgrst, 'reload schema';

-- Kontrol (services'te sort_order ve is_active görünmeli):
-- select column_name, data_type from information_schema.columns
--  where table_schema = 'public' and table_name = 'services' order by ordinal_position;
