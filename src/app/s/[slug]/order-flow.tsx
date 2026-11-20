"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { BottomBar, Chip, ContactFields, emptyContact, PrimaryButton } from "@/components/customer";
import type { SavedContact } from "@/lib/customer";
import { formatBaht } from "@/lib/money";
import { formatTime } from "@/lib/format";
import { ORDER_NOTES } from "@/lib/validation";
import { Icon } from "@/components/icons";
import { placeOrder } from "./actions";
import { ForgetDeviceButton } from "./forget-device";
import { PaymentPanel } from "./payment-panel";

type Item = { id: string; name: string; description: string | null; price_satang: number; sold_out: boolean; photo_url: string | null };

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
        <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">กันคิวไว้ชั่วคราวแล้ว ชำระยอดเต็มและส่งสลิปให้ร้านตรวจ ก่อนออเดอร์เข้าครัว</p>
        <PaymentPanel slug={slug} kind="order" refId={placed.id} title={`ค่าอาหาร คิว ${placed.queueNo}`} onPaid={() => router.push(`/s/${slug}/me`)} />
      </section>
    );
  }

  return (
    <section className="grid gap-6">
      {message && <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">{message}</p>}
      {!paymentConfigured && <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">ร้านยังไม่ได้ตั้งค่ารับชำระเงินออนไลน์ จึงยังสั่งอาหารผ่านระบบนี้ไม่ได้</p>}

      <div className="grid">
        <h2 className="border-b border-hairline pb-2 text-lg font-bold">เมนู</h2>
        {menu.map((m) => {
          const q = cart[m.id] ?? 0;
          return (
            <div key={m.id} className={`flex items-center gap-3 border-b border-hairline py-4 ${m.sold_out ? "opacity-50" : ""}`}>
              {m.photo_url && <Image unoptimized src={m.photo_url} alt="" width={72} height={72} className="size-18 shrink-0 rounded-xl object-cover" />}
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{m.name}</div>
                {m.description && <div className="line-clamp-2 text-sm text-stone">{m.description}</div>}
                <div className="mt-0.5">{formatBaht(m.price_satang)}</div>
              </div>
              {m.sold_out ? (
                <span className="rounded-full bg-hairline px-3 py-1 text-sm">หมดแล้ว</span>
              ) : q ? (
                <div className="flex items-center gap-1 rounded-full bg-[var(--brand)] p-1 text-white">
                  <button type="button" aria-label={`ลด ${m.name}`} className="grid size-9 place-items-center rounded-full" onClick={() => setQty(m.id, q - 1)}><Icon name="minus" className="size-4" /></button>
                  <output className="w-6 text-center font-bold">{q}</output>
                  <button type="button" aria-label={`เพิ่ม ${m.name}`} className="grid size-9 place-items-center rounded-full" onClick={() => setQty(m.id, q + 1)}><Icon name="plus" className="size-4" /></button>
                </div>
              ) : (
                <button type="button" aria-label={`เพิ่ม ${m.name}`} className="grid size-11 place-items-center rounded-full border border-zinc-300 bg-white" onClick={() => setQty(m.id, 1)}><Icon name="plus" className="size-5" /></button>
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
        <h2 className="text-lg font-bold">เวลารับที่ร้าน</h2>
        {hasAvailableSlots ? (
          <>
            <div className="flex gap-2">
              <Chip selected={selectedDay === "today"} disabled={!hasTodaySlots} onClick={() => { setPickupDay("today"); setPickupAt(null); }}>วันนี้</Chip>
              <Chip selected={selectedDay === "tomorrow"} disabled={!hasTomorrowSlots} onClick={() => { setPickupDay("tomorrow"); setPickupAt(null); }}>พรุ่งนี้</Chip>
            </div>
            <div className="flex flex-wrap gap-2">
              {daySlots.map((s) => (
                <Chip key={s.at} selected={s.at === pickupAt} disabled={s.left === 0} onClick={() => setPickupAt(s.at)}>
                  {formatTime(s.at, timeZone)}<span className="ml-1.5 text-xs font-normal opacity-75">{s.left ? `เหลือ ${s.left}` : "เต็ม"}</span>
                </Chip>
              ))}
            </div>
          </>
        ) : (
          <p className="text-base text-stone">ยังไม่มีเวลารับที่ว่างใน 24 ชั่วโมงข้างหน้า</p>
        )}
        {errors?.items && <p className="text-sm text-red-600">{errors.items}</p>}
      </div>

      {paymentConfigured && <p className="text-sm text-stone">ชำระยอดเต็มผ่าน QR แล้วแนบสลิป ร้านตรวจยอดก่อนเริ่มทำอาหาร</p>}

      {count > 0 && pickupAt && <ContactFields slug={slug} saved={saved} values={contact} errors={errors} onChange={setContact} forget={saved?.canForget && <ForgetDeviceButton slug={slug} onForgotten={() => setContact({ ...emptyContact(null), consent: contact.consent })} />} />}

      <BottomBar>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm text-white/70">{count ? `${count} รายการ${pickupAt ? ` · รับ${selectedSlot?.day === "tomorrow" ? "พรุ่งนี้" : "วันนี้"} ${formatTime(pickupAt, timeZone)}` : ""}` : "ตะกร้าว่าง"}</div>
          <div className="text-lg font-bold">{formatBaht(total)}</div>
        </div>
        <PrimaryButton disabled={!paymentConfigured || !count || !pickupAt || pending} onClick={submit}>
          {pending ? "กำลังสั่ง…" : !paymentConfigured ? "ร้านยังไม่พร้อมรับชำระเงิน" : !count ? "เลือกเมนู" : !pickupAt ? "เลือกเวลารับ" : "สั่งและชำระเงิน"}
        </PrimaryButton>
      </BottomBar>
    </section>
  );
}
