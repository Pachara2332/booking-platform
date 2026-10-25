"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { formatBaht } from "@/lib/money";
import { startPayment, submitSlip, type PaymentInfo } from "./pay-actions";

async function shrink(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/heic") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

function useCountdown(until: string | null) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!until) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [until]);
  if (!until || now === null) return null;
  return Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
}

export function PaymentPanel({
  slug,
  kind,
  refId,
  title,
  onPaid,
}: {
  slug: string;
  kind: "booking" | "order";
  refId: string;
  title: string;
  onPaid: () => void;
}) {
  const [info, setInfo] = useState<PaymentInfo | null>(null);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<{ message: string; attemptsLeft: number }>();
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const left = useCountdown(info?.holdExpiresAt ?? null);

  useEffect(() => {
    let live = true;
    startPayment(slug, kind, refId).then((r) => {
      if (!live) return;
      if (r.ok) setInfo(r.data);
      else setError(r.message);
    });
    return () => {
      live = false;
    };
  }, [slug, kind, refId]);

  function upload(file: File | undefined) {
    if (!file || !info) return;
    setResult(undefined);
    start(async () => {
      const small = await shrink(file);
      const fd = new FormData();
      fd.set("slip", small);
      const r = await submitSlip(slug, info.paymentId, fd);
      if (r.ok) {
        onPaid();
        return;
      }
      setResult({ message: r.message, attemptsLeft: r.attemptsLeft });
      if (input.current) input.current.value = "";
    });
  }

  if (error) return <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">{error}</p>;
  if (!info) return <p className="rounded-2xl bg-white p-4 text-base text-zinc-500 shadow-sm">กำลังเตรียม QR…</p>;
  const expired = left === 0;

  return (
    <section className="grid gap-4 rounded-2xl bg-white p-4 text-center shadow-sm">
      <div>
        <p className="text-base text-zinc-500">{title}</p>
        <p className="text-3xl font-bold text-[var(--brand)]">{formatBaht(info.amountSatang)}</p>
        <p className="text-sm text-zinc-500">พร้อมเพย์ {info.account}</p>
      </div>
      <div className="mx-auto w-56 rounded-xl border border-zinc-200 p-2" dangerouslySetInnerHTML={{ __html: info.qrSvg }} />
      <p className="text-sm text-zinc-500">แคปหน้าจอ QR แล้วสแกนจากแอปธนาคาร · ยอดถูกกำหนดไว้แล้ว</p>
      {left !== null && (
        <p className={`text-base font-semibold ${expired ? "text-red-600" : left < 180 ? "text-amber-700" : "text-zinc-700"}`}>
          {expired ? "หมดเวลาชำระแล้ว" : `ชำระภายใน ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} นาที`}
        </p>
      )}
      {result && (
        <div className="rounded-xl bg-red-50 p-3 text-left text-base text-red-800">
          <b>{result.message}</b>
          {result.attemptsLeft > 0 && <div className="text-sm">แนบได้อีก {result.attemptsLeft} ครั้ง</div>}
        </div>
      )}
      <label
        className={`rounded-xl px-4 py-3 font-semibold text-white ${pending || expired || result?.attemptsLeft === 0 ? "pointer-events-none bg-zinc-300" : "cursor-pointer bg-[var(--brand)]"}`}
      >
        {pending ? "กำลังตรวจสลิป…" : "แนบสลิปการโอน"}
        <input ref={input} type="file" accept="image/*" className="sr-only" disabled={pending || expired} onChange={(e) => upload(e.target.files?.[0])} />
      </label>
      <p className="text-sm text-zinc-500">ระบบตรวจยอดเงิน บัญชีผู้รับ และสลิปซ้ำให้อัตโนมัติ</p>
    </section>
  );
}
