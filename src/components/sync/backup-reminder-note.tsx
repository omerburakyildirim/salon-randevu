"use client";

import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { BellRing } from "lucide-react";
import { BACKUP_REMINDER_DAYS, type BackupReminder } from "@/lib/local/backup-reminder";

/** Son yedek bilgisi; BACKUP_REMINDER_DAYS geçtiyse sade hatırlatma */
export function BackupReminderNote({ reminder }: { reminder: BackupReminder | null }) {
  if (!reminder) return null;
  if (!reminder.due) {
    return reminder.lastAt ? (
      <p className="px-2 text-xs text-muted-foreground">
        Son yerel yedek: {formatDistanceToNow(reminder.lastAt, { addSuffix: true, locale: tr })}
      </p>
    ) : null;
  }
  return (
    <p className="flex items-start gap-2 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-3 py-2.5 text-sm text-amber-200">
      <BellRing className="mt-0.5 size-4 shrink-0" />
      {reminder.lastAt
        ? `Son yerel yedek ${reminder.days} gün önce alındı. Yeni bir yedek almanız önerilir.`
        : `Bu cihazda henüz yerel yedek alınmadı (${BACKUP_REMINDER_DAYS}+ gün). Bir yedek almanız önerilir.`}
    </p>
  );
}
