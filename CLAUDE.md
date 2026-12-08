@AGENTS.md

# Salon Randevu — Proje Kuralları

Bir kuaför salonu için birden fazla telefondan (iOS + Android) aynı anda kullanılan, verileri anlık senkronize olan,
native mobil uygulama hissi veren **Randevu Yönetim PWA'sı**.

## 1. Teknoloji Yığını (kesin kurallar)
- **Framework:** Next.js (App Router, v16 — `middleware` yerine `src/proxy.ts`) + TypeScript
- **Stil & Bileşenler:** Tailwind CSS v4 + shadcn/ui (base-ui tabanlı, `src/components/ui`) + Lucide React ikonları
- **Tarih:** date-fns, `tr` locale, hafta **Pazartesi** başlar (`weekStartsOn: 1`), **24 saat** formatı (`HH:mm`)
- **Veritabanı / Auth / Canlı senkron:** Supabase (PostgreSQL + Auth + Realtime `postgres_changes`)
- **PWA (Local-First):** `public/manifest.json`, sürümlü Service Worker (`/sw.js`), IndexedDB + outbox eşitleme,
  iOS/Android ana ekrana ekleme meta etiketleri, `safe-area-inset` boşlukları. İnternet haftalarca yoksa da tüm günlük
  işler çalışır; bağlantı gelince eşitlenir.

## 2. Arayüz & Tasarım Dili
Sıradan web sitesi / sıkışık Google Takvim gibi **görünmemeli**; App Store'dan indirilmiş lüks bir mobil uygulama hissi vermeli.
- **Tema (CSS değişkenleri, `src/app/globals.css`):** zemin `#0F0F11`, kart `#1A1A1F`, kenarlık `#2A2A32`,
  vurgu altın/şampanya `#D4AF37`, yüksek kontrastlı tipografi. Aydınlık tema `.light` sınıfıyla değişkenler üzerinden açılabilir.
- **Mobil ergonomi:** tek elle başparmak kullanımı; birincil aksiyonlar ekranın alt kısmında, dokunma alanları ≥ 44px.
- **iOS zoom yok:** tüm form alanları en az `16px` (`text-base`). Bunu asla `md:text-sm` vb. ile küçültme.
- **Üst tarih şeridi:** yatay kaydırılabilir günler. "Ay / Yıl" başlığına dokununca **Ay & Yıl seçici** açılır;
  2027, 2028 gibi uzak tarihlere tek hamlede gidilir, oralara sınırsız randevu eklenebilir.
- **Personel filtresi:** yatay kaydırılabilir hap butonlar ("Tümü" + her personel); her personelin kendi `color_hex` rengi.
- **Hızlı kayıt:** sağ altta sabit `+` (FAB) → alttan kayan Drawer/Sheet form; yeni sayfaya gitmeden ~5 sn'de randevu.
- **Alt navigasyon (4 sekme):** `Takvim` · `Ara / Uzak` · `Müşteriler` · `Yönetim`
  (Yönetim: personel ekle/renk seç, işlem türleri/süreleri, tek tıkla CSV yedek, çıkış).
- **Çalışma saatleri: 08:00 – 20:00 (12 saat).** Takvim günü bu aralıkta 30 dk'lık dikey satırlar olarak
  çizilir (son satır 19:30, altında 20:00 "Gün sonu"); randevu formundaki saat ızgarası 08–19 başlangıç saatlerini
  gösterir (6 sütun × 2 satır, yatay kaydırma yok). Sabitler: `WORK_START_MIN` / `WORK_END_MIN` (`src/lib/time.ts`) —
  aralık yalnızca buradan değiştirilir. Aralık dışındaki mevcut randevular gizlenmez (görünüm onları kapsayacak kadar
  genişler); 20:00'dan sonraki başlangıç engellenmez, sadece uyarı gösterilir.
- **Randevu = TEK başlangıç saati (süre / bitiş YOK).** Formda süre ±, bitiş saati, takvimde "devam ediyor" satırı
  yok; kart yalnızca başlangıç saatini (12:30) gösterir. `appointments.end_time` şemada zorunlu olduğundan
  `autoEndTime(start)` (= başlangıç + 30 dk, `src/lib/time.ts`) ile otomatik yazılır; arayüzde end_time KULLANMAYIN.
- **Boş saate dokunma:** takvimde boş satıra veya saat etiketine dokununca randevu formu o saat seçili açılır.
- **Masaüstü:** ortalanmış mobil/tablet görünümü veya geniş ekranda personel sütunlu takvim.

