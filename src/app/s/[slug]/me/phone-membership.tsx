"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { inputClass } from "@/components/form";
import { normalizeCustomerPhone, phoneOtpResendSeconds } from "@/lib/phone";

const OTP_RESEND_WAIT_SECONDS = 60;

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
  const [resendAt, setResendAt] = useState<number | null>(null);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [cooldownPhone, setCooldownPhone] = useState<string | null>(null);
  const validPhone = /^0[689]\d{8}$/.test(value);
  const samePhoneCooldown = Boolean(cooldownPhone && normalizeCustomerPhone(value) === cooldownPhone && resendSeconds > 0);

  useEffect(() => {
    if (resendAt === null) return;
    const update = () => {
      const remaining = phoneOtpResendSeconds(resendAt, Date.now());
      setResendSeconds(remaining);
      if (remaining === 0) setResendAt(null);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  async function submit(action: "send" | "verify") {
    if (!validPhone) {
      setMessage("กรุณากรอกเบอร์มือถือเป็นตัวเลข 10 หลัก");
      return;
    }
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
        setMessage(result.error === "invalid_phone" ? "กรุณากรอกเบอร์มือถือให้ถูกต้อง" : result.error === "rate_limited" ? "ขอรหัสหรือยืนยันถี่เกินไป กรุณารอสักครู่" : result.error === "otp_unavailable" ? "ระบบ SMS ยังไม่พร้อม กรุณาลองภายหลังหรือติดต่อร้าน" : result.error === "link_unavailable" ? "ยืนยันรหัสแล้ว แต่เชื่อมประวัติไม่สำเร็จ กรุณาขอรหัสใหม่แล้วลองอีกครั้ง" : action === "verify" ? "รหัสไม่ถูกต้องหรือหมดอายุ กรุณาลองใหม่" : "ส่งรหัสไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
        return;
      }
      if (action === "send") {
        setCode("");
        setSent(true);
        setCooldownPhone(normalizeCustomerPhone(value));
        setResendAt(Date.now() + OTP_RESEND_WAIT_SECONDS * 1000);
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
        <input id="membership-phone" name="membership-phone" type="tel" inputMode="numeric" autoComplete="tel-national" pattern="0[689][0-9]{8}" maxLength={10} aria-invalid={value.length > 0 && !validPhone} aria-describedby="membership-phone-hint" value={value} onChange={(event) => setValue(event.target.value.replace(/\D/g, "").slice(0, 10))} className={inputClass} disabled={sent || busy} />
        <span id="membership-phone-hint" className="text-base font-normal text-zinc-600">กรอกตัวเลข 10 หลัก เช่น 0990094187 · {value.length}/10</span>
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
        <button type="button" disabled={busy || !validPhone || (sent && !code) || (!sent && samePhoneCooldown)} onClick={() => void submit(sent ? "verify" : "send")} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[var(--brand)] px-5 text-base font-semibold text-white disabled:opacity-60">
          {busy ? "กำลังดำเนินการ…" : sent ? "ยืนยันและเชื่อมประวัติ" : samePhoneCooldown ? `ส่งรหัสใหม่ได้ใน ${resendSeconds} วินาที` : "ส่งรหัส OTP"}
        </button>
        {sent && <>
          <button type="button" disabled={busy || resendSeconds > 0} onClick={() => void submit("send")} className="min-h-12 px-3 text-base font-semibold text-zinc-700 underline disabled:opacity-60">
            {resendSeconds > 0 ? `ขอรหัสใหม่ได้ใน ${resendSeconds} วินาที` : "ขอรหัสใหม่"}
          </button>
          <button type="button" disabled={busy} onClick={() => { setSent(false); setCode(""); setMessage(""); }} className="min-h-12 px-3 text-base font-semibold text-zinc-700 underline">เปลี่ยนเบอร์</button>
        </>}
      </div>
    </>}
    {message && <p role="status" className="rounded-xl bg-zinc-50 p-3 text-base text-zinc-700">{message}</p>}
  </section>;
}
