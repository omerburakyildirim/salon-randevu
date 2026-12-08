"use client";

import type { StoreName } from "./db";

/**
 * Yerel veri değişiklik yayını. Bir tablo değişince (yerel yazma, eşitleme, realtime) dinleyiciler
 * yeniden okur. Aynı cihazdaki diğer sekmeler BroadcastChannel ile haberdar edilir.
 */
type Listener = (tables: ReadonlySet<StoreName>) => void;

const listeners = new Set<Listener>();
let pending = new Set<StoreName>();
let scheduled = false;
let channel: BroadcastChannel | null = null;

function getChannel() {
  if (channel || typeof BroadcastChannel === "undefined") return channel;
  channel = new BroadcastChannel("salon-randevu-local");
  channel.onmessage = (e: MessageEvent<StoreName[]>) => {
    if (Array.isArray(e.data)) deliver(new Set(e.data));
  };
  return channel;
}

function deliver(tables: ReadonlySet<StoreName>) {
  for (const l of [...listeners]) {
    try {
      l(tables);
    } catch (err) {
      console.error(err);
    }
  }
}

/** Değişen tabloları bildirir (aynı mikro görevdeki çağrılar birleşir) */
export function emitChange(tables: Iterable<StoreName>) {
  for (const t of tables) pending.add(t);
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    const batch = pending;
    pending = new Set();
    deliver(batch);
    getChannel()?.postMessage([...batch]);
  });
}

export function onChange(listener: Listener) {
  getChannel();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
