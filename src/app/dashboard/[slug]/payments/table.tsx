"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { formatBaht } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/format";
import { SLIP_REASON_TEXT } from "@/lib/slip";
import { confirmSlipReview, markRefunded, rejectSlipReview, slipUrl } from "./actions";

type Customer = { display_name: string | null; phone: string | null } | null;
type Payment = {
  id: string;
  purpose: "deposit" | "balance" | "order";
  status: string;
  expected_satang: number;
  paid_satang: number | null;
  reported_paid_satang: number | null;
  reported_trans_ref: string | null;
  review_requested_at: string | null;
  reviewed_at: string | null;
  attempts: number;
  reject_reason: string | null;
  created_at: string;
  slip_path: string | null;
  slip_trans_ref: string | null;
  bookings: { code: string; starts_at: string; customers: Customer } | null;
  orders: { queue_no: number; pickup_at: string; customers: Customer } | null;
  event_reservations: { table_label: string | null; events: { title: string; starts_at: string }; customers: Customer } | null;
};

const STATUS: Record<string, [string, string]> = {
  pending: ["รอสลิป", "bg-zinc-100 text-zinc-700"],
  verified: ["ชำระแล้ว", "bg-green-100 text-green-800"],
  rejected: ["ไม่ผ่าน", "bg-red-100 text-red-700"],
  refund_pending: ["รอคืนเงิน", "bg-amber-100 text-amber-800"],
  refunded: ["คืนเงินแล้ว", "bg-zinc-200 text-zinc-600"],
};

