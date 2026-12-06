"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Verilen tablolarda başka bir cihazdan gelen her değişiklikte (ve yeniden bağlanınca /
 * uygulama ön plana dönünce) `onChange` çağrılır. Kısa aralıklı olaylar tek çağrıda birleşir.
 * `tables` sabit bir dizi olmalı (modül düzeyinde tanımlayın).
 */
export function useLiveRefresh(
  name: string,
  tables: readonly string[],
  salonId: string | null,
  onChange: () => void,
) {
  const supabase = createClient();
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });

  useEffect(() => {
    if (!salonId) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => {
      clearTimeout(timer);
      timer = setTimeout(() => callback.current(), 300);
    };

    let channel = supabase.channel(`${name}:${salonId}`);
    for (const table of tables) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, fire);
    }
    let subscribedOnce = false;
    channel.subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      if (subscribedOnce) fire();
      subscribedOnce = true;
    });

    const onVisible = () => {
      if (document.visibilityState === "visible") fire();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [supabase, name, tables, salonId]);
}
