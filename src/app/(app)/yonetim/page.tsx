import type { Metadata } from "next";
import { SalonGate } from "@/components/app/app-shell";
import { AdminScreen } from "@/components/admin/admin-screen";

export const metadata: Metadata = { title: "Yönetim" };

export default function AdminPage() {
  return (
    <SalonGate>
      <AdminScreen />
    </SalonGate>
  );
}
