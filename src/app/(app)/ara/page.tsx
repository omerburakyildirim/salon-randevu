import type { Metadata } from "next";
import { Search } from "lucide-react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";

export const metadata: Metadata = { title: "Ara / Uzak" };

// Faz 4: isim/telefon ve tarih aralığı araması
export default function SearchPage() {
  return (
    <>
      <PageHeader title="Ara / Uzak" subtitle="Müşteri, telefon veya ileri tarih" />
      <div className="p-5">
        <EmptyState
          icon={Search}
          title="Arama yakında"
          description="İsim, telefon veya tarih aralığıyla tüm randevuları buradan bulabileceksiniz."
        />
      </div>
    </>
  );
}
