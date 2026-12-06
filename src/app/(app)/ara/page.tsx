import type { Metadata } from "next";
import { SalonGate } from "@/components/app/app-shell";
import { SearchScreen } from "@/components/search/search-screen";

export const metadata: Metadata = { title: "Ara / Uzak" };

export default function SearchPage() {
  return (
    <SalonGate>
      <SearchScreen />
    </SalonGate>
  );
}
