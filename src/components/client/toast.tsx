"use client";

import { useSyncExternalStore } from "react";
import { CheckCircle2, Info, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

type Tone = "success" | "error" | "info";
interface ToastItem {
  id: number;
  message: string;
  tone: Tone;
}

let items: ToastItem[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const EMPTY: ToastItem[] = [];

export function toast(message: string, tone: Tone = "success") {
  const id = Date.now() + Math.random();
  items = [...items, { id, message, tone }].slice(-3);
  emit();
  setTimeout(() => {
    items = items.filter((i) => i.id !== id);
    emit();
  }, 4800);
}

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
    () => EMPTY,
  );
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-4 md:bottom-6">
      {list.map((item) => {
        const Icon = item.tone === "success" ? CheckCircle2 : item.tone === "error" ? XCircle : Info;
        return (
          <div
            key={item.id}
            role={item.tone === "error" ? "alert" : "status"}
            className={cn(
              "pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl border bg-ink-600 px-4 py-3 text-sm text-white shadow-lift",
              item.tone === "success" ? "border-positive/30" : item.tone === "error" ? "border-negative/35" : "border-informative/30",
            )}
          >
            <Icon aria-hidden className={cn("h-4 w-4 shrink-0", item.tone === "success" ? "text-positive" : item.tone === "error" ? "text-negative" : "text-informative")} />
            {item.message}
          </div>
        );
      })}
    </div>
  );
}
