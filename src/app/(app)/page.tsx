import type { Metadata } from "next";
import { SalonGate } from "@/components/app/app-shell";
import { CalendarScreen } from "@/components/calendar/calendar-screen";

export const metadata: Metadata = { title: "Takvim" };

export default function CalendarPage() {
  return (
    <SalonGate>
      <CalendarScreen />
    </SalonGate>
  );
}
