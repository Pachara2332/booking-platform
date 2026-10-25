"use client";

import { useState } from "react";
import { shareOrCopyBookingLink } from "@/lib/booking-link";

export function ShareBookingLink({ slug, shopName, ready }: { slug: string; shopName: string; ready: boolean }) {
  const [message, setMessage] = useState("");

  async function share() {
    const url = new URL(`/s/${encodeURIComponent(slug)}`, window.location.origin).toString();
    try {
      const result = await shareOrCopyBookingLink(shopName, url, {
        share: navigator.share ? (data) => navigator.share(data) : undefined,
        copy: (text) => navigator.clipboard.writeText(text),
      });
      setMessage(result === "shared" ? "แชร์ลิงก์แล้ว" : result === "copied" ? "คัดลอกลิงก์จองแล้ว" : "");
    } catch {
      setMessage("แชร์ไม่สำเร็จ เปิดหน้าร้านแล้วคัดลอกลิงก์จากแถบที่อยู่ได้เลย");
    }
  }

  return (
    <div className="grid gap-2 rounded-xl border border-brand/20 bg-brand-soft/20 p-4">
      <div>
        <p className="font-semibold">ส่งลิงก์ให้ลูกค้าจอง</p>
        <p className="text-sm text-zinc-600">แชร์ใน LINE หรือคัดลอกไปวางในโปรไฟล์ร้านได้</p>
      </div>
      <button type="button" disabled={!ready} onClick={share} className="min-h-12 w-fit rounded-xl bg-brand px-4 text-base font-semibold text-white disabled:cursor-not-allowed disabled:bg-zinc-300">
        {ready ? "แชร์ลิงก์จอง" : "ตั้งค่าร้านให้พร้อมก่อนแชร์"}
      </button>
      <p aria-live="polite" className="text-sm text-zinc-700">{message}</p>
    </div>
  );
}
