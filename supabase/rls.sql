-- =====================================================================
--  Erol Yıldırım Randevu Sistemi — GÜVENLİK (RLS) GÜNCELLEMESİ
--  Supabase Dashboard > SQL Editor'da TAMAMINI çalıştırın. Tekrar çalıştırılabilir (idempotent). Veri silmez.
--  BU DOSYA ÜRETİLİR: kaynak supabase/schema.sql → `npm run db:rls`. Elle düzenlemeyin.
-- =====================================================================

-- Önkoşul kolonlar (eski kurulumlar için)
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.profiles add column if not exists display_name text;
update public.profiles
   set display_name = nullif(trim(full_name), '')
 where display_name is null and nullif(trim(full_name), '') is not null;
alter table public.staff add column if not exists profile_id uuid unique references public.profiles (id) on delete set null;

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

-- =====================================================================
--  Kontrol (isteğe bağlı): kalan politikaları listeler
--    select tablename, policyname, cmd from pg_policies
--     where schemaname = 'public' order by tablename, policyname;
-- =====================================================================
