"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Staff } from "@/lib/database.types";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string };

const NO_SERVICE_KEY =
  "Sunucuda SUPABASE_SERVICE_ROLE_KEY tanımlı değil. .env.local ve Vercel ortam değişkenlerine ekleyin.";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const MIN_PASSWORD = 6;
/** Supabase "ban" süresi: pratikte süresiz (100 yıl) */
const BAN_FOREVER = "876000h";

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Çağıran kullanıcı aktif bir salon sahibi/yöneticisi mi? (Her eylemin ilk adımı) */
async function requireAdmin() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return fail("Oturum bulunamadı. Yeniden giriş yapın.");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, salon_id, role, is_active")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (!profile?.salon_id || !profile.is_active) return fail("Bu işlem için yetkiniz yok.");
  if (profile.role !== "owner" && profile.role !== "admin") {
    return fail("Personel yönetimi yalnızca salon yöneticisine açıktır.");
  }
  return { ok: true as const, userId: auth.user.id, salonId: profile.salon_id, supabase };
}

function translateAuthError(message: string) {
  const m = message.toLowerCase();
  if (m.includes("already") && (m.includes("registered") || m.includes("exists"))) {
    return "Bu e-posta ile kayıtlı bir hesap zaten var.";
  }
  if (m.includes("password")) return `Şifre en az ${MIN_PASSWORD} karakter olmalı ve yeterince güçlü olmalı.`;
  if (m.includes("email")) return "E-posta adresi geçersiz.";
  return message;
}

/**
 * Yeni eleman: Auth kullanıcısı (e-posta onayı beklemeden aktif) + salona bağlı profil + takvim personeli.
 * `existingStaffId` verilirse hesapsız mevcut personele giriş hesabı bağlanır.
 */
export async function createStaffAccount(input: {
  fullName: string;
  email: string;
  password: string;
  color: string;
  existingStaffId?: string | null;
}): Promise<ActionResult<Staff>> {
  const ctx = await requireAdmin();
  if (!ctx.ok) return ctx;

  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const color = input.color.toUpperCase();
  if (!fullName) return fail("Ad soyad boş olamaz.");
  if (!EMAIL_RE.test(email)) return fail("Geçerli bir e-posta adresi girin.");
  if (input.password.length < MIN_PASSWORD) return fail(`Şifre en az ${MIN_PASSWORD} karakter olmalı.`);
  if (!COLOR_RE.test(color)) return fail("Geçersiz renk.");

  const admin = createAdminClient();
  if (!admin) return fail(NO_SERVICE_KEY);

  let existing: Staff | null = null;
  if (input.existingStaffId) {
    const { data } = await admin
      .from("staff")
      .select("*")
      .eq("id", input.existingStaffId)
      .eq("salon_id", ctx.salonId)
      .maybeSingle();
    if (!data) return fail("Personel bulunamadı.");
    if (data.profile_id) return fail("Bu personelin zaten bir giriş hesabı var.");
    existing = data;
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
    app_metadata: { salon_id: ctx.salonId },
  });
  if (createErr || !created.user) return fail(translateAuthError(createErr?.message ?? "Hesap oluşturulamadı."));
  const userId = created.user.id;

  const rollback = async (message: string) => {
    await admin.auth.admin.deleteUser(userId);
    return fail(message);
  };

  // Profil tetikleyiciyle oluşur; yine de salon/rol/aktiflik kesin olsun
  const { error: profileErr } = await admin
    .from("profiles")
    .upsert({ id: userId, salon_id: ctx.salonId, full_name: fullName, role: "staff", is_active: true });
  if (profileErr) return rollback(`Profil oluşturulamadı: ${profileErr.message}`);

  if (existing) {
    const { data, error } = await admin
      .from("staff")
      .update({ profile_id: userId, name: fullName, color_hex: color, is_active: true })
      .eq("id", existing.id)
      .select()
      .single();
    if (error) return rollback(`Personel güncellenemedi: ${error.message}`);
    return { ok: true, data };
  }

  const { data: last } = await admin
    .from("staff")
    .select("sort_order")
    .eq("salon_id", ctx.salonId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: staff, error: staffErr } = await admin
    .from("staff")
    .insert({
      salon_id: ctx.salonId,
      name: fullName,
      color_hex: color,
      profile_id: userId,
      sort_order: (last?.sort_order ?? -1) + 1,
    })
    .select()
    .single();
  if (staffErr) return rollback(`Personel eklenemedi: ${staffErr.message}`);
  return { ok: true, data: staff };
}

