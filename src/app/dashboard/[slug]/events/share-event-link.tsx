"use client";

import { useState, useSyncExternalStore } from "react";
import { shareOrCopyBookingLink } from "@/lib/booking-link";

const noop = () => () => {};

export function ShareEventLink({ path, title }: { path: string; title: string }) {
  const [message, setMessage] = useState("");
  const canShare = useSyncExternalStore(noop, () => typeof navigator.share === "function", () => false);
  const url = () => new URL(path, window.location.origin).toString();

  async function copy() {
    try {
      await navigator.clipboard.writeText(url());
      setMessage("คัดลอกแล้ว");
    } catch {
      setMessage("คัดลอกไม่สำเร็จ");
    }
  }

  async function share() {
    try {
      const result = await shareOrCopyBookingLink(title, url(), { share: (data) => navigator.share(data), copy: (text) => navigator.clipboard.writeText(text) });
      setMessage(result === "copied" ? "คัดลอกแล้ว" : "");
    } catch {
      setMessage("แชร์ไม่สำเร็จ");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      <button type="button" onClick={copy} className="inline-flex min-h-11 items-center rounded-xl border border-zinc-300 px-3 text-base font-medium">คัดลอกลิงก์งาน</button>
      {canShare && <button type="button" onClick={share} className="inline-flex min-h-11 items-center rounded-xl border border-zinc-300 px-3 text-base font-medium">แชร์</button>}
      <p aria-live="polite" className="text-sm text-zinc-700">{message}</p>
    </div>
  );
}