export function PaymentsTable({
  slug,
  timeZone,
  isOwner,
  paymentAvailable,
  payments,
}: {
  slug: string;
  timeZone: string;
  isOwner: boolean;
  paymentAvailable: boolean;
  payments: Payment[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const refunds = payments.filter((p) => p.status === "refund_pending");

  function openSlip(id: string) {
    start(async () => {
      const r = await slipUrl(slug, id);
      if (r.ok) window.open(r.url, "_blank", "noopener");
      else setMessage(r.message);
    });
  }

  async function refund(id: string) {
    const r = await markRefunded(slug, id);
    if (!r.ok) setMessage(r.message);
    router.refresh();
  }

  function amountFor(p: Payment) {
    return amounts[p.id] ?? (p.reported_paid_satang ? (p.reported_paid_satang / 100).toFixed(2) : "");
  }

  async function confirm(p: Payment) {
    const r = await confirmSlipReview(slug, p.id, amountFor(p));
    if (!r.ok) setMessage(r.message);
    router.refresh();
  }

  async function reject(id: string) {
    const r = await rejectSlipReview(slug, id);
    if (!r.ok) setMessage(r.message);
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      {!paymentAvailable && (
        <p className="rounded-2xl bg-white p-4 text-sm text-zinc-600 shadow-sm">ยังไม่ได้ตั้งค่า QR รับเงินสำหรับมัดจำหรือยอดคงเหลือ ตั้งค่าได้ที่หน้าข้อมูลร้าน</p>
      )}
      {message && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{message}</p>}
      {refunds.length > 0 && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          มี {refunds.length} รายการรอคืนเงิน · โอนคืนลูกค้าแล้วกด &ldquo;คืนเงินแล้ว&rdquo;
        </p>
      )}
      <div className="grid gap-2">
        {payments.map((p) => {
          const ref = p.bookings ?? p.orders ?? p.event_reservations;
          const who = ref?.customers;
          const [baseLabel, cls] = STATUS[p.status] ?? [p.status, "bg-zinc-100"];
          const label = p.review_requested_at ? "รอตรวจสลิป" : baseLabel;
          const purpose = p.purpose === "deposit" ? "มัดจำ" : p.purpose === "balance" ? "ยอดคงเหลือ" : "ค่าอาหาร";
          return (
            <div key={p.id} className="grid gap-2 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="grid gap-0.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-base">{formatBaht(p.paid_satang ?? (p.review_requested_at ? p.reported_paid_satang : null) ?? p.expected_satang)}</b>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{label}</span>
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-800">{purpose}</span>
                  <span className="text-zinc-500">
                    {p.bookings ? `นัด ${p.bookings.code} · ${formatDate(p.bookings.starts_at, timeZone)} ${formatTime(p.bookings.starts_at, timeZone)}` : p.orders ? `ออเดอร์คิว ${p.orders.queue_no} · รับ ${formatTime(p.orders.pickup_at, timeZone)}` : p.event_reservations ? `จองโต๊ะ ${p.event_reservations.events.title} · ${formatDate(p.event_reservations.events.starts_at, timeZone)} ${formatTime(p.event_reservations.events.starts_at, timeZone)}${p.event_reservations.table_label ? ` · โต๊ะ ${p.event_reservations.table_label}` : ""}` : ""}
                  </span>
                </div>
                <div className="text-zinc-600">
                  {who?.display_name ?? "-"}
                  {who?.phone && (
                    <>
                      {" · "}
                      <a className="underline" href={`tel:${who.phone}`}>{who.phone}</a>
                    </>
                  )}
                </div>
                <div className="text-xs text-zinc-500">
                  สร้าง {formatDate(p.created_at, timeZone)} {formatTime(p.created_at, timeZone)} · แนบสลิป {p.attempts} ครั้ง
                  {p.reject_reason && p.status === "pending" ? ` · ล่าสุด: ${SLIP_REASON_TEXT[p.reject_reason as keyof typeof SLIP_REASON_TEXT] ?? p.reject_reason}` : ""}
                  {p.slip_trans_ref ? ` · อ้างอิง ${p.slip_trans_ref}` : ""}
                  {p.review_requested_at && p.reported_trans_ref ? ` · เลขอ้างอิงที่แจ้ง ${p.reported_trans_ref}` : ""}
                  {p.reviewed_at && p.reject_reason === "merchant_rejected" ? " · ร้านขอให้ส่งสลิปใหม่" : ""}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {p.slip_path && (
                  <button type="button" disabled={pending} onClick={() => openSlip(p.id)} className="rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium">
                    ดูสลิป
                  </button>
                )}
                {isOwner && p.status === "refund_pending" && (
                  <ConfirmButton
                    title="บันทึกว่าคืนเงินแล้ว?"
                    description={`ยืนยันว่าโอนคืน ${formatBaht(p.paid_satang ?? p.expected_satang)} ให้ ${who?.display_name ?? "ลูกค้า"} แล้ว รายการนี้จะเปลี่ยนเป็นคืนเงินแล้ว`}
                    confirmLabel="คืนเงินแล้ว"
                    tone="brand"
                    disabled={pending}
                    onConfirm={() => refund(p.id)}
                    className="rounded-xl bg-zinc-900 px-3 py-2 text-sm font-semibold text-white"
                  >
                    คืนเงินแล้ว
                  </ConfirmButton>
                )}
                {isOwner && p.review_requested_at && (
                  <div className="grid w-full gap-2 sm:w-72">
                    <label className="grid gap-1 text-xs font-semibold text-zinc-700">ยอดที่ตรวจในบัญชีแล้ว (บาท)
                      <input
                        inputMode="decimal"
                        value={amountFor(p)}
                        onChange={(event) => setAmounts({ ...amounts, [p.id]: event.target.value })}
                        className="min-h-11 rounded-lg border border-zinc-300 px-3 text-sm"
                      />
                    </label>
                    <ConfirmButton
                      title={`ยืนยันรับเงิน ${amountFor(p) || "-"} บาท?`}
                      description={`ตรวจแล้วว่ายอดนี้เข้าบัญชีร้านจริง ระบบจะบันทึกว่า ${who?.display_name ?? "ลูกค้า"} ชำระแล้ว`}
                      confirmLabel="ยืนยันรับเงิน"
                      tone="brand"
                      disabled={pending}
                      onConfirm={() => confirm(p)}
                      className="rounded-xl bg-green-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      ยืนยันรับเงิน
                    </ConfirmButton>
                    <ConfirmButton
                      title="ปฏิเสธสลิปนี้?"
                      description={`${who?.display_name ?? "ลูกค้า"} จะต้องส่งสลิปใหม่`}
                      confirmLabel="ปฏิเสธสลิป"
                      disabled={pending}
                      onConfirm={() => reject(p.id)}
                      className="rounded-xl border border-red-300 px-3 py-2 text-sm font-semibold text-red-700"
                    >
                      ปฏิเสธและให้ส่งใหม่
                    </ConfirmButton>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {!payments.length && <p className="rounded-2xl bg-white p-4 text-sm text-zinc-500 shadow-sm">ยังไม่มีรายการชำระเงิน</p>}
      </div>
    </div>
  );
}
