"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Chip } from "@/components/customer";
import { getSlotFeedback } from "@/lib/booking/slot-feedback";
import { formatBaht } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/format";
import { appointmentLabels } from "@/lib/format";
import type { ShopType } from "@/lib/auth";
import { cancelBooking, cancelOrder, cancelReservation, confirmServiceCompleted, fetchSlots, reschedule } from "../actions";
import { PaymentPanel } from "../payment-panel";
import { EventTicket } from "../event-ticket";
import { CancelPolicy, cancelRule } from "../cancel-policy";

type Policy = { hours: number; text: string | null };

type Booking = {
  id: string;
  code: string;
  starts_at: string;
  ends_at: string;
  status: string;
  staff_id: string;
  service_id: string;
  price_satang: number;
  services: { name: string; duration_min: number };
  staff: { name: string };
  paid_satang: number;
  balance_satang: number;
  balance_payment_id: string | null;
  balance_review_requested_at: string | null;
  reported_paid_satang: number | null;
  reported_trans_ref: string | null;
  changeable: boolean;
};

type Order = {
  id: string;
  queue_no: number;
  pickup_at: string;
  status: string;
  total_satang: number;
  notes: string[];
  order_items: { name_snapshot: string; qty: number; unit_price_satang: number; options?: { name: string }[] | null; note?: string | null }[];
};

const BOOKING_STATUS: Record<string, string> = {
  pending_payment: "รอชำระมัดจำ",
  confirmed: "ยืนยันแล้ว",
  arrived: "กำลังใช้บริการ",
  completed: "เสร็จแล้ว",
  no_show: "ไม่ได้มาตามนัด",
  cancelled: "ยกเลิกแล้ว",
};

const ORDER_STEPS = [
  ["wait", "สั่งแล้ว · รอทำ"],
  ["cooking", "กำลังทำ"],
  ["ready", "พร้อมรับ"],
  ["picked", "รับแล้ว"],
] as const;

function nextDays(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return d.toLocaleDateString("en-CA");
  });
}

export function MyBookings({ slug, shopType, timeZone, bookings, policy }: { slug: string; shopType: ShopType; timeZone: string; bookings: Booking[]; policy: Policy }) {
  return (
    <div className="grid gap-3">
      {bookings.map((b) => (
        <BookingCard key={b.id} slug={slug} shopType={shopType} timeZone={timeZone} b={b} policy={policy} />
      ))}
    </div>
  );
}

