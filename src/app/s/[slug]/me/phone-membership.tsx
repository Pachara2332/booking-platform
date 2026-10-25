"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { inputClass } from "@/components/form";

function maskedPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return `••• ••• ${digits.slice(-4)}`;
}

export function PhoneMembership({ slug, phone, verified }: { slug: string; phone: string | null; verified: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(phone ?? "");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(action: "send" | "verify") {
    if (!consent) {
      setMessage("กรุณายินยอมให้เชื่อมประวัติในร้านนี้ก่อน");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/customer/phone-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, slug, phone: value, code, consent }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setMessage(result.error === "invalid_phone" ? "กรุณากรอกเบอร์มือถือให้ถูกต้อง" : result.error === "rate_limited" ? "ขอรหัสหรือยืนยันถี่เกินไป กรุณารอสักครู่" : action === "verify" ? "รหัสไม่ถูกต้องหรือหมดอายุ กรุณาลองใหม่" : "ส่งรหัสไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
        return;
      }
      if (action === "send") {
        setSent(true);
        setMessage("ส่งรหัสยืนยันแล้ว กรุณาตรวจข้อความ SMS");
      } else {
        setMessage("ยืนยันเบอร์และเชื่อมประวัติของคุณแล้ว");
        router.refresh();
      }
    } catch {
      setMessage("เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  return <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm" aria-labelledby="membership-title">
    <div className="grid gap-1">
      <h2 id="membership-title" className="text-xl font-bold">สมาชิกของร้านนี้</h2>
      {verified ? <p className="text-lg text-emerald-800">ยืนยันเบอร์แล้ว · {maskedPhone(phone ?? "")}</p> : <p className="text-base text-zinc-700">สมัครฟรี ยืนยันเบอร์มือถือครั้งเดียว เพื่อดูประวัติจาก LINE และเบราว์เซอร์ได้ต่อเนื่อง</p>}
    </div>
    {!verified && <>
      <label htmlFor="membership-phone" className="grid gap-1.5 text-base font-semibold text-zinc-900">
        <span>เบอร์มือถือ</span>
        <input id="membership-phone" name="membership-phone" type="tel" inputMode="tel" autoComplete="tel" value={value} onChange={(event) => setValue(event.target.value)} className={inputClass} disabled={sent || busy} />
        <span className="text-base font-normal text-zinc-600">รับรหัสทาง SMS · เบอร์ไทยหรือเบอร์ต่างประเทศที่ขึ้นต้นด้วย +</span>
      </label>
      {sent && <label htmlFor="membership-code" className="grid gap-1.5 text-base font-semibold text-zinc-900">
        <span>รหัส OTP</span>
        <input id="membership-code" name="membership-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={10} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} className={inputClass} />
        <span className="text-base font-normal text-zinc-600">กรอกรหัสที่ได้รับทาง SMS</span>
      </label>}
      <label className="flex min-h-12 items-start gap-3 text-base leading-6 text-zinc-700">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-1 size-5 shrink-0 accent-brand" />
        <span>ฉันยินยอมให้รวมประวัติการจองและออเดอร์ในร้านนี้ที่ยืนยันด้วยเบอร์เดียวกัน เพื่อใช้งานต่อเนื่องผ่าน LINE และเบราว์เซอร์</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !value.trim() || (sent && !code)} onClick={() => void submit(sent ? "verify" : "send")} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[var(--brand)] px-5 text-base font-semibold text-white disabled:opacity-60">
          {busy ? "กำลังดำเนินการ…" : sent ? "ยืนยันและเชื่อมประวัติ" : "ส่งรหัส OTP"}
        </button>
        {sent && <button type="button" disabled={busy} onClick={() => { setSent(false); setCode(""); setMessage(""); }} className="min-h-12 px-3 text-base font-semibold text-zinc-700 underline">แก้เบอร์</button>}
      </div>
    </>}
    {message && <p role="status" className="rounded-xl bg-zinc-50 p-3 text-base text-zinc-700">{message}</p>}
  </section>;
}
