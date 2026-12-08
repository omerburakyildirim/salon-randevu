-- =====================================================================
--  Erol Yıldırım Randevu Sistemi — Supabase şeması
--  Supabase Dashboard > SQL Editor'da tamamını çalıştırın.
--  Tekrar çalıştırılabilir (idempotent) şekilde yazılmıştır.
-- =====================================================================

create extension if not exists pg_trgm;   -- isim/telefon araması için

-- ---------------------------------------------------------------------
--  TABLOLAR
-- ---------------------------------------------------------------------

create table if not exists public.salons (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(trim(name)) > 0),
  created_at  timestamptz not null default now()
);

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  salon_id    uuid references public.salons (id) on delete set null,
  full_name   text,
  -- Görünen ad / kullanıcı adı: admin/patron Personel ekranından değiştirir (e-posta sabit kalır).
  -- Randevu imzası (created_by_name) bu adın o anki kopyasıdır.
  display_name text,
  role        text not null default 'staff' check (role in ('admin', 'patron', 'staff')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists profiles_salon_id_idx on public.profiles (salon_id);
-- Mevcut kurulumlar için (tekrar çalıştırılabilir)
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.profiles add column if not exists display_name text;
update public.profiles
   set display_name = nullif(trim(full_name), '')
 where display_name is null and nullif(trim(full_name), '') is not null;

-- Oturumdaki kullanıcının salonu. RLS politikalarında ve kolon varsayılanlarında kullanılır.
-- SECURITY DEFINER: profiles tablosunun kendi RLS'ine takılmadan (sonsuz döngü olmadan) okur.
-- Pasif (erişimi kapatılmış) kullanıcı için NULL döner → RLS tüm salon verisini anında kapatır.
create or replace function public.current_salon_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select salon_id from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.current_role_name()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

-- ---------------------------------------------------------------------
--  ROLLER — katı hiyerarşi: admin > patron > staff
--    admin  : sistemin en üst yetkilisi; tüm ayarlar ve tüm kullanıcılar. Hiç kimse (patron dahil)
--             admin hesabını silemez, pasif yapamaz, rolünü veya şifresini değiştiremez.
--    patron : ortak takvim + dükkan işleyişi; personel yönetimini görür ama YALNIZCA staff
--             rolündekileri ekler (otomatik staff), aktif/pasif yapar, şifresini değiştirir.
--    staff  : ortak takvimi tam kullanır; yönetim ayarları gizli ve RLS ile kapalı.
--  Rol değişikliği istemciden yapılamaz (profiles'ta istemci yalnızca full_name/display_name yazabilir, o da yalnızca
--  admin/patron); sadece SQL Editor veya service role ile.
-- ---------------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_role_check;
update public.profiles set role = 'admin' where role = 'owner';   -- eski 'owner' → 'admin'
alter table public.profiles
  add constraint profiles_role_check check (role in ('admin', 'patron', 'staff'));

-- En üst yetkili mi?
create or replace function public.is_salon_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_role_name() = 'admin', false)
$$;

-- Personel yönetimine erişebilir mi? (admin veya patron)
create or replace function public.is_salon_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_role_name() in ('admin', 'patron'), false)
$$;

-- Oturumdaki kullanıcı bu hesabı yönetebilir mi? (kendisi hariç)
--   admin  → aynı salondaki admin olmayan herkes
--   patron → aynı salondaki yalnızca staff
create or replace function public.can_manage_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles t
    where t.id = p_profile_id
      and t.id <> auth.uid()
      and t.salon_id = public.current_salon_id()
      and (
        (public.current_role_name() = 'admin'  and t.role <> 'admin') or
        (public.current_role_name() = 'patron' and t.role = 'staff')
      )
  )
$$;

