import type { Metadata } from "next";
import { AccountScreen } from "@/components/account/account-screen";
import { SalonGate } from "@/components/app/app-shell";

export const metadata: Metadata = { title: "Hesabım" };

export default function AccountPage() {
  return (
    <SalonGate>
      <AccountScreen />
    </SalonGate>
  );
}