## 3. Veritabanı (Supabase, multi-tenant)
Şema: `supabase/schema.sql` (tek kaynak). Her tablo `salon_id` ile ilişkili (ileride başka salonlar, boya formülü, kasa modülleri).
- `salons` (id, name, created_at)
- `profiles` (id → auth.users, salon_id, full_name, role)
- `staff` (id, salon_id, name, color_hex, is_active)
- `services` (id, salon_id, name, default_duration_min, default_price, sort_order, is_active) — randevu formundaki
  hazır işlem butonları; temel kuaför işlemleri `supabase/seed-services.sql` (istemcide `DEFAULT_SERVICES`).
- `customers` (id, salon_id, full_name, phone, notes, created_at)
- `appointments` (id, salon_id, customer_id, staff_id, service_name, appointment_date, start_time, end_time,
  deposit_amount, notes, status [scheduled/completed/cancelled], created_at, updated_at)

### Kritik iş kuralları
1. **Realtime:** A telefonunda ekle/düzenle/sil → B telefonu sayfa yenilemeden anında güncellenir (`postgres_changes`).
2. **Çakışma kontrolü:** aynı personele aynı tarih + AYNI başlangıç saatinde randevu yazılırsa net uyarı (`sameStartTime`);
   "Yine de kaydet" seçeneği sunulur (DB seviyesinde engellenmez).
3. **RLS:** tüm tablolarda aktif; yalnızca giriş yapmış ve aynı `salon_id`'ye bağlı kullanıcılar kendi salon verisini okur/yazar
   (`public.current_salon_id()` yardımcı fonksiyonu).
4. **Hızlı müşteri seçimi:** ad yazarken mevcut müşteriler önerilir; yoksa tek tıkla yeni müşteri olarak kaydedilir.

## 4. Çalışma Disiplini
Fazlar halinde ilerle. Her faz sonunda `npm run build` hatasız geçmeli, kısa özet verilmeli ve
**kullanıcı onayı olmadan sonraki faza geçilmemeli.**
- **Faz 1:** Next.js + Tailwind + shadcn/ui + PWA kurulumu, Supabase istemci yapısı, `supabase/schema.sql`
  (tablolar + RLS + Realtime), mobil Giriş ekranı.
- **Faz 2:** Uygulama iskeleti (alt navigasyon, tema, tarih şeridi, Ay/Yıl seçici, personel filtreleri), Yönetim'den personel/işlem ekleme.
- **Faz 3:** Bottom Sheet randevu ekle/düzenle formu, çakışma uyarısı, Realtime senkronizasyon.
  - **Randevu formu odağı:** *hangi saatte, kim (müşteri), hangi işlem için* gelecek. Form bu üçlüyü en hızlı şekilde aldırmalı.
  - **Müşteri adı ve telefon** formda doğrudan, kolayca girilebilir olmalı (ad yazarken öneri; telefon `inputMode="tel"`).
    Listede olmayan müşteri, kayıt sırasında otomatik/tek dokunuşla oluşturulur; ayrı bir "müşteri ekle" adımı yok.
  - **Personel seçimi zorunlu DEĞİL** (`appointments.staff_id` boş olabilir). Personelsiz randevular takvimde
    "Atanmamış" olarak görünür ve "Tümü" filtresinde listelenir. Çakışma kontrolü yalnızca personel seçiliyse yapılır.
  - Zorunlu: tarih + başlangıç saati + müşteri adı + **en az bir işlem**. İşlemler serbest metin DEĞİL, çoklu seçilen
    hazır işlem butonlarıdır (`ServicePicker`, yalnızca ad — süre etiketi yok). Süre yalnızca üstteki saat
    seçiciden değişir (işlem seçimi süreyi değiştirmez). Kartta işlemler ayrı rozetlerdir (`AppointmentCard`).
  - **Çoklu işlem saklama:** `appointments.service_name` = adlar `" + "` ile birleşik ("Kesim + Keratin Bakım + Fön").
    Yalnızca `src/lib/services.ts` (`joinServiceNames` / `splitServiceNames` / `formatServiceNames`) kullanın;
    işlem adı "+" içeremez. Eski tek/serbest metinli kayıtlar düzenlemede "Listede yok" butonu olarak korunur.
- **Faz 4:** `Ara / Uzak` sekmesi, `Müşteriler` geçmişi, CSV yedek, skeleton / boş durum / toast cilaları.