function BookingCard({ slug, shopType, timeZone, b, policy }: { slug: string; shopType: ShopType; timeZone: string; b: Booking; policy: Policy }) {
  const labels = appointmentLabels(shopType);
  const router = useRouter();
  const [mode, setMode] = useState<"view" | "move" | "pay" | "complete">("view");
  const [date, setDate] = useState(nextDays(1)[0]);
  const [slotState, setSlotState] = useState<{ key: string; status: "loading" | "ready" | "rate_limited" | "error"; slots: string[] } | null>(null);
  const [slotAttempt, setSlotAttempt] = useState(0);
  const slotKey = `${date}|${slotAttempt}`;
  const slotView = slotState?.key === slotKey ? slotState : null;
  const slots = slotView?.status === "ready" ? slotView.slots : null;
  const slotFeedbackState = slotView?.status === "rate_limited" ? "rate_limited" : slotView?.status === "error" ? "error" : "loading";
  const slotFeedback = getSlotFeedback(slotFeedbackState, date, timeZone);
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();
  const changeable = b.changeable;

  useEffect(() => {
    if (mode !== "move") return;
    let live = true;
    fetchSlots(slug, b.service_id, b.staff_id, date, b.id).then((result) => {
      if (!live) return;
      setSlotState({ key: slotKey, status: result.status, slots: result.status === "ready" ? result.slots : [] });
    }).catch(() => {
      if (live) setSlotState({ key: slotKey, status: "error", slots: [] });
    });
    return () => {
      live = false;
    };
  }, [mode, date, slug, b.service_id, b.staff_id, b.id, slotKey]);

  useEffect(() => {
    if (b.status !== "completed" || !b.balance_review_requested_at) return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [b.status, b.balance_review_requested_at, router]);

  function run(fn: () => Promise<{ ok: boolean; message?: string }>) {
    setMessage(undefined);
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        setMessage(r.message);
        return;
      }
      setMode("view");
      router.refresh();
    });
  }

  return (
    <div className="grid gap-3 rounded-2xl border border-hairline bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold">{b.services.name}</div>
          <div className="text-base text-stone">กับ{labels.staff} {b.staff.name}</div>
        </div>
        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-sm font-semibold">{BOOKING_STATUS[b.status]}</span>
      </div>
      <div className="text-lg font-bold">
        {formatDate(b.starts_at, timeZone)} · {formatTime(b.starts_at, timeZone)}–{formatTime(b.ends_at, timeZone)}
      </div>
      <div className="font-mono text-sm text-stone">รหัส {b.code}</div>
      {message && <p className="text-base text-red-600">{message}</p>}

      {mode === "complete" && (
        <div className="grid gap-3 rounded-xl bg-green-50 p-3 text-base">
          <p>ยืนยันว่ารับบริการเสร็จแล้วหรือไม่? ระบบจะแสดงยอดคงเหลือให้ชำระถ้ามี</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} className="min-h-11 rounded-xl bg-green-700 px-4 font-semibold text-white disabled:opacity-50" onClick={() => run(() => confirmServiceCompleted(slug, b.id))}>
              {pending ? "กำลังยืนยัน…" : "ยืนยันบริการเสร็จ"}
            </button>
            <button type="button" disabled={pending} className="min-h-11 rounded-xl border border-zinc-300 px-4 font-semibold" onClick={() => setMode("view")}>กลับ</button>
          </div>
        </div>
      )}

      {b.status === "completed" && (
        <div className="grid gap-1 rounded-2xl border border-hairline bg-white p-4 text-base">
          <div className="flex justify-between"><span>ค่าบริการ</span><span>{formatBaht(b.price_satang)}</span></div>
          <div className="flex justify-between"><span>ชำระแล้ว</span><span>{formatBaht(b.paid_satang)}</span></div>
          <div className="flex justify-between font-bold"><span>คงเหลือ</span><span>{formatBaht(b.balance_satang)}</span></div>
          {b.balance_review_requested_at && <p role="status" className="text-amber-800">ส่งสลิปแล้ว · ร้านกำลังตรวจยอด{b.reported_paid_satang ? ` ${formatBaht(b.reported_paid_satang)}` : ""}</p>}
        </div>
      )}

      {mode === "pay" && (
        <div className="grid gap-2">
          {b.status === "completed" && b.balance_satang === 0 && b.paid_satang >= b.price_satang ? (
            <p role="status" className="rounded-xl bg-green-50 p-4 text-center font-semibold text-green-800">ชำระครบแล้ว</p>
          ) : (
            <PaymentPanel
              slug={slug}
              kind={b.status === "completed" ? "balance" : "booking"}
              refId={b.id}
              title={b.status === "completed" ? `ยอดคงเหลือ · ${b.services.name}` : `มัดจำ ${b.services.name}`}
              onPaid={() => { setMode("view"); router.refresh(); }}
            />
          )}
          <button type="button" className="min-h-11 text-base text-stone underline" onClick={() => setMode("view")}>กลับไปดูนัด</button>
        </div>
      )}

      {mode === "move" && (
        <div className="grid gap-3">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {nextDays(14).map((d) => (
              <Chip key={d} selected={d === date} onClick={() => setDate(d)}>
                <span className="whitespace-nowrap">{formatDate(d, timeZone)}</span>
              </Chip>
            ))}
          </div>
          {slots === null ? (
            <div className="grid gap-2" aria-live="polite">
              <p role={slotFeedbackState === "error" ? "alert" : "status"} className="text-base text-stone">{slotFeedback.message}</p>
              {slotFeedback.canRetry && <button type="button" className="min-h-11 justify-self-start rounded-xl border border-zinc-300 px-4 font-semibold" onClick={() => setSlotAttempt((attempt) => attempt + 1)}>ลองโหลดอีกครั้ง</button>}
            </div>
          ) : slots.length ? (
            <div className="grid grid-cols-4 gap-2">
              {slots.map((s) => (
                <Chip key={s} selected={false} onClick={() => run(() => reschedule(slug, b.id, s))}>
                  {formatTime(s, timeZone)}
                </Chip>
              ))}
            </div>
          ) : (
            <p role="status" className="text-base text-stone">{getSlotFeedback("empty", date, timeZone).message}</p>
          )}
        </div>
      )}

      {mode === "view" && b.status === "pending_payment" && (
        <button type="button" className="rounded-full bg-[var(--brand)] py-2 font-semibold text-white" onClick={() => setMode("pay")}>
          ชำระมัดจำเพื่อยืนยัน
        </button>
      )}
      {mode === "view" && b.status === "arrived" && (
        <button type="button" className="min-h-12 rounded-full bg-[var(--brand)] py-2 font-semibold text-white" onClick={() => setMode("complete")}>
          {shopType === "clinic" ? "ยืนยันว่ารับบริการเสร็จแล้ว" : "ยืนยันว่าตัด/รับบริการเสร็จแล้ว"}
        </button>
      )}
      {mode === "view" && b.status === "completed" && b.balance_satang > 0 && (
        <button type="button" className="min-h-12 rounded-full bg-[var(--brand)] py-2 font-semibold text-white" onClick={() => setMode("pay")}>
          {b.balance_payment_id ? "ดู/ส่งสลิปยอดคงเหลือ" : "ชำระยอดคงเหลือ"}
        </button>
      )}
      {mode === "view" && b.status === "completed" && b.balance_satang === 0 && b.paid_satang >= b.price_satang && (
        <p role="status" className="rounded-xl bg-green-50 p-3 text-center font-semibold text-green-800">ชำระครบแล้ว</p>
      )}

      {mode === "view" && ["pending_payment", "confirmed"].includes(b.status) && (
        <CancelPolicy rule={cancelRule(shopType, policy.hours, b.status === "pending_payment" || b.paid_satang > 0)} policy={policy.text} />
      )}
      {mode === "view" && changeable && (
        <div className="flex gap-2">
          <button type="button" className="flex-1 rounded-xl border border-[var(--brand)] py-2 font-semibold text-[var(--brand)]" onClick={() => setMode("move")}>
            เลื่อนนัด
          </button>
          <ConfirmButton
            title="ยกเลิกนัดนี้?"
            description="ถ้าจ่ายมัดจำไว้แล้ว การคืนเงินเป็นไปตามเงื่อนไขของร้าน"
            confirmLabel="ยกเลิกนัด"
            className="flex-1 rounded-full border border-red-300 py-2 font-semibold text-red-600 disabled:opacity-50"
            onConfirm={async () => {
              setMessage(undefined);
              const r = await cancelBooking(slug, b.id);
              if (!r.ok) {
                setMessage(r.message);
                return;
              }
              router.refresh();
            }}
          >
            ยกเลิก
          </ConfirmButton>
        </div>
      )}
      {mode === "move" && (
        <button type="button" className="text-base text-stone underline" onClick={() => setMode("view")}>
          ไม่เลื่อนแล้ว
        </button>
      )}
      {mode === "view" && !changeable && ["pending_payment", "confirmed"].includes(b.status) && (
        <p className="text-sm text-stone">ใกล้เวลานัดแล้ว หากต้องการเปลี่ยนแปลงกรุณาติดต่อร้าน</p>
      )}
    </div>
  );
}

