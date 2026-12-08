// supabase/schema.sql ile senkron tutulan elle yazılmış tipler.
// (İstenirse `npx supabase gen types typescript` çıktısıyla değiştirilebilir.)

export type AppointmentStatus = "scheduled" | "completed" | "cancelled";
/** admin > patron > staff (bkz. src/lib/roles.ts) */
export type ProfileRole = "admin" | "patron" | "staff";

type Table<Row, Required extends keyof Row> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Required>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Salon = { id: string; name: string; created_at: string };

export type Profile = {
  id: string;
  salon_id: string | null;
  full_name: string | null;
  /** Görünen ad / kullanıcı adı (admin/patron değiştirir; e-posta sabit) */
  display_name: string | null;
  role: ProfileRole;
  /** false → erişim kapatılmış (pasif eleman) */
  is_active: boolean;
  created_at: string;
};

export type Staff = {
  id: string;
  salon_id: string;
  name: string;
  color_hex: string;
  is_active: boolean;
  sort_order: number;
  /** Bağlı giriş hesabı (profiles.id); hesapsız personelde null */
  profile_id: string | null;
  created_at: string;
  /** Sunucu tetikleyicisi yazar; eşitlemede eski-veri kontrolü (supabase/updated-at.sql öncesi kayıtlarda yok) */
  updated_at?: string;
};

export type Service = {
  id: string;
  salon_id: string;
  name: string;
  default_duration_min: number;
  default_price: number;
  /** Hazır işlem butonlarının sırası (küçük önce) */
  sort_order: number;
  /** Pasif işlem yeni randevuda seçilemez; eski kayıtlar etkilenmez */
  is_active: boolean;
  created_at: string;
  /** Sunucu tetikleyicisi yazar; eşitlemede eski-veri kontrolü (supabase/updated-at.sql öncesi kayıtlarda yok) */
  updated_at?: string;
};

export type Customer = {
  id: string;
  salon_id: string;
  full_name: string;
  phone: string | null;
  notes: string | null;
  created_at: string;
  /** Sunucu tetikleyicisi yazar; eşitlemede eski-veri kontrolü (supabase/updated-at.sql öncesi kayıtlarda yok) */
  updated_at?: string;
};

export type Appointment = {
  id: string;
  salon_id: string;
  customer_id: string | null;
  staff_id: string | null;
  service_name: string | null;
  /** yyyy-MM-dd */
  appointment_date: string;
  /** HH:mm:ss */
  start_time: string;
  /** HH:mm:ss */
  end_time: string;
  deposit_amount: number;
  notes: string | null;
  status: AppointmentStatus;
  /** İMZA: randevuyu sisteme giren hesap (auth.users.id) — işlemi yapacak personel değil (o: staff_id). DB doldurur. */
  created_by_user_id: string | null;
  /** İMZA: kayıt anındaki görünen ad (snapshot; sonradan ad değişse de sabit kalır) */
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type Database = {
  public: {
    Tables: {
      salons: Table<Salon, "name">;
      profiles: Table<Profile, "id">;
      staff: Table<Staff, "name">;
      services: Table<Service, "name">;
      customers: Table<Customer, "full_name">;
      appointments: Table<Appointment, "appointment_date" | "start_time" | "end_time">;
    };
    Views: { [_ in never]: never };
    Functions: {
      current_salon_id: { Args: Record<string, never>; Returns: string | null };
      is_salon_admin: { Args: Record<string, never>; Returns: boolean };
      is_salon_manager: { Args: Record<string, never>; Returns: boolean };
      can_manage_profile: { Args: { p_profile_id: string }; Returns: boolean };
      find_appointment_conflicts: {
        Args: {
          p_staff_id: string;
          p_date: string;
          p_start: string;
          p_end: string;
          p_exclude_id?: string | null;
        };
        Returns: Appointment[];
      };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

/** Listelerde gösterim için müşterinin özet bilgisi */
export type CustomerLite = Pick<Customer, "id" | "full_name" | "phone">;

/** Takvimde gösterilen randevu: müşteri özeti eklenmiş hâli */
export type DayAppointment = Appointment & { customer: CustomerLite | null };
