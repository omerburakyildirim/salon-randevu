"use client";

import { useEffect, useRef, useState } from "react";
import { onChange } from "@/lib/local/bus";
import type { StoreName } from "@/lib/local/db";

/**
 * IndexedDB'den okur ve ilgili tablolar değişince (yerel yazma, eşitleme, realtime, başka sekme)
 * kendiliğinden yeniden okur. `key` değişince sorgu yeniden çalışır; `null` ise çalışmaz.
 * `tables` modül düzeyinde sabit bir dizi olmalı.
 *
 * Dönen `data`, yalnızca güncel `key` için okunmuşsa doludur (eski günün verisi yeni günde görünmez).
 */
export function useLocalQuery<T>(
  tables: readonly StoreName[],
  key: string | null,
  query: () => Promise<T>,
): { data: T | undefined; loading: boolean; error: Error | null } {
  const [result, setResult] = useState<{ key: string; data: T | undefined; error: Error | null } | null>(null);
  const queryRef = useRef(query);
  useEffect(() => {
    queryRef.current = query;
  });

  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    let running = false;
    let again = false;

    const run = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          try {
            const data = await queryRef.current();
            if (!cancelled) setResult({ key, data, error: null });
          } catch (err) {
            if (!cancelled) {
              setResult((prev) => ({
                key,
                data: prev?.key === key ? prev.data : undefined,
                error: err instanceof Error ? err : new Error(String(err)),
              }));
            }
          }
        } while (again && !cancelled);
      } finally {
        running = false;
      }
    };

    void run();
    const off = onChange((changed) => {
      if (tables.some((t) => changed.has(t))) void run();
    });
    return () => {
      cancelled = true;
      off();
    };
  }, [key, tables]);

  const current = result && result.key === key ? result : null;
  return {
    data: current?.data,
    loading: key !== null && (current === null || (current.data === undefined && !current.error)),
    error: current?.error ?? null,
  };
}