export function MyOrders({ slug, timeZone, orders, policy }: { slug: string; timeZone: string; orders: Order[]; policy: Policy }) {
  const router = useRouter();
  const [message, setMessage] = useState<string>();
  const [paying, setPaying] = useState<string | null>(null);
  const active = orders.some((o) => ["wait", "cooking", "ready", "pending_payment"].includes(o.status));

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [active, router]);

  return (
    <div className="grid gap-3">
      {message && <p className="text-base text-red-600">{message}</p>}
      {orders.map((o) => {
        const idx = ORDER_STEPS.findIndex(([s]) => s === o.status);
        return (
          <div key={o.id} className="grid gap-3 rounded-2xl border border-hairline bg-white p-4">
            <div className="text-center">
              <div className="text-base text-stone">หมายเลขคิว</div>
              <div className="text-4xl font-bold text-[var(--brand)]">{o.queue_no}</div>
              <div className="font-semibold">รับ {formatTime(o.pickup_at, timeZone)} น.</div>
            </div>
            {o.status === "cancelled" ? (
              <p className="text-center font-semibold text-stone">ยกเลิกแล้ว</p>
            ) : (
              <ol className="grid gap-2">
                {ORDER_STEPS.map(([s, label], i) => (
                  <li key={s} className={`flex items-center gap-2 text-base ${i <= idx ? "font-semibold" : "text-zinc-400"}`}>
                    <span className={`grid size-6 place-items-center rounded-full text-sm text-white ${i < idx || o.status === "picked" ? "bg-green-600" : i === idx ? "bg-[var(--brand)]" : "bg-zinc-200"}`}>
                      {i < idx || o.status === "picked" ? "✓" : i + 1}
                    </span>
                    {label}
                  </li>
                ))}
              </ol>
            )}
            {o.status === "pending_payment" &&
              (paying === o.id ? (
                <PaymentPanel slug={slug} kind="order" refId={o.id} title={`ค่าอาหาร คิว ${o.queue_no}`} onPaid={() => { setPaying(null); router.refresh(); }} />
              ) : (
                <button type="button" className="rounded-full bg-[var(--brand)] py-2 font-semibold text-white" onClick={() => setPaying(o.id)}>
                  ชำระเงินเพื่อส่งออเดอร์เข้าครัว
                </button>
              ))}
            {o.status === "ready" && <p className="rounded-xl bg-green-600 p-3 text-center font-semibold text-white">อาหารพร้อมแล้ว มารับได้เลย</p>}
            <div className="grid gap-1 border-t border-zinc-100 pt-2 text-base">
              {o.order_items.map((i, k) => (
                <div key={k} className="flex justify-between gap-3">
                  <span className="min-w-0">
                    {i.name_snapshot} × {i.qty}
                    {!!i.options?.length && <span className="block text-sm text-stone">{i.options.map((c) => c.name).join(", ")}</span>}
                    {i.note && <span className="block text-sm text-stone">หมายเหตุ: {i.note}</span>}
                  </span>
                  <span className="shrink-0">{formatBaht(i.unit_price_satang * i.qty)}</span>
                </div>
              ))}
              {o.notes.length > 0 && <div className="text-stone">หมายเหตุ: {o.notes.join(", ")}</div>}
              <div className="flex justify-between font-bold">
                <span>รวม</span>
                <span>{formatBaht(o.total_satang)}</span>
              </div>
            </div>
            {(o.status === "wait" || o.status === "pending_payment") && <CancelPolicy rule={cancelRule("food", policy.hours, true)} policy={policy.text} />}
            {(o.status === "wait" || o.status === "pending_payment") && (
              <ConfirmButton
                title={`ยกเลิกออเดอร์คิว ${o.queue_no}?`}
                description="ถ้าชำระเงินไปแล้ว ร้านจะติดต่อคืนเงินให้"
                confirmLabel="ยกเลิกออเดอร์"
                className="rounded-full border border-red-300 py-2 font-semibold text-red-600 disabled:opacity-50"
                onConfirm={async () => {
                  const r = await cancelOrder(slug, o.id);
                  if (!r.ok) setMessage(r.message);
                  router.refresh();
                }}
              >
                ยกเลิกออเดอร์
              </ConfirmButton>
            )}
          </div>
        );
      })}
    </div>
  );
}

