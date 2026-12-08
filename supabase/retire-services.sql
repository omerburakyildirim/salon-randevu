-- =====================================================================
--  Hazır listeden çıkarılan işlemleri gizle — Supabase Dashboard > SQL Editor'da bir kez çalıştırın.
--  Silmez, PASİF yapar: randevu formunda görünmezler; eski randevulardaki adlar aynen kalır.
--  Geri açmak için: Yönetim → İşlemler → işlem → "Randevu formunda göster".
--  (Önce supabase/columns.sql çalıştırılmış olmalı: is_active kolonu.)
-- =====================================================================

update public.services
   set is_active = false
 where is_active
   and lower(trim(name)) in ('brezilya fönü', 'manikür', 'pedikür', 'kaş / bıyık');

notify pgrst, 'reload schema';

-- Kontrol:
-- select name, is_active from public.services order by sort_order, name;
