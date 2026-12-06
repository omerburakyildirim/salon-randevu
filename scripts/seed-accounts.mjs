// Tek seferlik hesap kurulumu: patron + personel hesaplarını e-posta onayı OLMADAN oluşturur/günceller,
// profiles (salon, rol, aktif) ve staff (takvim personeli) kayıtlarına bağlar.
//
//   npm run seed:accounts                     → eksik hesapları oluşturur (şifre: .env.local SEED_PASSWORD_*, yoksa rastgele)
//   npm run seed:accounts -- --reset-passwords → mevcut hesapların şifrelerini de yeniler
//
// Gerekli (.env.local): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// İsteğe bağlı: SEED_SALON_ID (birden fazla salon varsa)
//                SEED_PASSWORD_EROL, SEED_PASSWORD_PERSONEL1, SEED_PASSWORD_PERSONEL2 (şifreleri ASLA bu dosyaya yazmayın)
// Önkoşul: supabase/schema.sql güncel hâliyle çalıştırılmış olmalı (admin/patron/staff rolleri).
// Tekrar çalıştırmak güvenlidir (idempotent). Admin hesabına asla dokunmaz.

import { randomInt } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const ACCOUNTS = [
  { email: "erol@eysalon.app", role: "patron", name: "Erol", passwordEnv: "SEED_PASSWORD_EROL" },
  { email: "personel1@eysalon.app", role: "staff", name: "Personel 1", passwordEnv: "SEED_PASSWORD_PERSONEL1" },
  { email: "personel2@eysalon.app", role: "staff", name: "Personel 2", passwordEnv: "SEED_PASSWORD_PERSONEL2" },
];

const COLORS = ["#D4AF37", "#F87171", "#FB923C", "#A3E635", "#34D399", "#2DD4BF", "#38BDF8", "#818CF8", "#C084FC", "#F472B6"];

const resetPasswords = process.argv.includes("--reset-passwords");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

function die(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

if (!url || !key) die(".env.local içinde NEXT_PUBLIC_SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY tanımlı olmalı.");

const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

/** Okunaklı rastgele şifre (karışan karakterler yok): Ey-xxxx-xxxx-xx */
function generatePassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pick = (n) => Array.from({ length: n }, () => chars[randomInt(chars.length)]).join("");
  return `Ey-${pick(4)}-${pick(4)}-${pick(2)}`;
}

const fold = (s) => s.trim().toLocaleLowerCase("tr");

/** Hesabın şifresi .env.local'den (ör. SEED_PASSWORD_EROL); tanımlı değilse null → rastgele üretilir */
const envPassword = (acc) => process.env[acc.passwordEnv]?.trim() || null;

async function findSalonId() {
  if (process.env.SEED_SALON_ID) return process.env.SEED_SALON_ID.trim();
  const { data: admins, error } = await db.from("profiles").select("id, salon_id").eq("role", "admin");
  if (error) die(`profiles okunamadı: ${error.message}`);
  const salons = [...new Set((admins ?? []).map((a) => a.salon_id).filter(Boolean))];
  if (salons.length === 0) {
    die("Admin hesabı bulunamadı. Önce supabase/schema.sql dosyasını SQL Editor'da yeniden çalıştırın (eski 'owner' → 'admin').");
  }
  if (salons.length > 1) die("Birden fazla salon var. SEED_SALON_ID ortam değişkeniyle salonu belirtin.");
  return salons[0];
}

async function findUserByEmail(email) {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) die(`Kullanıcılar listelenemedi: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 1000) return null;
  }
}

async function main() {
  const salonId = await findSalonId();
  console.log(`Salon: ${salonId}\n`);

  const { data: staffRows, error: staffErr } = await db.from("staff").select("*").eq("salon_id", salonId);
  if (staffErr) die(`staff okunamadı: ${staffErr.message}`);
  const usedColors = new Set(staffRows.map((s) => s.color_hex.toUpperCase()));
  let sortOrder = staffRows.reduce((m, s) => Math.max(m, s.sort_order), -1);

  const results = [];
  for (const acc of ACCOUNTS) {
    const email = acc.email.toLowerCase();
    let user = await findUserByEmail(email);
    let password = null;
    let created = false;

    if (user) {
      const { data: prof } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
      if (prof?.role === "admin") {
        results.push({ email, role: "admin", status: "ATLANDI (admin hesabına dokunulmaz)", password: "-" });
        continue;
      }
      if (resetPasswords) password = envPassword(acc) || generatePassword();
      const { error } = await db.auth.admin.updateUserById(user.id, {
        email_confirm: true,
        ban_duration: "none",
        app_metadata: { ...user.app_metadata, salon_id: salonId },
        ...(password ? { password } : {}),
      });
      if (error) die(`${email} güncellenemedi: ${error.message}`);
    } else {
      password = envPassword(acc) || generatePassword();
      const { data, error } = await db.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: acc.name },
        app_metadata: { salon_id: salonId },
      });
      if (error) die(`${email} oluşturulamadı: ${error.message}`);
      user = data.user;
      created = true;
    }

    // Profil: salon + rol + aktif
    const { data: existingProfile } = await db.from("profiles").select("full_name, display_name").eq("id", user.id).maybeSingle();
    const { error: profErr } = await db.from("profiles").upsert({
      id: user.id,
      salon_id: salonId,
      role: acc.role,
      is_active: true,
      full_name: existingProfile?.full_name || acc.name,
      display_name: existingProfile?.display_name || existingProfile?.full_name || acc.name,
    });
    if (profErr) die(`${email} profili yazılamadı: ${profErr.message}`);

    // Takvim personeli: zaten bağlıysa güncelle; yoksa aynı isimli hesapsız personele bağla; yoksa oluştur
    let staff = staffRows.find((s) => s.profile_id === user.id);
    if (!staff) staff = staffRows.find((s) => !s.profile_id && fold(s.name) === fold(acc.name));
    if (staff) {
      const { error } = await db.from("staff").update({ profile_id: user.id, is_active: true }).eq("id", staff.id);
      if (error) die(`${email} personel kaydına bağlanamadı: ${error.message}`);
      staff.profile_id = user.id;
    } else {
      const color = COLORS.find((c) => !usedColors.has(c)) ?? COLORS[0];
      usedColors.add(color);
      const { data, error } = await db
        .from("staff")
        .insert({ salon_id: salonId, name: acc.name, color_hex: color, profile_id: user.id, sort_order: ++sortOrder })
        .select()
        .single();
      if (error) die(`${email} personel kaydı oluşturulamadı: ${error.message}`);
      staffRows.push(data);
    }

    results.push({ email, role: acc.role, status: created ? "oluşturuldu" : "güncellendi", password: !password ? "(değişmedi)" : envPassword(acc) ? "(.env.local)" : password });
  }

  console.table(results);
  if (results.some((r) => r.password && !r.password.startsWith("(") && r.password !== "-")) {
    console.log("\nŞifreler yalnızca şimdi gösteriliyor; not alın ve kişilere iletin.");
    console.log("Sonradan Yönetim > Personel ekranından değiştirebilirsiniz.\n");
  }
}

main().catch((err) => die(err instanceof Error ? err.message : String(err)));
