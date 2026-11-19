"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ticketCodeFromScan } from "@/lib/ticket-scan";

type Controls = { stop: () => void };

export function TicketScanner({ slug }: { slug: string }) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<Controls | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    if (!open || !video.current) return;
    let cancelled = false;
    (async () => {
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader();
        const started = await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } }, audio: false }, video.current!, (result) => {
          if (!result) return;
          const code = ticketCodeFromScan(result.getText());
          if (!code) {
            setMessage("QR นี้ไม่ใช่ตั๋วเข้างาน");
            return;
          }
          controls.current?.stop();
          controls.current = null;
          setOpen(false);
          navigator.vibrate?.(80);
          router.push(`/dashboard/${slug}/check-in?code=${code}`);
        });
        if (cancelled) started.stop();
        else controls.current = started;
      } catch {
        setMessage("เปิดกล้องไม่ได้ อนุญาตให้ใช้กล้องในเบราว์เซอร์ หรือพิมพ์รหัสตั๋วแทน");
        setOpen(false);
      }
    })();
    return () => {
      cancelled = true;
      controls.current?.stop();
      controls.current = null;
    };
  }, [open, router, slug]);

  return (
    <div className="grid gap-2">
      {open ? (
        <div className="grid gap-2">
          <div className="relative overflow-hidden rounded-2xl bg-black">
            <video ref={video} muted playsInline className="aspect-square w-full object-cover" aria-label="ภาพจากกล้องสำหรับสแกน QR ตั๋ว" />
            <span className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/80" aria-hidden="true" />
          </div>
          <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-xl border border-zinc-300 bg-white px-4 font-semibold">ปิดกล้อง</button>
        </div>
      ) : (
        <button type="button" onClick={() => { setMessage(undefined); setOpen(true); }} className="min-h-14 rounded-xl bg-brand px-5 text-lg font-bold text-white">เปิดกล้องสแกนตั๋ว</button>
      )}
      {message && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{message}</p>}
    </div>
  );
}