## Kod Yapısı & Kurallar
- `src/lib/supabase/client.ts` (tarayıcı), `server.ts` (Server Component / Action), `proxy.ts` (oturum yenileme) — `src/proxy.ts` korumalı rotalar.
- Uygulama sekmeleri `src/app/(app)/` route grubunda (`/`, `/ara`, `/musteriler`, `/yonetim`); `AppShell`
  (`src/components/app/`) `SalonProvider` (profil, salon, personel, işlemler + realtime) ve `CalendarProvider`
  (seçili gün, personel filtresi — sekme değişince korunur) sağlar. Bileşen içinden `useSalon()` / `useCalendar()`.
- "Bugün" için `useToday()` (`src/hooks/use-today.ts`) kullanın — **Türkiye saatine göre** (`salonTodayKey`,
  `Europe/Istanbul`), cihaz saat diliminden bağımsız; tarih anahtarları `yyyy-MM-dd` (`src/lib/dates.ts`).
- Marka adı tek yerde: `src/lib/brand.ts` (`APP_NAME` = "Erol Yıldırım Randevu Sistemi") + `public/manifest.json`.
- **Geçmiş randevu arşivi:** günü geçen randevular silinmez; varsayılan olarak takvim (tarih şeridi + Ay/Yıl
  seçici bugünden başlar), Ara / Uzak ve müşteri geçmişinde gizlenir. `useCalendar().showPast` / `minDate`;
  anahtar Yönetim → Arşiv (`ArchiveCard`, yalnızca admin/patron, cihaz başına localStorage). Yeni liste
  ekranlarında `minDate` filtresini uygulayın. CSV yedek her zaman tüm kayıtları içerir.
- Alt çekmeceler için `AppSheet` (`src/components/common/app-sheet.tsx`); formu her açılışta sıfırlamak için `key` artırın.
- Takvim günü: `DayTimeline` — 30 dk'lık **dikey** satırlar, yatay sütun yok; randevu yalnızca başladığı satırda,
  aynı saatteki randevular alt alta tam genişlik kart (birden fazlaysa saat etiketinin altında sayı). Saat etiketi / boş satır → o saate yeni randevu. Veri: `useDayAppointments` (IndexedDB'den, değişince
  kendiliğinden yeniden okunur).
- Randevu formu: `src/components/appointments/` (`AppointmentSheet`, `TimePicker` klavyesiz saat ızgarası,
  `CustomerFields` satır içi öneriler). Klavye: `AppSheet`, Base UI `Drawer.VirtualKeyboardProvider` kullanır; alt
  aksiyon alanı `--drawer-keyboard-inset` kadar yukarı itilir → "Kaydet" klavye açıkken de görünür. Formlarda
  açılır (absolute) öneri menüsü kullanmayın; öneriler akış içinde (inline) olsun.
- Randevu kartı tek yerde: `AppointmentCard` (`src/components/appointments/appointment-card.tsx`) — takvim, arama ve
  müşteri geçmişi aynı kartı kullanır. Randevulara müşteri özeti eklemek için `attachCustomers` (`src/lib/local/queries.ts`).
- Ara / Uzak: `src/components/search/` (ad/telefon/işlem/not + Yaklaşan/Geçmiş/Tümü/Tarih aralığı, güne göre gruplu,
  en fazla 200 sonuç). Müşteriler: `src/components/customers/` (harf gruplu liste, detay + geçmiş + "Randevu ver").
  Diğer sekmelerden takvime gitmek: `setSelectedDate(date)` + `router.push("/")`.
