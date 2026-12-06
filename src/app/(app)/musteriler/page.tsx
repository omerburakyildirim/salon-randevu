import type { Metadata } from "next";
import { Users } from "lucide-react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";

export const metadata: Metadata = { title: "Müşteriler" };

// Faz 4: müşteri listesi ve randevu geçmişi
export default function CustomersPage() {
  return (
    <>
      <PageHeader title="Müşteriler" subtitle="Geçmiş ve gelecek randevular" />
      <div className="p-5">
        <EmptyState
          icon={Users}
          title="Müşteri listesi yakında"
          description="Müşterileriniz ve her birinin randevu geçmişi burada listelenecek."
        />
      </div>
    </>
  );
}