create table if not exists public.staff (
  id          uuid primary key default gen_random_uuid(),
  salon_id    uuid not null default public.current_salon_id()
                references public.salons (id) on delete cascade,
  name        text not null check (char_length(trim(name)) > 0),
  color_hex   text not null default '#D4AF37' check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  -- Giriş hesabı (varsa). Hesapsız personel de olabilir (ör. telefonu olmayan çırak).
  profile_id  uuid unique references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists staff_salon_id_idx on public.staff (salon_id);
alter table public.staff add column if not exists profile_id uuid unique references public.profiles (id) on delete set null;

create table if not exists public.services (
  id                    uuid primary key default gen_random_uuid(),
  salon_id              uuid not null default public.current_salon_id()
                          references public.salons (id) on delete cascade,
  name                  text not null check (char_length(trim(name)) > 0),
  default_duration_min  integer not null default 30 check (default_duration_min > 0),
  default_price         numeric(10, 2) not null default 0 check (default_price >= 0),
  -- Randevu formundaki hazır işlem butonlarının sırası; pasif işlem yeni randevuda seçilemez
  sort_order            integer not null default 0,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index if not exists services_salon_id_idx on public.services (salon_id);
alter table public.services add column if not exists sort_order integer not null default 0;
alter table public.services add column if not exists is_active  boolean not null default true;
-- Randevuda birden fazla işlem appointments.service_name içinde " + " ile birleştirilir
-- ("Kesim + Keratin Bakım + Fön"); bu yüzden işlem adı "+" içeremez (istemci de denetler).
-- Hazır kuaför işlemleri: supabase/seed-services.sql (bir kez).

create table if not exists public.customers (
  id          uuid primary key default gen_random_uuid(),
  salon_id    uuid not null default public.current_salon_id()
                references public.salons (id) on delete cascade,
  full_name   text not null check (char_length(trim(full_name)) > 0),
  phone       text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists customers_salon_id_idx on public.customers (salon_id);
create index if not exists customers_name_trgm_idx  on public.customers using gin (full_name gin_trgm_ops);
create index if not exists customers_phone_trgm_idx on public.customers using gin (phone gin_trgm_ops);

create table if not exists public.appointments (
  id                uuid primary key default gen_random_uuid(),
  salon_id          uuid not null default public.current_salon_id()
                      references public.salons (id) on delete cascade,
  customer_id       uuid references public.customers (id) on delete set null,
  staff_id          uuid references public.staff (id) on delete set null,
  service_name      text,
  appointment_date  date not null,
  start_time        time not null,
  end_time          time not null,
  deposit_amount    numeric(10, 2) not null default 0 check (deposit_amount >= 0),
  notes             text,
  status            text not null default 'scheduled'
                      check (status in ('scheduled', 'completed', 'cancelled')),
  -- İMZA (audit): randevuyu sisteme giren hesap — "işlemi yapacak personel" (staff_id) ile karıştırmayın.
  -- Tetikleyici doldurur; istemci değiştiremez. created_by_name o anki görünen adın kopyasıdır (snapshot).
  created_by_user_id uuid references auth.users (id) on delete set null,
  created_by_name    text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint appointments_time_order check (end_time > start_time)
);
create index if not exists appointments_salon_date_idx  on public.appointments (salon_id, appointment_date);
create index if not exists appointments_staff_date_idx  on public.appointments (staff_id, appointment_date);
create index if not exists appointments_customer_idx    on public.appointments (customer_id);
-- Eski kurulumlar: created_by → created_by_user_id
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'appointments' and column_name = 'created_by')
     and not exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'appointments' and column_name = 'created_by_user_id') then
    alter table public.appointments rename column created_by to created_by_user_id;
  end if;
end;
$$;
alter table public.appointments add column if not exists created_by_user_id uuid references auth.users (id) on delete set null;
alter table public.appointments alter column created_by_user_id drop default;
alter table public.appointments add column if not exists created_by_name text;

-- ---------------------------------------------------------------------
--  TETİKLEYİCİLER
-- ---------------------------------------------------------------------

-- updated_at otomatik güncelleme
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists appointments_set_updated_at on public.appointments;
create trigger appointments_set_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

-- customers / services / staff: istemci eşitlemesi updated_at ile eski-veri (stale) kontrolü yapar
alter table public.customers add column if not exists updated_at timestamptz not null default now();
alter table public.services  add column if not exists updated_at timestamptz not null default now();
alter table public.staff     add column if not exists updated_at timestamptz not null default now();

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

-- Bir randevunun müşteri/personeli başka salona ait olamaz (çapraz kiracı sızıntısını önler)
create or replace function public.check_appointment_tenant()
returns trigger
language plpgsql
as $$
begin
  if new.customer_id is not null and not exists (
    select 1 from public.customers c where c.id = new.customer_id and c.salon_id = new.salon_id
  ) then
    raise exception 'Müşteri bu salona ait değil';
  end if;
  if new.staff_id is not null and not exists (
    select 1 from public.staff s where s.id = new.staff_id and s.salon_id = new.salon_id
  ) then
    raise exception 'Personel bu salona ait değil';
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_check_tenant on public.appointments;
create trigger appointments_check_tenant
  before insert or update on public.appointments
  for each row execute function public.check_appointment_tenant();

-- İmza: eklerken oturumdaki hesap + o anki görünen adı (snapshot). İstemcinin gönderdiği değer yok sayılır.
-- Güncellemede ikisi de korunur → görünen ad sonradan değişse de eski randevularda o günkü isim kalır.
create or replace function public.set_appointment_created_by()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by_user_id := auth.uid();
      select coalesce(
               nullif(trim(p.display_name), ''),
               nullif(trim(p.full_name), ''),
               split_part(u.email, '@', 1)
             )
        into new.created_by_name
        from auth.users u
        left join public.profiles p on p.id = u.id
       where u.id = auth.uid();
    end if;
  else
    new.created_by_user_id := old.created_by_user_id;
    new.created_by_name    := old.created_by_name;
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_set_created_by on public.appointments;
create trigger appointments_set_created_by
  before insert or update on public.appointments
  for each row execute function public.set_appointment_created_by();

-- Bu özellikten önceki randevular: imzası boş olanlara BİR KERELİK o anki görünen ad yazılır (sonra sabit kalır).
-- İmza ve updated_at tetikleyicileri bu toplu düzeltme için geçici olarak kapatılır.
alter table public.appointments disable trigger appointments_set_created_by;
alter table public.appointments disable trigger appointments_set_updated_at;
update public.appointments a
   set created_by_name = coalesce(nullif(trim(p.display_name), ''), nullif(trim(p.full_name), ''))
  from public.profiles p
 where a.created_by_name is null
   and a.created_by_user_id = p.id;
alter table public.appointments enable trigger appointments_set_updated_at;
alter table public.appointments enable trigger appointments_set_created_by;

-- Yeni auth kullanıcısı için otomatik profil.
-- salon_id YALNIZCA admin tarafından (Dashboard'da "user metadata" ile) verilirse bağlanır;
-- aksi halde profil salonsuz kalır ve RLS sayesinde hiçbir veriye erişemez.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, salon_id, full_name, display_name, role)
  values (
    new.id,
    nullif(new.raw_app_meta_data ->> 'salon_id', '')::uuid,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    'staff'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
--  YARDIMCI: Çakışma kontrolü (RLS'e tabi — SECURITY INVOKER)
--  Aynı personel + aynı gün + kesişen saat aralığındaki aktif randevuları döner.
-- ---------------------------------------------------------------------
create or replace function public.find_appointment_conflicts(
  p_staff_id   uuid,
  p_date       date,
  p_start      time,
  p_end        time,
  p_exclude_id uuid default null
)
returns setof public.appointments
language sql
stable
security invoker
set search_path = public
as $$
  select a.*
  from public.appointments a
  where a.staff_id = p_staff_id
    and a.appointment_date = p_date
    and a.status <> 'cancelled'
    and a.start_time < p_end
    and a.end_time   > p_start
    and (p_exclude_id is null or a.id <> p_exclude_id)
  order by a.start_time
$$;

-- ---------------------------------------------------------------------
--  ROW LEVEL SECURITY — sıkılaştırılmış (tekrar çalıştırılabilir)
--
--  Yetki tablosu (yalnızca AKTİF ve aynı salona bağlı kullanıcılar; pasif hesap hiçbir şey göremez):
--    tablo         SELECT        INSERT / UPDATE / DELETE
--    salons        herkes        UPDATE: admin + patron   (INSERT/DELETE: kimse — yalnızca SQL)
--    profiles      herkes        UPDATE: herkes KENDİ satırını; admin + patron ayrıca hiyerarşiyle diğerlerini.
--                                Yalnızca full_name/display_name — role/salon_id/is_active tetikleyiciyle kilitli
--                                (INSERT/DELETE: kimse — hesaplar sunucuda service role ile)
--    staff         herkes        admin + patron, hiyerarşiyle (patron admin'e dokunamaz);
--                                hesaplı personel silinmez, pasif yapılır
--    services      herkes        admin + patron
--    customers     herkes        herkes (ortak takvim)
--    appointments  herkes        herkes (ortak takvim)
--  staff rolü: salons/staff/services tablolarında YALNIZCA SELECT; profiles'ta yalnızca kendi görünen adı.
-- ---------------------------------------------------------------------

alter table public.salons       enable row level security;
alter table public.profiles     enable row level security;
alter table public.staff        enable row level security;
alter table public.services     enable row level security;
alter table public.customers    enable row level security;
alter table public.appointments enable row level security;

-- Bu tablolardaki TÜM mevcut politikaları kaldır. İzin verici (permissive) politikalar VEYA ile birleşir:
-- eskiden kalmış ya da panelden elle eklenmiş tek bir "herkese izin" politikası tüm kısıtları boşa çıkarırdı.
do $$
declare
  r record;
begin
  for r in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('salons', 'profiles', 'staff', 'services', 'customers', 'appointments')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end;
$$;

-- Tablo yetkileri: giriş yapmamış (anon) hiçbir şeye erişemez; profiles'ta istemci yalnızca iki kolonu yazabilir
revoke all on public.salons, public.profiles, public.staff, public.services, public.customers, public.appointments
  from anon;
revoke insert, update, delete on public.salons, public.profiles from authenticated;
grant select on public.salons, public.profiles to authenticated;
grant update (name) on public.salons to authenticated;
grant update (full_name, display_name) on public.profiles to authenticated;
grant select, insert, update, delete on public.staff, public.services, public.customers, public.appointments
  to authenticated;

-- salons ----------------------------------------------------------------
create policy "salons_select" on public.salons
  for select to authenticated
  using (id = public.current_salon_id());

create policy "salons_update_manager" on public.salons
  for update to authenticated
  using (id = public.current_salon_id() and public.is_salon_manager())
  with check (id = public.current_salon_id() and public.is_salon_manager());

-- profiles --------------------------------------------------------------
-- Kendi profili her zaman okunur (pasif hesabın "Hesabınız pasif" ekranı için); salondakiler yalnızca aktifken.
create policy "profiles_select" on public.profiles
  for select to authenticated
  using (id = auth.uid() or salon_id = public.current_salon_id());

-- admin/patron: kendisi + yönetebildiği hesaplar (can_manage_profile) → başka personelin görünen adı.
-- admin: admin olmayan herkes; patron: yalnızca staff. staff yalnızca kendi satırını (profiles_update_self).
create policy "profiles_update_manager" on public.profiles
  for update to authenticated
  using (
    public.is_salon_manager()
    and salon_id = public.current_salon_id()
    and (id = auth.uid() or public.can_manage_profile(id))
  )
  with check (
    public.is_salon_manager()
    and salon_id = public.current_salon_id()
    and (id = auth.uid() or public.can_manage_profile(id))
  );

-- Her aktif kullanıcı (staff dahil) KENDİ satırını günceller. Kolon yetkisi gereği yalnızca
-- full_name / display_name yazılabilir; role, salon_id, is_active ayrıca tetikleyiciyle kilitli.
create policy "profiles_update_self" on public.profiles
  for update to authenticated
  using (id = auth.uid() and salon_id = public.current_salon_id())
  with check (id = auth.uid() and salon_id = public.current_salon_id());

-- İkinci katman: istemciden gelen hiçbir güncelleme id / role / salon_id / is_active değiştiremez
-- (kolon yetkisi yanlışlıkla genişletilse bile kimse kendini admin/patron yapamaz).
-- Sunucu (service role) ve SQL Editor bu kontrolden muaftır.
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
as $$
declare
  from_client boolean := auth.uid() is not null and coalesce(auth.jwt() ->> 'role', '') <> 'service_role';
  raw_display text := new.display_name;
begin
  if from_client then
    if new.id is distinct from old.id
       or new.role is distinct from old.role
       or new.salon_id is distinct from old.salon_id
       or new.is_active is distinct from old.is_active
       or new.created_at is distinct from old.created_at then
      raise exception 'Rol, salon ve hesap durumu buradan değiştirilemez'
        using errcode = '42501';
    end if;
  end if;
  new.full_name    := nullif(trim(new.full_name), '');
  -- Tüm boşluk türleri (sekme, satır sonu…) tek boşluğa indirilir, baş/son boşluk atılır
  new.display_name := nullif(btrim(regexp_replace(new.display_name, '\s+', ' ', 'g')), '');
  -- Boş / yalnızca boşluktan oluşan görünen ad kimseden kabul edilmez (sunucu dahil — imza boş kalmasın)
  if raw_display is not null and raw_display is distinct from old.display_name and new.display_name is null then
    raise exception 'Görünen ad boş olamaz' using errcode = '23514';
  end if;
  -- İstemci mevcut görünen adı NULL yaparak da silemez
  if from_client and new.display_name is null and old.display_name is not null then
    raise exception 'Görünen ad boş olamaz' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_columns on public.profiles;
create trigger profiles_protect_columns
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- Görünen ad: boş / yalnızca boşluk olamaz (NULL = henüz atanmamış), en fazla 60 karakter
alter table public.profiles drop constraint if exists profiles_display_name_check;
alter table public.profiles
  add constraint profiles_display_name_check
  check (display_name is null or (char_length(display_name) between 1 and 60 and display_name ~ '\S')) not valid;

-- staff (takvim personeli) ----------------------------------------------
create policy "staff_select" on public.staff
  for select to authenticated
  using (salon_id = public.current_salon_id());

create policy "staff_insert_manager" on public.staff
  for insert to authenticated
  with check (
    salon_id = public.current_salon_id()
    and public.is_salon_manager()
    and (profile_id is null or public.can_manage_profile(profile_id))
  );

create policy "staff_update_manager" on public.staff
  for update to authenticated
  using (
    salon_id = public.current_salon_id()
    and public.is_salon_manager()
    and (profile_id is null or profile_id = auth.uid() or public.can_manage_profile(profile_id))
  )
  with check (
    salon_id = public.current_salon_id()
    and public.is_salon_manager()
    and (profile_id is null or profile_id = auth.uid() or public.can_manage_profile(profile_id))
  );

create policy "staff_delete_manager" on public.staff
  for delete to authenticated
  using (salon_id = public.current_salon_id() and public.is_salon_manager() and profile_id is null);

-- services (işlem türleri) ----------------------------------------------
create policy "services_select" on public.services
  for select to authenticated
  using (salon_id = public.current_salon_id());

create policy "services_insert_manager" on public.services
  for insert to authenticated
  with check (salon_id = public.current_salon_id() and public.is_salon_manager());

create policy "services_update_manager" on public.services
  for update to authenticated
  using (salon_id = public.current_salon_id() and public.is_salon_manager())
  with check (salon_id = public.current_salon_id() and public.is_salon_manager());

create policy "services_delete_manager" on public.services
  for delete to authenticated
  using (salon_id = public.current_salon_id() and public.is_salon_manager());

-- customers + appointments: ortak takvim — salondaki tüm aktif kullanıcılar (admin, patron, staff) ----
create policy "customers_salon_all" on public.customers
  for all to authenticated
  using (salon_id = public.current_salon_id())
  with check (salon_id = public.current_salon_id());

create policy "appointments_salon_all" on public.appointments
  for all to authenticated
  using (salon_id = public.current_salon_id())
  with check (salon_id = public.current_salon_id());

-- ---------------------------------------------------------------------
--  REALTIME (postgres_changes)
-- ---------------------------------------------------------------------

-- DELETE olaylarında eski satırın tüm kolonları (salon_id dahil) gelsin
alter table public.appointments replica identity full;
alter table public.staff        replica identity full;
alter table public.services     replica identity full;
alter table public.customers    replica identity full;

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['appointments', 'staff', 'services', 'customers'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- Yeni kolonlar API'de hemen görünsün (PostgREST şema önbelleği)
notify pgrst, 'reload schema';

-- =====================================================================
--  İLK KURULUM (bir kez, elle)
-- ---------------------------------------------------------------------
--  1) Salonu oluşturun ve dönen id'yi not edin:
--       insert into public.salons (name) values ('Salonumun Adı') returning id;
--
--  2) Authentication > Providers > Email altında "Allow new users to sign up"
--     seçeneğini KAPATIN (herkese açık kayıt yok).
--
--  3) Admin hesabı (sizin hesabınız): Dashboard > Authentication > Users > "Add user"
--     ("Auto Confirm User" işaretli) ile oluşturup salona bağlayın:
--       update public.profiles p
--          set salon_id = '<SALON_ID>', role = 'admin', full_name = 'Ad Soyad'
--         from auth.users u
--        where u.id = p.id and u.email = 'admin@ornek.com';
--
--  4) Patron ve personel hesapları — e-posta onayı olmadan, tek komutla:
--       npm run seed:accounts          (scripts/seed-accounts.mjs, .env.local'deki
--                                       SUPABASE_SERVICE_ROLE_KEY ile çalışır)
--     Sonraki personeller uygulama içinden eklenir: Yönetim > Personel ekle.
-- =====================================================================