const RESERVATION_LABEL: Record<string, string> = { pending_payment: "รอชำระมัดจำ", confirmed: "จองแล้ว", arrived: "เข้างานแล้ว", no_show: "ไม่ได้มา", cancelled: "ยกเลิกแล้ว" };

type Reservation = { id: string; party_size: number; status: string; table_label: string | null; deposit_satang: number; ticket_code: string; qr: string | null; changeable: boolean; events: { title: string; starts_at: string; doors_open_at: string | null; venue_name: string | null; cancelled_at: string | null }; event_zones: { name: string; kind: "table" | "ticket" } };

export function MyReservations({ slug, timeZone, reservations, policy }: { slug: string; timeZone: string; reservations: Reservation[]; policy: Policy }) {
  const router = useRouter();
  const [message, setMessage] = useState<string>();
  const [paying, setPaying] = useState<string | null>(null);
  return (
    <div className="grid gap-3">
      {message && <p className="text-base text-red-600">{message}</p>}
      {reservations.map((r) => (
        <div key={r.id} className="grid gap-2 rounded-2xl border border-hairline bg-white p-4 text-base">
          <div className="flex items-start justify-between gap-2">
            <span className="font-bold">{r.events.title}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-sm ${r.status === "cancelled" ? "bg-zinc-100 text-stone" : "bg-[var(--brand)] text-white"}`}>{r.events.cancelled_at && r.status === "cancelled" ? "งานถูกยกเลิก" : RESERVATION_LABEL[r.status] ?? r.status}</span>
          </div>
          <p>{formatDate(r.events.starts_at, timeZone)} · เริ่ม {formatTime(r.events.starts_at, timeZone)} น.{r.events.doors_open_at && ` · ประตูเปิด ${formatTime(r.events.doors_open_at, timeZone)} น.`}</p>
          {r.events.venue_name && <p>สถานที่: {r.events.venue_name}</p>}
          <p>{r.event_zones.name}{r.table_label ? ` · โต๊ะ ${r.table_label}` : ""} · {r.party_size} {r.event_zones.kind === "ticket" ? "ที่นั่ง" : "คน"}{r.deposit_satang > 0 ? ` · ${r.event_zones.kind === "ticket" ? "ค่าบัตร" : "มัดจำ"} ${formatBaht(r.deposit_satang)}` : ""}</p>
          {(r.status === "confirmed" || r.status === "arrived") && (
            <EventTicket timeZone={timeZone} ticket={{ title: r.events.title, startsAt: r.events.starts_at, doorsOpenAt: r.events.doors_open_at, venueName: r.events.venue_name, zoneName: r.event_zones.name, kind: r.event_zones.kind, tableLabel: r.table_label, partySize: r.party_size, code: r.ticket_code, qr: r.qr, checkedIn: r.status === "arrived" }} />
          )}
          {r.status === "pending_payment" &&
            (paying === r.id ? (
              <PaymentPanel slug={slug} kind="event" refId={r.id} title={`${r.event_zones.kind === "ticket" ? "ค่าบัตร" : "มัดจำโต๊ะ"} ${r.events.title}`} onPaid={() => { setPaying(null); router.refresh(); }} />
            ) : (
              <button type="button" className="rounded-full bg-[var(--brand)] py-2 font-semibold text-white" onClick={() => setPaying(r.id)}>
                {r.event_zones.kind === "ticket" ? "ชำระค่าบัตรเพื่อยืนยันที่นั่ง" : "ชำระมัดจำเพื่อยืนยันโต๊ะ"}
              </button>
            ))}
          {(r.status === "pending_payment" || r.status === "confirmed") && <CancelPolicy rule={cancelRule("event", policy.hours, r.deposit_satang > 0)} policy={policy.text} />}
          {r.changeable && (
            <ConfirmButton
              title={`ยกเลิกการจอง ${r.events.title}?`}
              description="ถ้าชำระมัดจำไปแล้ว การคืนเงินเป็นไปตามเงื่อนไขของผู้จัด"
              confirmLabel="ยกเลิกการจอง"
              className="rounded-full border border-red-300 py-2 font-semibold text-red-600 disabled:opacity-50"
              onConfirm={async () => {
                const result = await cancelReservation(slug, r.id);
                if (!result.ok) setMessage(result.message);
                router.refresh();
              }}
            >
              ยกเลิกการจอง
            </ConfirmButton>
          )}
        </div>
      ))}
    </div>
  );
}