/**
 * Tek dokunuşla Pasif / Aktif. Pasif: girişi engellenir (Auth ban + RLS anında kapanır),
 * yeni randevuda seçilemez; geçmiş randevular olduğu gibi kalır.
 */
export async function setStaffActive(staffId: string, active: boolean): Promise<ActionResult<Staff>> {
  const ctx = await requireAdmin();
  if (!ctx.ok) return ctx;

  const { data: staff } = await ctx.supabase.from("staff").select("*").eq("id", staffId).maybeSingle();
  if (!staff) return fail("Personel bulunamadı.");

  if (staff.profile_id) {
    if (staff.profile_id === ctx.userId) return fail("Kendi hesabınızı pasif yapamazsınız.");
    const admin = createAdminClient();
    if (!admin) return fail(NO_SERVICE_KEY);

    const { data: target } = await admin.from("profiles").select("role").eq("id", staff.profile_id).maybeSingle();
    if (target?.role === "owner") return fail("Salon sahibinin hesabı pasif yapılamaz.");

    // Önce veri erişimi (RLS) — sonra oturum yenileme / giriş
    const { error: profileErr } = await admin
      .from("profiles")
      .update({ is_active: active })
      .eq("id", staff.profile_id);
    if (profileErr) return fail(profileErr.message);

    const { error: banErr } = await admin.auth.admin.updateUserById(staff.profile_id, {
      ban_duration: active ? "none" : BAN_FOREVER,
    });
    if (banErr) {
      await admin.from("profiles").update({ is_active: !active }).eq("id", staff.profile_id);
      return fail(banErr.message);
    }
  }

  const { data, error } = await ctx.supabase
    .from("staff")
    .update({ is_active: active })
    .eq("id", staffId)
    .select()
    .single();
  if (error) return fail(error.message);
  return { ok: true, data };
}

/** Elemanın şifresini yönetici değiştirir. */
export async function updateStaffPassword(staffId: string, password: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!ctx.ok) return ctx;
  if (password.length < MIN_PASSWORD) return fail(`Şifre en az ${MIN_PASSWORD} karakter olmalı.`);

  const { data: staff } = await ctx.supabase.from("staff").select("profile_id").eq("id", staffId).maybeSingle();
  if (!staff?.profile_id) return fail("Bu personelin giriş hesabı yok.");

  const admin = createAdminClient();
  if (!admin) return fail(NO_SERVICE_KEY);
  const { error } = await admin.auth.admin.updateUserById(staff.profile_id, { password });
  if (error) return fail(translateAuthError(error.message));
  return { ok: true, data: null };
}

/** Personel çekmecesinde gösterilecek hesap bilgisi (e-posta yalnızca Auth'ta tutulur). */
export async function getStaffAccount(
  staffId: string,
): Promise<ActionResult<{ email: string | null; lastSignInAt: string | null } | null>> {
  const ctx = await requireAdmin();
  if (!ctx.ok) return ctx;

  const { data: staff } = await ctx.supabase.from("staff").select("profile_id").eq("id", staffId).maybeSingle();
  if (!staff?.profile_id) return { ok: true, data: null };

  const admin = createAdminClient();
  if (!admin) return fail(NO_SERVICE_KEY);
  const { data, error } = await admin.auth.admin.getUserById(staff.profile_id);
  if (error) return fail(error.message);
  return { ok: true, data: { email: data.user.email ?? null, lastSignInAt: data.user.last_sign_in_at ?? null } };
}
