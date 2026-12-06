import type { Metadata } from "next";
import { SalonGate } from "@/components/app/app-shell";
import { CustomersScreen } from "@/components/customers/customers-screen";

export const metadata: Metadata = { title: "Müşteriler" };

export default function CustomersPage() {
  return (
    <SalonGate>
      <CustomersScreen />
    </SalonGate>
  );
}
