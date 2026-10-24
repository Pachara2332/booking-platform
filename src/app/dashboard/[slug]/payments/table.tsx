"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatBaht } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/format";
import { SLIP_REASON_TEXT } from "@/lib/slip";
import { markRefunded, slipUrl } from "./actions";

type Customer = { display_name: string | null; phone: string | null } | null;
type Payment = {
  id: string;
  status: string;
  expected_satang: number;
  paid_satang: number | null;
  attempts: number;
  reject_reason: string | null;
  created_at: string;
  slip_path: string | null;
  slip_trans_ref: string | null;
  bookings: { code: string; starts_at: string; customers: Customer } | null;
  orders: { queue_no: number; pickup_at: string; customers: Customer } | null;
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
  depositsEnabled,
  payments,
}: {
  slug: string;
  timeZone: string;
  isOwner: boolean;
  depositsEnabled: boolean;
  payments: Payment[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  const refunds = payments.filter((p) => p.status === "refund_pending");

  function openSlip(id: string) {
    start(async () => {
      const r = await slipUrl(slug, id);
      if (r.ok) window.open(r.url, "_blank", "noopener");
      else setMessage(r.message);
    });
  }

  function refund(id: string) {
    start(async () => {
      const r = await markRefunded(slug, id);
      if (!r.ok) setMessage(r.message);
      router.refresh();
    });
  }

  return (
    <div className="grid gap-4">
      {!depositsEnabled && (
        <p className="rounded-2xl bg-white p-4 text-sm text-zinc-600 shadow-sm">ยังไม่ได้เปิดรับชำระออนไลน์ เปิดได้ที่หน้าข้อมูลร้าน</p>
      )}
      {message && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{message}</p>}
      {refunds.length > 0 && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          มี {refunds.length} รายการรอคืนเงิน · โอนคืนลูกค้าแล้วกด &ldquo;คืนเงินแล้ว&rdquo;
        </p>
      )}
      <div className="grid gap-2">
        {payments.map((p) => {
          const ref = p.bookings ?? p.orders;
          const who = ref?.customers;
          const [label, cls] = STATUS[p.status] ?? [p.status, "bg-zinc-100"];
          return (
            <div key={p.id} className="grid gap-2 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="grid gap-0.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-base">{formatBaht(p.paid_satang ?? p.expected_satang)}</b>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{label}</span>
                  <span className="text-zinc-500">
                    {p.bookings ? `นัด ${p.bookings.code} · ${formatDate(p.bookings.starts_at, timeZone)} ${formatTime(p.bookings.starts_at, timeZone)}` : p.orders ? `ออเดอร์คิว ${p.orders.queue_no} · รับ ${formatTime(p.orders.pickup_at, timeZone)}` : ""}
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
                </div>
              </div>
              <div className="flex gap-2">
                {p.slip_path && (
                  <button type="button" disabled={pending} onClick={() => openSlip(p.id)} className="rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium">
                    ดูสลิป
                  </button>
                )}
                {isOwner && p.status === "refund_pending" && (
                  <button type="button" disabled={pending} onClick={() => refund(p.id)} className="rounded-xl bg-zinc-900 px-3 py-2 text-sm font-semibold text-white">
                    คืนเงินแล้ว
                  </button>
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
