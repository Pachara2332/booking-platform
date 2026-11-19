"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { formatBaht, parseBahtToSatang } from "@/lib/money";
import { startPayment, submitSlip, type PaymentInfo } from "./pay-actions";
import { readSlipClaim } from "@/lib/slip/read-client";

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
  kind: "booking" | "order" | "balance" | "event";
  refId: string;
  title: string;
  onPaid: () => void;
}) {
  const router = useRouter();
  const [info, setInfo] = useState<PaymentInfo | null>(null);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<{ message: string; attemptsLeft: number }>();
  const [file, setFile] = useState<File | null>(null);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [reading, setReading] = useState("");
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

  useEffect(() => {
    if (!info?.reviewPending) return;
    const timer = setInterval(() => {
      startPayment(slug, kind, refId).then((result) => {
        if (result.ok) setInfo(result.data);
        else router.refresh();
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [info?.reviewPending, slug, kind, refId, router]);

  async function chooseFile(selected: File | undefined) {
    if (!selected || !info) return;
    setResult(undefined);
    setFile(selected);
    setAmount("");
    setReference("");
    setReading("กำลังอ่าน QR และข้อความในสลิป…");
    try {
      const claim = await readSlipClaim(selected, setReading);
      setAmount(claim.amount);
      setReference(claim.reference);
      setReading(claim.amount || claim.reference ? "ตรวจข้อมูลที่อ่านได้ แล้วแก้ให้ตรงกับสลิปก่อนส่ง" : "อ่านข้อมูลอัตโนมัติไม่สำเร็จ กรอกยอดและเลขอ้างอิงจากสลิปได้เอง");
    } catch {
      setReading("อ่านข้อมูลอัตโนมัติไม่สำเร็จ กรอกยอดและเลขอ้างอิงจากสลิปได้เอง");
    }
  }

  function submit() {
    if (!file || !info) return;
    start(async () => {
      const small = await shrink(file);
      const fd = new FormData();
      fd.set("slip", small);
      const r = await submitSlip(slug, info.paymentId, amount, reference, fd);
      if (r.ok) {
        if (r.reviewPending) {
          setInfo({ ...info, reviewPending: true, reportedAmount: amount, reportedReference: reference });
          router.refresh();
        } else {
          onPaid();
        }
        return;
      }
      setResult({ message: r.message, attemptsLeft: r.attemptsLeft });
    });
  }

  if (error) return <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">{error}</p>;
  if (!info) return <p className="rounded-2xl bg-white p-4 text-base text-zinc-500 shadow-sm">กำลังเตรียม QR…</p>;
  const expired = left === 0;

  if (info.reviewPending) {
    return (
      <section className="grid gap-3 rounded-2xl bg-white p-5 text-center shadow-sm">
        <p className="text-xl font-bold">ส่งสลิปให้ร้านตรวจแล้ว</p>
        <p className="text-base text-zinc-600">ร้านจะตรวจยอดและเลขอ้างอิงกับรายการเงินจริงก่อนยืนยัน{info.purpose === "balance" ? "การชำระยอดคงเหลือ" : info.purpose === "order" ? "ออเดอร์" : "การจอง"}</p>
        <p className="text-lg font-semibold">ยอดที่แจ้ง {formatBaht(parseBahtToSatang(info.reportedAmount) ?? 0)}</p>
        <p className="break-all text-sm text-zinc-600">เลขอ้างอิง {info.reportedReference || "ไม่พบ"}</p>
      </section>
    );
  }

  return (
    <section className="grid gap-4 rounded-2xl bg-white p-4 text-center shadow-sm">
      <div>
        <p className="text-base text-zinc-500">{title}</p>
        <p className="text-3xl font-bold text-[var(--brand)]">{formatBaht(info.amountSatang)}</p>
        {info.account && <p className="text-sm text-zinc-500">พร้อมเพย์ {info.account}</p>}
      </div>
      {info.qrImageUrl
        ? <Image src={info.qrImageUrl} alt="QR รับเงินของร้าน" width={256} height={256} unoptimized className="mx-auto size-64 rounded-xl border border-zinc-200 bg-white object-contain p-2" />
        : info.qrSvg && <div className="relative mx-auto w-56 rounded-xl border border-zinc-200 bg-white p-2">
          <div className="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: info.qrSvg }} />
          {info.logoUrl && <span className="absolute left-1/2 top-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-xl border-4 border-white bg-white shadow-sm">
            <Image src={info.logoUrl} alt="โลโก้ร้าน" width={36} height={36} unoptimized className="size-9 rounded-md object-contain" />
          </span>}
        </div>}
      <p className="text-sm text-zinc-500">{info.qrImageUrl ? "สแกน QR ของร้าน แล้วโอนตามยอดที่แสดงด้านบน" : "แคปหน้าจอ QR แล้วสแกนจากแอปธนาคาร · QR นี้ระบุยอดไว้แล้ว"}</p>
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
        {file ? "เปลี่ยนรูปสลิป" : "เลือกรูปสลิปการโอน"}
        <input ref={input} type="file" accept="image/*" className="sr-only" disabled={pending || expired} onChange={(e) => chooseFile(e.target.files?.[0])} />
      </label>
      {reading && <p className="text-sm text-zinc-600">{reading}</p>}
      {file && (
        <div className="grid gap-3 text-left">
          <label className="grid gap-1 text-sm font-semibold">ยอดเงินตามสลิป (บาท)
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="เช่น 250.00" className="min-h-12 rounded-xl border border-zinc-300 px-3 text-base" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">เลขอ้างอิงรายการ
            <input value={reference} onChange={(e) => setReference(e.target.value)} autoComplete="off" placeholder="ตรวจจากสลิปก่อนส่ง" className="min-h-12 rounded-xl border border-zinc-300 px-3 text-base" />
          </label>
          <button type="button" disabled={pending || (info.reviewMode && (!amount || reference.trim().length < 4))} onClick={submit} className="min-h-12 rounded-xl bg-[var(--brand)] px-4 font-semibold text-white disabled:bg-zinc-200 disabled:text-zinc-600">
            {pending ? "กำลังส่งสลิป…" : info.reviewMode ? "ส่งให้ร้านตรวจสอบ" : "ส่งสลิปเพื่อตรวจสอบ"}
          </button>
        </div>
      )}
      {info.rejectReason === "merchant_rejected" && <p className="rounded-xl bg-amber-50 p-3 text-left text-sm text-amber-900">ร้านไม่พบรายการโอนนี้ กรุณาตรวจยอดและเลขอ้างอิงแล้วส่งสลิปอีกครั้ง</p>}
      <p className="text-xs text-zinc-500">ระบบลองอ่านข้อมูลบนรูปในอุปกรณ์นี้เท่านั้น ข้อมูลที่อ่านได้อาจผิดและต้องตรวจเทียบกับสลิปก่อนส่ง</p>
    </section>
  );
}