- **Local-First (kesin kural):** ekranlar Supabase'i doğrudan OKUMAZ/YAZMAZ. Hepsi `src/lib/local/` üzerinden:
  - `db.ts` IndexedDB (`appointments`, `customers`, `services`, `staff`, `profiles`, `outbox_queue`, `conflicts`, `meta`).
  - Okuma: `useLocalQuery(TABLES, key, fn)` (`src/hooks/use-local-query.ts`; `TABLES` modül düzeyinde sabit) +
    `queries.ts`. Yerel yazma / eşitleme / realtime / başka sekme değişince kendiliğinden yeniden okur.
  - Yazma: yalnızca `mutations.ts` (`saveAppointment`, `saveCustomer`, `deleteX`…): satır + outbox işlemi TEK IDB
    işleminde; yeni kayıtlar `newId()` (crypto.randomUUID) ile kalıcı UUID alır. `outbox.ts` kuyruğu birleştirir
    (insert+update → insert, insert+delete → hiç, update+update → ilk `base_updated_at` korunur).
  - `sync-engine.ts`: FIFO gönderim + exponential backoff; appointments / customers / services / staff
    (`VERSIONED_TABLES`) update/delete `updated_at = base` koşuluyla gider (değişmişse `stale` çakışma). updated_at'i
    sunucu tetikleyicisi yazar (`supabase/updated-at.sql`); istemci asla değiştirmez. Server Action'ın döndürdüğü satır
    `putServerRows` ile yazılır (bekleyen yerel düzenleme korunur, sürümü yeni satıra taşınır). Ret / çakışma kuyruğu kilitlemez → `conflicts` deposu, Eşitleme çekmecesinde
    çözülür (`SyncSheet`). Pull: tam çekim, bekleyen kayıtların yerel sürümü korunur. Realtime olayları IDB'ye yazılır.
  - RLS'in "0 satır" sessiz reddi motorda yakalanır (yeniden okunup `rejected`/`deleted`/`stale` olarak listelenir).
  - Yalnızca Server Action'lar (hesap aç, şifre, pasif/aktif, başkasının görünen adı) çevrimiçi gerekir: `runOnline()`.
  - Oturum: `session.ts` yerel görüntü (user_id, salon_id, role, display_name, email) — çevrimdışı açılış ve rol
    kontrolü bundan; Auth'a ulaşılamaması `/login`'e ATMAZ (proxy de çerez varsa geçirir). Yalnızca "Çıkış yap" siler
    (`deleteLocalDatabase`). Süresi dolan oturum: üst barda "Giriş yap" → `/login?reauth=1`, yerel veri korunur.
  - **Hesap değişimi:** her outbox işlemi ekleyen hesabı (`user_id`) taşır. Başka hesabın işlemi açık onay olmadan
    GÖNDERİLMEZ (`foreignPending` → Eşitleme: "bu hesabın imzasıyla gönder" / "sil"). Giriş ekranı, önceki hesabın
    bekleyen işi varken farklı hesapla girişi durdurur (önceki hesapla eşitle / yedek indir / onaylı sil).
  - Durum: `useSyncState()`; üst barda `SyncStatusBar` (PageHeader + takvim başlığı). JSON yedek: `LocalBackupCard`
    (Yönetim + Hesabım), `backup.ts` (v2: `exported_at`, `salon_id`, `exported_by`, `counts`). Geri yükleme:
    `inspectBackup` doğrular (bozuk / kesik / sayısı tutmayan dosya → net hata, hiçbir şey yazılmaz) → önizleme + onay →
    tek IDB işleminde birleştirir (önce/sonra sayıları). Son yedek zamanı `backup-reminder.ts` (localStorage);
    `BACKUP_REMINDER_DAYS` (5) geçince Yönetim/Hesabım/Eşitleme ekranında hatırlatma.
- **Service Worker:** `src/app/sw.js/route.ts` + `src/lib/pwa/sw-source.ts` (sürüm = `APP_BUILD`, `next.config.ts`
  üretir; sayfada `<meta name="app-build">`). Tüm rotalar + JS/CSS/font/ikon önbellekte; sayfalar önce önbellekten.
  Yeni deploy → yeni SW → eski önbellek silinir; `ServiceWorkerRegister` arka planda sessizce yeniler. Yeni rota
  eklerseniz `SW_ROUTES`'a ekleyin. `public/sw.js` YOK (rota işleyicisi servis eder).
- CSV yedek: `BackupCard` (Yönetim) + `src/lib/csv.ts` — `;` ayırıcı, UTF-8 BOM (Türkçe Excel), iOS'ta paylaşım sayfası.
  Yerel veritabanından alınır (internetsiz de).
