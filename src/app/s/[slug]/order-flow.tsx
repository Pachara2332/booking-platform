"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { BottomBar, Chip, ContactFields, emptyContact, PrimaryButton } from "@/components/customer";
import type { SavedContact } from "@/lib/customer";
import { formatBaht } from "@/lib/money";
import { formatTime } from "@/lib/format";
import { ITEM_NOTE_MAX } from "@/lib/validation";
import { Icon } from "@/components/icons";
import { placeOrder } from "./actions";
import { ForgetDeviceButton } from "./forget-device";
import { PaymentPanel } from "./payment-panel";
import { CancelPolicy, cancelRule } from "./cancel-policy";
import { choiceInput, chosen, countIn, groupRule, lineKey, toggleChoice, unitPrice, type CartLine, type OptionGroup } from "@/lib/menu-options";

type Item = { id: string; name: string; description: string | null; price_satang: number; sold_out: boolean; photo_url: string | null; options: OptionGroup[] };

export function OrderFlow({
  slug,
  timeZone,
  menu,
  slots,
  paymentConfigured,
  cancelPolicy,
  saved,
}: {
  slug: string;
  timeZone: string;
  menu: Item[];
  slots: { at: string; left: number; day: "today" | "tomorrow" }[];
  paymentConfigured: boolean;
  cancelPolicy: string | null;
  saved: SavedContact | null;
}) {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [picking, setPicking] = useState<Item | null>(null);
  const [orderNote, setOrderNote] = useState("");
  const [pickupAt, setPickupAt] = useState<string | null>(null);
  const [contact, setContact] = useState(() => emptyContact(saved));
  const [errors, setErrors] = useState<Record<string, string>>();
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();
  const [placed, setPlaced] = useState<{ id: string; queueNo: number }>();
  const [pickupDay, setPickupDay] = useState<"today" | "tomorrow">("today");

  const items = new Map(menu.map((m) => [m.id, m]));
  const lines = cart.filter((l) => items.has(l.itemId));
  const count = lines.reduce((a, l) => a + l.qty, 0);
  const total = lines.reduce((sum, l) => sum + l.qty * unitPrice(items.get(l.itemId)!, l.choiceIds), 0);
  const hasTodaySlots = slots.some((s) => s.day === "today" && s.left > 0);
  const hasTomorrowSlots = slots.some((s) => s.day === "tomorrow" && s.left > 0);
  const hasAvailableSlots = hasTodaySlots || hasTomorrowSlots;
  const selectedDay = pickupDay === "today" && !hasTodaySlots && hasTomorrowSlots ? "tomorrow" : pickupDay === "tomorrow" && !hasTomorrowSlots && hasTodaySlots ? "today" : pickupDay;
  const daySlots = slots.filter((s) => s.day === selectedDay);
  const selectedSlot = slots.find((s) => s.at === pickupAt);
  const setLineQty = (key: string, q: number) => setCart((c) => c.map((l) => (l.key === key ? { ...l, qty: Math.max(0, Math.min(50, q)) } : l)).filter((l) => l.qty > 0));
  const addLine = (itemId: string, choiceIds: string[], note: string, qty: number) =>
    setCart((c) => {
      const key = lineKey(itemId, choiceIds, note);
      const found = c.find((l) => l.key === key);
      return found ? c.map((l) => (l.key === key ? { ...l, qty: Math.min(50, l.qty + qty) } : l)) : [...c, { key, itemId, choiceIds, note, qty }];
    });
  const plainQty = (id: string) => cart.find((l) => l.key === lineKey(id, [], ""))?.qty ?? 0;
  const setPlainQty = (id: string, q: number) => (plainQty(id) ? setLineQty(lineKey(id, [], ""), q) : addLine(id, [], "", q));

  function submit() {
    if (!pickupAt || !paymentConfigured) return;
    setMessage(undefined);
    start(async () => {
      const orderItems = lines.map((l) => ({ menuItemId: l.itemId, qty: l.qty, choiceIds: l.choiceIds, note: l.note }));
      const r = await placeOrder(slug, { pickupAt, notes: orderNote.trim() ? [orderNote.trim()] : [], items: orderItems, name: contact.name, phone: contact.useSaved ? "" : contact.phone, consent: contact.consent, useSavedPhone: contact.useSaved, rememberContact: contact.remember });
      if (r.ok) {
        setPlaced(r.data);
        return;
      }
      setErrors(r.errors);
      setMessage(r.message);
      document.getElementById(r.errors ? "order-contact" : "order-message")?.scrollIntoView({ behavior: "smooth", block: "start" });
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
      {message && <p id="order-message" className="scroll-mt-4 rounded-2xl bg-amber-50 p-4 text-base text-amber-900">{message}</p>}
      {!paymentConfigured && <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">ร้านยังไม่ได้ตั้งค่ารับชำระเงินออนไลน์ จึงยังสั่งอาหารผ่านระบบนี้ไม่ได้</p>}
      {paymentConfigured && !hasAvailableSlots && <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">ตอนนี้ร้านยังไม่มีเวลารับที่ว่างใน 24 ชั่วโมงข้างหน้า ดูเวลาเปิดร้านด้านบน แล้วกลับมาสั่งใหม่</p>}

      <div className="grid">
        <h2 className="border-b border-hairline pb-2 text-lg font-bold">เมนู</h2>
        {menu.map((m) => {
          if (m.options.length) {
            const inCart = lines.filter((l) => l.itemId === m.id).reduce((a, l) => a + l.qty, 0);
            return (
              <button key={m.id} type="button" disabled={m.sold_out} aria-haspopup="dialog" onClick={() => setPicking(m)} className={`flex w-full items-center gap-3 border-b border-hairline py-4 text-left ${m.sold_out ? "opacity-50" : ""}`}>
                {m.photo_url && <Image unoptimized src={m.photo_url} alt="" width={72} height={72} className="size-18 shrink-0 rounded-xl object-cover" />}
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{m.name}</div>
                  {m.description && <div className="line-clamp-2 text-sm text-stone">{m.description}</div>}
                  <div className="mt-0.5">{formatBaht(m.price_satang)}{inCart > 0 && <span className="ml-2 text-sm font-semibold text-[var(--brand)]">ในตะกร้า {inCart}</span>}</div>
                </div>
                {m.sold_out ? (
                  <span className="rounded-full bg-hairline px-3 py-1 text-sm">หมดแล้ว</span>
                ) : (
                  <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full border border-zinc-300 bg-white"><Icon name="plus" className="size-5" /></span>
                )}
              </button>
            );
          }
          const q = plainQty(m.id);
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
                  <button type="button" aria-label={`ลด ${m.name}`} className="grid size-9 place-items-center rounded-full" onClick={() => setPlainQty(m.id, q - 1)}><Icon name="minus" className="size-4" /></button>
                  <output className="w-6 text-center font-bold">{q}</output>
                  <button type="button" aria-label={`เพิ่ม ${m.name}`} className="grid size-9 place-items-center rounded-full" onClick={() => setPlainQty(m.id, q + 1)}><Icon name="plus" className="size-4" /></button>
                </div>
              ) : (
                <button type="button" aria-label={`เพิ่ม ${m.name}`} className="grid size-11 place-items-center rounded-full border border-zinc-300 bg-white" onClick={() => setPlainQty(m.id, 1)}><Icon name="plus" className="size-5" /></button>
              )}
            </div>
          );
        })}
      </div>

      {lines.length > 0 && (
        <div className="grid">
          <h2 className="border-b border-hairline pb-2 text-lg font-bold">ตะกร้า</h2>
          {lines.map((l) => {
            const m = items.get(l.itemId)!;
            const opts = chosen(m, l.choiceIds);
            return (
              <div key={l.key} className="flex items-center gap-3 border-b border-hairline py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{m.name}</div>
                  {opts.length > 0 && <div className="text-sm text-stone">{opts.map((c) => c.name).join(", ")}</div>}
                  {l.note && <div className="text-sm text-stone">หมายเหตุ: {l.note}</div>}
                  <div className="mt-0.5">{formatBaht(l.qty * unitPrice(m, l.choiceIds))}</div>
                </div>
                <div className="flex items-center gap-1 rounded-full border border-zinc-300 p-1">
                  <button type="button" aria-label={`ลด ${m.name} ในตะกร้า`} className="grid size-9 place-items-center rounded-full" onClick={() => setLineQty(l.key, l.qty - 1)}><Icon name="minus" className="size-4" /></button>
                  <output className="w-6 text-center font-bold">{l.qty}</output>
                  <button type="button" aria-label={`เพิ่ม ${m.name} ในตะกร้า`} className="grid size-9 place-items-center rounded-full" onClick={() => setLineQty(l.key, l.qty + 1)}><Icon name="plus" className="size-4" /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <label className="grid gap-2">
        <span className="text-lg font-bold">หมายเหตุถึงร้าน <span className="text-sm font-normal text-stone">(ไม่บังคับ)</span></span>
        <textarea value={orderNote} onChange={(e) => setOrderNote(e.target.value)} maxLength={ITEM_NOTE_MAX} rows={2} placeholder="เช่น ขอช้อนส้อม แยกน้ำจิ้ม" className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base" />
      </label>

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

      {count > 0 && pickupAt && <div id="order-contact" className="scroll-mt-4"><ContactFields slug={slug} saved={saved} values={contact} errors={errors} onChange={setContact} forget={saved?.canForget && <ForgetDeviceButton slug={slug} onForgotten={() => setContact({ ...emptyContact(null), consent: contact.consent })} />} /></div>}
      {count > 0 && pickupAt && <CancelPolicy rule={cancelRule("food", 0, paymentConfigured)} policy={cancelPolicy} />}

      {picking && <OptionSheet key={picking.id} item={picking} onClose={() => setPicking(null)} onAdd={(choiceIds, note, qty) => addLine(picking.id, choiceIds, note, qty)} />}

      <BottomBar>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm text-white/70">{count ? `${count} รายการ${pickupAt ? ` · รับ${selectedSlot?.day === "tomorrow" ? "พรุ่งนี้" : "วันนี้"} ${formatTime(pickupAt, timeZone)}` : ""}` : "ตะกร้าว่าง"}</div>
          <div className="text-lg font-bold">{formatBaht(total)}</div>
        </div>
        <PrimaryButton disabled={!paymentConfigured || !count || !pickupAt || pending} onClick={submit}>
          {pending ? "กำลังสั่ง…" : !paymentConfigured ? "ร้านยังไม่พร้อมรับชำระเงิน" : !hasAvailableSlots ? "ยังไม่มีเวลารับ" : !count ? "เลือกเมนู" : !pickupAt ? "เลือกเวลารับ" : "สั่งและชำระเงิน"}
        </PrimaryButton>
      </BottomBar>
    </section>
  );
}

function OptionSheet({ item, onClose, onAdd }: { item: Item; onClose: () => void; onAdd: (choiceIds: string[], note: string, qty: number) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [qty, setQty] = useState(1);
  const titleId = `option-title-${item.id}`;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const ready = item.options.every((g) => countIn(g, picked) >= g.min && countIn(g, picked) <= g.max);
  const toggle = (g: OptionGroup, id: string) => setPicked((p) => toggleChoice(p, g, id));

  function add() {
    if (!ready) return;
    onAdd(picked, note.trim(), qty);
    ref.current?.close();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-2xl bg-white p-0 text-night backdrop:bg-black/50"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-start gap-3 border-b border-hairline p-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg font-bold">{item.name}</h2>
            <div className="text-sm text-stone">{formatBaht(item.price_satang)}</div>
          </div>
          <button type="button" aria-label="ปิด" className="grid size-11 shrink-0 place-items-center rounded-full border border-zinc-300" onClick={() => ref.current?.close()}><Icon name="plus" className="size-5 rotate-45" /></button>
        </div>
        <div className="grid gap-5 overflow-y-auto overscroll-contain p-4">
          {item.options.map((g) => {
            const full = g.max > 1 && countIn(g, picked) >= g.max;
            return (
              <fieldset key={g.id} className="grid gap-1">
                <legend className="mb-1 flex w-full items-baseline justify-between gap-2 font-semibold">
                  <span>{g.name}</span>
                  <span className={`text-sm font-normal ${g.min > 0 && countIn(g, picked) < g.min ? "text-red-600" : "text-stone"}`}>{groupRule(g)}</span>
                </legend>
                {g.choices.map((c) => {
                  const on = picked.includes(c.id);
                  return (
                    <label key={c.id} className={`flex min-h-11 items-center gap-3 rounded-xl px-1 ${c.sold_out || (full && !on) ? "opacity-50" : ""}`}>
                      <input type={choiceInput(g)} name={`group-${g.id}`} checked={on} disabled={c.sold_out || (full && !on)} onChange={() => toggle(g, c.id)} className="size-5 shrink-0 accent-[var(--brand)]" />
                      <span className="min-w-0 flex-1">{c.name}</span>
                      <span className="shrink-0 text-sm text-stone">{c.sold_out ? "หมด" : c.price_satang ? `+${formatBaht(c.price_satang)}` : ""}</span>
                    </label>
                  );
                })}
              </fieldset>
            );
          })}
          <label className="grid gap-1.5">
            <span className="font-semibold">หมายเหตุถึงร้าน (ไม่บังคับ)</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={ITEM_NOTE_MAX} rows={2} placeholder="เช่น ไม่ใส่ถั่ว" className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-base" />
          </label>
        </div>
        <div className="flex items-center gap-3 border-t border-hairline p-4">
          <div className="flex items-center gap-1 rounded-full border border-zinc-300 p-1">
            <button type="button" aria-label="ลดจำนวน" disabled={qty <= 1} className="grid size-9 place-items-center rounded-full disabled:opacity-40" onClick={() => setQty((q) => Math.max(1, q - 1))}><Icon name="minus" className="size-4" /></button>
            <output aria-label="จำนวน" className="w-6 text-center font-bold">{qty}</output>
            <button type="button" aria-label="เพิ่มจำนวน" disabled={qty >= 50} className="grid size-9 place-items-center rounded-full disabled:opacity-40" onClick={() => setQty((q) => Math.min(50, q + 1))}><Icon name="plus" className="size-4" /></button>
          </div>
          <button type="button" disabled={!ready} onClick={add} className="min-h-12 flex-1 rounded-full bg-[var(--brand)] px-4 font-semibold text-white disabled:opacity-50">
            {ready ? `ใส่ตะกร้า ${formatBaht(qty * unitPrice(item, picked))}` : "เลือกตัวเลือกให้ครบ"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
