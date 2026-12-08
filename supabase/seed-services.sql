-- =====================================================================
--  Hazır işlemler (çoklu seçim butonları) — Supabase Dashboard > SQL Editor'da bir kez çalıştırın.
--  1) services tablosuna sıra (sort_order) ve durum (is_active) kolonları
--  2) Her salona, adıyla bulunmayan temel kuaför işlemlerini ekler
--  Tekrar çalıştırmak güvenlidir: var olan (aynı adlı) işleme dokunmaz. Ancak sonradan SİLDİĞİNİZ
--  hazır işlemi geri ekler — silmek yerine Yönetim → İşlemler'den pasif yapın.
--  Kimlikler salon + ad'dan türetilir (istemcideki "Hazır işlemleri ekle" düğmesiyle aynı: defaultServiceId).
-- =====================================================================

alter table public.services add column if not exists sort_order integer not null default 0;
alter table public.services add column if not exists is_active  boolean not null default true;

with defaults (name, duration, ord) as (
  values
    ('Kesim',                30,  10),
    ('Fön',                  30,  20),
    ('Dip Boya',             60,  30),
    ('Komple Boya',          90,  40),
    ('Röfle',               120,  50),
    ('Ombre / Sombre',      150,  60),
    ('Keratin Bakım',       120,  70),
    ('Brezilya Fönü',       120,  80),
    ('Saç Bakımı',           30,  90),
    ('Maşa / Şekillendirme', 45, 100),
    ('Manikür',              45, 110),
    ('Pedikür',              60, 120),
    ('Kaş / Bıyık',          15, 130)
),
hashed as (
  select s.id as salon_id, d.name, d.duration, d.ord,
         sha256(convert_to('salon-randevu:service:' || s.id::text || ':' || lower(d.name), 'UTF8')) as h
  from public.salons s
  cross join defaults d
  where not exists (
    select 1 from public.services x
    where x.salon_id = s.id and lower(trim(x.name)) = lower(d.name)
  )
)
insert into public.services (id, salon_id, name, default_duration_min, default_price, sort_order, is_active)
select
  encode(
    set_byte(set_byte(substring(h from 1 for 16), 6, (get_byte(h, 6) & 15) | 64), 8, (get_byte(h, 8) & 63) | 128),
    'hex'
  )::uuid,
  salon_id, name, duration, 0, ord, true
from hashed
on conflict (id) do nothing;

-- API şema önbelleğini yenile (yeni kolonlar hemen görünsün)
notify pgrst, 'reload schema';

-- Kontrol:
-- select name, default_duration_min, sort_order, is_active from public.services order by sort_order, name;