- Tipler: `src/lib/database.types.ts` (şemayla senkron tut; şema değişirse ikisini birlikte güncelle).
- Ortam değişkenleri: `.env.local` → `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (örnek: `.env.example`).
  Sunucuya özel: `SUPABASE_SERVICE_ROLE_KEY` (yalnızca `src/lib/supabase/admin.ts` → Server Action; asla `NEXT_PUBLIC_` değil).
- **Roller — katı hiyerarşi `admin` > `patron` > `staff`** (kurallar tek yerde: `src/lib/roles.ts` + DB `can_manage_profile()`):
  - `admin`: en üst yetkili; tüm ayarlar ve kullanıcılar. **Hiç kimse** (patron dahil) admin hesabını silemez, pasif
    yapamaz, rolünü/şifresini değiştiremez. Rol değişikliği istemciden yapılamaz (profiles'ta yalnızca `full_name` güncellenir).
  - `patron`: ortak takvim + Personel / İşlemler / Yedek ekranları; ama **yalnızca `staff`** hesaplarını aktif/pasif yapar,
    şifresini değiştirir. Uygulamadan eklenen her yeni hesap **daima `staff`** olur (admin/patron oluşturulamaz).
  - `staff`: ortak takvimi tam kullanır; yönetim ayarları gizli (`useSalon().isManager`) ve RLS'te kapalı
    (`staff` / `services` yazma `is_salon_manager()`, `salons` güncelleme `is_salon_admin()`).
- **Güvenlik kuralları (kritik):**
  - RLS yetki tablosu `supabase/schema.sql` RLS bölümünün başında; `supabase/rls.sql` onun tek başına çalıştırılabilir
    kopyasıdır ve **üretilir**: schema.sql'i değiştirdikten sonra `npm run db:rls` (elle düzenleme).
  - `profiles`: istemci yalnızca `full_name` / `display_name` yazabilir (kolon yetkisi); herkes yalnızca KENDİ satırını
    (`profiles_update_self`, Hesabım → `DisplayNameForm`), admin/patron hiyerarşiyle başkalarını. `protect_profile_columns`
    tetikleyicisi istemciden gelen id/role/salon_id/is_active değişikliğini reddeder (service role muaf). RLS bölümü ilgili tablolardaki **tüm** politikaları silip yeniden kurar —
    izin verici politikalar VEYA ile birleştiği için artık politika bırakma. staff rolü salons/profiles/staff/services
    tablolarında yalnızca SELECT yapar; customers + appointments herkese açık (ortak takvim).
  - Supabase'de RLS'in engellediği UPDATE/DELETE **hata döndürmez, 0 satır etkiler**. Doğrudan Supabase yazması yapan
    her kod (eşitleme motoru, Server Action) `.select()` ile dönen satırı kontrol eder; asla "başarılı" varsayma.
  - `/yonetim` yalnızca admin/patron: alt menüde sekme gizli (staff'a `/hesap` "Hesabım" gösterilir), `src/lib/supabase/proxy.ts`
    sunucuda yönlendirir, `AdminScreen` istemcide de `/`'a gönderir. Asıl sınır RLS + Server Action'lardır.
- **Ortak takvim:** tüm aktif kullanıcılar müşteri ve randevuların tamamını görür, ekler, düzenler; herhangi bir aktif
  personel adına veya "Atanmamış".
- **Koltuk ≠ imza (asla karıştırma):** `appointments.staff_id` / `staff.name` = işlemi yapacak personel (takvim sütunu,
  renk). `appointments.created_by_user_id` + `created_by_name` = randevuyu sisteme giren hesap (imza). İmzayı DB
  tetikleyicisi yazar (istemci gönderemez/değiştiremez); `created_by_name`, o anki `profiles.display_name`'in kopyasıdır
  (snapshot) ve ad sonradan değişse de sabit kalır. İmza takvimde gösterilmez; yalnızca randevu detayının altında
  "Kaydı oluşturan: …" satırı. `profiles.display_name` (görünen ad) yalnızca `updateDisplayName` eylemiyle değişir
  (admin: admin olmayan herkes + kendisi; patron: staff + kendisi); giriş e-postası sabit kalır.
- Hesap oluşturma / Pasif-Aktif / şifre: `src/app/(app)/yonetim/actions.ts` (önce `requireManager()`, hesaplı hedefte
  `checkTarget()` hiyerarşisi, sonra service role; `email_confirm: true`). Pasif = `profiles.is_active=false` (RLS anında
  kapanır: `current_salon_id()` NULL) + Auth ban + `staff.is_active=false` (seçim listesinden gizlenir); randevular silinmez.
  Hesaplı personel silinmez, pasif yapılır. Herkese açık kayıt (sign-up) Supabase'de kapalı kalır.
- İlk hesap kurulumu (patron + personel, onaysız): `npm run seed:accounts` (`scripts/seed-accounts.mjs`, idempotent,
  admin hesabına dokunmaz; `--reset-passwords` ile şifreleri yeniler).
- `next.config.ts` içinde `cacheComponents: true` açık: sunucuda `cookies()` gibi dinamik API'ler `<Suspense>` içinde kullanılmalı.
  Uygulama ekranları ağırlıklı olarak istemci bileşenidir (realtime).
- Prerender sırasında `new Date()` / `Date.now()` render içinde okunamaz (build hatası): "bugün" değerini
  `useEffect` içinde state'e yazın veya bileşeni `<Suspense>` ile sarın.
- Arayüz metinleri **Türkçe**. Tarih gösterimi date-fns `tr` ile.
- Para birimi ₺ (`Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' })`).
