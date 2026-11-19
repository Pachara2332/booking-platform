"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { BottomBar, Chip, ContactFields, emptyContact, PrimaryButton } from "@/components/customer";
import type { SavedContact } from "@/lib/customer";
import { formatBaht } from "@/lib/money";
import { formatTime } from "@/lib/format";
import { ORDER_NOTES } from "@/lib/validation";
import { placeOrder } from "./actions";
import { ForgetDeviceButton } from "./forget-device";
import { PaymentPanel } from "./payment-panel";

type Item = { id: string; name: string; description: string | null; price_satang: number; sold_out: boolean };

export function OrderFlow({
  slug,
  timeZone,
  menu,
  slots,
  paymentConfigured,
  saved,
}: {
  slug: string;
  timeZone: string;
  menu: Item[];
  slots: { at: string; left: number; day: "today" | "tomorrow" }[];
  paymentConfigured: boolean;
  saved: SavedContact | null;
}) {
  const router = useRouter();
  const [cart, setCart] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState<string[]>([]);
  const [pickupAt, setPickupAt] = useState<string | null>(null);
  const [contact, setContact] = useState(() => emptyContact(saved));
  const [errors, setErrors] = useState<Record<string, string>>();
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();
  const [placed, setPlaced] = useState<{ id: string; queueNo: number }>();
  const [pickupDay, setPickupDay] = useState<"today" | "tomorrow">("today");

  const count = Object.values(cart).reduce((a, b) => a + b, 0);
  const total = menu.reduce((sum, m) => sum + (cart[m.id] ?? 0) * m.price_satang, 0);
  const hasTodaySlots = slots.some((s) => s.day === "today" && s.left > 0);
  const hasTomorrowSlots = slots.some((s) => s.day === "tomorrow" && s.left > 0);
  const hasAvailableSlots = hasTodaySlots || hasTomorrowSlots;
  const selectedDay = pickupDay === "today" && !hasTodaySlots && hasTomorrowSlots ? "tomorrow" : pickupDay === "tomorrow" && !hasTomorrowSlots && hasTodaySlots ? "today" : pickupDay;
  const daySlots = slots.filter((s) => s.day === selectedDay);
  const selectedSlot = slots.find((s) => s.at === pickupAt);
  const setQty = (id: string, q: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(50, q)) }));

  function submit() {
    if (!pickupAt || !paymentConfigured) return;
    setMessage(undefined);
    start(async () => {
      const items = Object.entries(cart)
        .filter(([, qty]) => qty > 0)
        .map(([menuItemId, qty]) => ({ menuItemId, qty }));
      const r = await placeOrder(slug, { pickupAt, notes, items, name: contact.name, phone: contact.useSaved ? "" : contact.phone, consent: contact.consent, useSavedPhone: contact.useSaved, rememberContact: contact.remember });
      if (r.ok) {
        setPlaced(r.data);
        return;
      }
      setErrors(r.errors);
      setMessage(r.message);
      router.refresh();
    });
  }

  if (placed) {
    return (
      <section className="grid gap-3">
        <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">กันคิวไว้ชั่วคราวแล้ว ชำระยอดเต็มและส่งสลิปให้ร้านตรวจ ก่อนออเดอร์เข้าครัว</p>
        <PaymentPanel slug={slug} kind="order" refId={placed.id} title={`ค่าอาหาร คิว ${placed.queueNo}`} onPaid={() => router.push(`/s/${slug}/me`)} />
      </section>
    );
  }

  return (
    <section className="grid gap-5">
      {message && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{message}</p>}
      {paymentConfigured ? (
        <p className="rounded-xl bg-blue-50 p-3 text-base text-blue-900">ชำระยอดเต็มและแนบสลิป ร้านตรวจยอดก่อนส่งออเดอร์เข้าครัว</p>
      ) : (
        <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">ร้านยังไม่ได้ตั้งค่ารับชำระเงินออนไลน์ จึงยังสั่งอาหารผ่านระบบนี้ไม่ได้</p>
      )}

      <div className="grid gap-3">
        <h2 className="text-lg font-bold">เมนูของร้าน</h2>
        {menu.map((m) => {
          const q = cart[m.id] ?? 0;
          return (
            <div key={m.id} className={`flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ${m.sold_out ? "opacity-50" : ""}`}>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{m.name}</div>
                {m.description && <div className="text-sm text-zinc-500">{m.description}</div>}
                <div className="font-bold">{formatBaht(m.price_satang)}</div>
              </div>
              {m.sold_out ? (
                <span className="rounded-full bg-zinc-100 px-2 py-1 text-sm">หมดแล้ว</span>
              ) : q ? (
                <div className="flex items-center gap-2">
                  <button type="button" aria-label={`ลด ${m.name}`} className="size-9 rounded-full border border-[var(--brand)] text-[var(--brand)]" onClick={() => setQty(m.id, q - 1)}>−</button>
                  <output className="w-6 text-center font-bold">{q}</output>
                  <button type="button" aria-label={`เพิ่ม ${m.name}`} className="size-9 rounded-full bg-[var(--brand)] text-white" onClick={() => setQty(m.id, q + 1)}>+</button>
                </div>
              ) : (
                <button type="button" aria-label={`เพิ่ม ${m.name}`} className="size-9 rounded-full bg-[var(--brand)] text-xl text-white" onClick={() => setQty(m.id, 1)}>+</button>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid gap-2">
        <h2 className="text-lg font-bold">หมายเหตุถึงร้าน</h2>
        <div className="flex flex-wrap gap-2">
          {ORDER_NOTES.map((n) => (
            <Chip key={n} selected={notes.includes(n)} onClick={() => setNotes((x) => (x.includes(n) ? x.filter((y) => y !== n) : [...x, n]))}>
              {n}
            </Chip>
          ))}
        </div>
      </div>

      <div className="grid gap-2">
        <h2 className="text-lg font-bold">เวลารับใน 24 ชั่วโมงข้างหน้า</h2>
        {hasAvailableSlots ? (
          <>
            <div className="flex gap-2">
              <Chip selected={selectedDay === "today"} disabled={!hasTodaySlots} onClick={() => { setPickupDay("today"); setPickupAt(null); }}>วันนี้</Chip>
              <Chip selected={selectedDay === "tomorrow"} disabled={!hasTomorrowSlots} onClick={() => { setPickupDay("tomorrow"); setPickupAt(null); }}>พรุ่งนี้</Chip>
            </div>
            <div className="grid grid-cols-4 gap-2">
            {daySlots.map((s) => (
              <Chip key={s.at} selected={s.at === pickupAt} disabled={s.left === 0} onClick={() => setPickupAt(s.at)}>
                <span className="block">{formatTime(s.at, timeZone)}</span>
                <span className="block text-[11px] font-normal">{s.left ? `เหลือ ${s.left}` : "เต็ม"}</span>
              </Chip>
            ))}
            </div>
          </>
        ) : (
          <p className="text-base text-zinc-500">ยังไม่มีเวลารับที่ว่างใน 24 ชั่วโมงข้างหน้า</p>
        )}
        {errors?.items && <p className="text-sm text-red-600">{errors.items}</p>}
      </div>

      {count > 0 && pickupAt && <ContactFields slug={slug} saved={saved} values={contact} errors={errors} onChange={setContact} forget={saved?.canForget && <ForgetDeviceButton slug={slug} onForgotten={() => setContact({ ...emptyContact(null), consent: contact.consent })} />} />}

      <BottomBar>
        <div className="min-w-0 flex-1">
          <div className="text-base text-zinc-500">{count ? `${count} รายการ${pickupAt ? ` · รับ${selectedSlot?.day === "tomorrow" ? "พรุ่งนี้" : "วันนี้"} ${formatTime(pickupAt, timeZone)}` : ""}` : "ตะกร้าว่าง"}</div>
          <div className="text-lg font-bold">{formatBaht(total)}</div>
        </div>
        <PrimaryButton disabled={!paymentConfigured || !count || !pickupAt || pending} onClick={submit}>
          {pending ? "กำลังสั่ง…" : !paymentConfigured ? "ร้านยังไม่พร้อมรับชำระเงิน" : !count ? "เลือกเมนู" : !pickupAt ? "เลือกเวลารับ" : "สั่งและชำระเงิน"}
        </PrimaryButton>
      </BottomBar>
    </section>
  );
}
