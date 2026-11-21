"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Icon } from "@/components/icons";
import { inputClass } from "@/components/form";
import { ConfirmButton, modalClass } from "@/components/confirm-dialog";
import { formatBaht, parseBahtToSatang } from "@/lib/money";
import { ITEM_NOTE_MAX } from "@/lib/validation";
import { choiceInput, chosen, countIn, groupRule, lineKey, toggleChoice, unitPrice, type CartLine, type OptionGroup } from "@/lib/menu-options";
import { cancelCounterOrder, counterPromptPayQr, createCounterOrder, recordCounterPayment } from "./actions";

type Item = { id: string; name: string; price_satang: number; sold_out: boolean; photo_url: string | null; options: OptionGroup[] };
type Method = "cash" | "promptpay";
type Payment = { method: Method; amount_satang: number; change_satang: number | null };
export type OpenOrder = { id: string; queue_no: number; day: string | null; total_satang: number; items: { name: string; qty: number; options: string[]; note: string | null }[]; payments: Payment[] };

const QUICK = [10000, 50000, 100000];
const METHOD_LABEL: Record<Method, string> = { cash: "เงินสด", promptpay: "พร้อมเพย์" };
const primary = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-strong disabled:opacity-60";
const secondary = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-base font-semibold text-ink disabled:opacity-60";

function bahtText(satang: number) {
  return satang % 100 ? (satang / 100).toFixed(2) : String(satang / 100);
}

export function Counter({ slug, menu, open, promptPay }: { slug: string; menu: Item[]; open: OpenOrder[]; promptPay: boolean }) {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [picking, setPicking] = useState<Item | null>(null);
  const [order, setOrder] = useState<OpenOrder | null>(null);
  const [done, setDone] = useState<{ queueNo: number; change: number } | null>(null);
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();

  const items = new Map(menu.map((m) => [m.id, m]));
  const lines = cart.filter((l) => items.has(l.itemId));
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = lines.reduce((s, l) => s + l.qty * unitPrice(items.get(l.itemId)!, l.choiceIds), 0);
  const setLineQty = (key: string, q: number) => setCart((c) => c.map((l) => (l.key === key ? { ...l, qty: Math.max(0, Math.min(50, q)) } : l)).filter((l) => l.qty > 0));
  const addLine = (itemId: string, choiceIds: string[], note: string, qty: number) =>
    setCart((c) => {
      const key = lineKey(itemId, choiceIds, note);
      const found = c.find((l) => l.key === key);
      return found ? c.map((l) => (l.key === key ? { ...l, qty: Math.min(50, l.qty + qty) } : l)) : [...c, { key, itemId, choiceIds, note, qty }];
    });
  const plainQty = (id: string) => cart.find((l) => l.key === lineKey(id, [], ""))?.qty ?? 0;
  const setPlainQty = (id: string, q: number) => (plainQty(id) ? setLineQty(lineKey(id, [], ""), q) : addLine(id, [], "", q));

  function checkout() {
    setMessage(undefined);
    start(async () => {
      const r = await createCounterOrder(slug, lines.map((l) => ({ menuItemId: l.itemId, qty: l.qty, choiceIds: l.choiceIds, note: l.note })));
      router.refresh();
      if (!r.ok) {
        setMessage(r.message);
        return;
      }
      setCart([]);
      if (r.data.paid) setDone({ queueNo: r.data.queueNo, change: 0 });
      else setOrder({ id: r.data.id, queue_no: r.data.queueNo, day: null, total_satang: r.data.totalSatang, items: lines.map((l) => ({ name: items.get(l.itemId)!.name, qty: l.qty, options: chosen(items.get(l.itemId)!, l.choiceIds).map((c) => c.name), note: l.note || null })), payments: [] });
    });
  }

  if (done) {
    return (
      <section className="mx-auto grid w-full max-w-md gap-4 rounded-2xl border border-line bg-white p-6 text-center">
        <p className="text-base font-semibold text-ok-ink">ชำระครบแล้ว ส่งเข้าครัวแล้ว</p>
        <p className="text-base text-muted">คิว</p>
        <p className="text-7xl font-bold tabular-nums text-ink">#{done.queueNo}</p>
        {done.change > 0 && (
          <p className="rounded-xl bg-amber-50 p-4 text-2xl font-bold text-amber-900">ทอนเงิน {formatBaht(done.change)}</p>
        )}
        <button type="button" onClick={() => setDone(null)} className={primary}>
          <Icon name="plus" />
          ออเดอร์ใหม่
        </button>
      </section>
    );
  }

  if (order) {
    return (
      <PayPanel
        key={order.id}
        slug={slug}
        order={order}
        promptPay={promptPay}
        onChange={setOrder}
        onPaid={(change) => {
          setOrder(null);
          setDone({ queueNo: order.queue_no, change });
          router.refresh();
        }}
        onClose={() => {
          setOrder(null);
          router.refresh();
        }}
      />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <section className="grid min-w-0 gap-3">
        {open.length > 0 && (
          <div className="grid gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-base font-semibold text-amber-900">ออเดอร์หน้าร้านที่ยังชำระไม่ครบ</p>
            <div className="flex flex-wrap gap-2">
              {open.map((o) => (
                <button key={o.id} type="button" onClick={() => setOrder(o)} className="min-h-11 rounded-xl border border-amber-300 bg-white px-3 text-base font-semibold text-amber-900">
                  #{o.queue_no}{o.day ? ` · ${o.day}` : ""} · ค้าง {formatBaht(o.total_satang - o.payments.reduce((s, p) => s + p.amount_satang, 0))}
                </button>
              ))}
            </div>
          </div>
        )}
        {message && <p role="alert" className="rounded-xl bg-red-50 p-3 text-base font-medium text-red-700">{message}</p>}
        {!menu.length && <p className="rounded-2xl border border-line bg-white p-4 text-base text-muted">ยังไม่มีเมนูที่เปิดขาย เพิ่มได้ที่หน้าเมนู</p>}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {menu.map((m) => {
            const qty = m.options.length ? lines.filter((l) => l.itemId === m.id).reduce((s, l) => s + l.qty, 0) : plainQty(m.id);
            return (
              <li key={m.id} className={`grid min-w-0 content-start overflow-hidden rounded-2xl border bg-white ${qty ? "border-brand ring-2 ring-brand/30" : "border-line"} ${m.sold_out ? "opacity-50" : ""}`}>
                <button
                  type="button"
                  disabled={m.sold_out}
                  onClick={() => (m.options.length ? setPicking(m) : setPlainQty(m.id, qty + 1))}
                  aria-label={m.options.length ? `เลือกตัวเลือก ${m.name}` : `เพิ่ม ${m.name}`}
                  aria-haspopup={m.options.length ? "dialog" : undefined}
                  className="grid min-w-0 text-left"
                >
                  {m.photo_url
                    ? <Image unoptimized src={m.photo_url} alt="" width={240} height={160} className="aspect-[3/2] w-full object-cover" />
                    : <span className="grid aspect-[3/2] w-full place-items-center bg-canvas text-muted"><Icon name="utensils" className="size-8" /></span>}
                  <span className="grid gap-0.5 p-3">
                    <span className="line-clamp-2 text-base font-semibold text-ink">{m.name}</span>
                    <span className="text-base text-muted">{m.sold_out ? "หมด" : formatBaht(m.price_satang)}</span>
                    {m.options.length > 0 && !m.sold_out && <span className="text-sm font-medium text-brand-strong">{qty ? `ในตะกร้า ${qty} · แตะเพื่อเพิ่ม` : "มีตัวเลือก"}</span>}
                  </span>
                </button>
                {qty > 0 && !m.options.length && (
                  <div className="flex items-center justify-between gap-2 border-t border-line p-2">
                    <button type="button" onClick={() => setPlainQty(m.id, qty - 1)} aria-label={`ลด ${m.name}`} className="grid size-11 place-items-center rounded-xl border border-line text-ink">
                      <Icon name="minus" />
                    </button>
                    <span className="text-lg font-bold tabular-nums">{qty}</span>
                    <button type="button" onClick={() => setPlainQty(m.id, qty + 1)} aria-label={`เพิ่ม ${m.name}`} className="grid size-11 place-items-center rounded-xl border border-line text-ink">
                      <Icon name="plus" />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {count > 0 && (
          <a href="#counter-cart" className="sticky bottom-2 flex min-h-12 items-center justify-between gap-2 rounded-xl bg-brand px-4 text-base font-bold text-white shadow-lg lg:hidden">
            <span>ดูตะกร้า {count} รายการ</span>
            <span className="tabular-nums">{formatBaht(total)}</span>
          </a>
        )}
      </section>

      <aside id="counter-cart" className="grid scroll-mt-20 gap-3 rounded-2xl border border-line bg-white p-4 lg:sticky lg:top-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-ink">ตะกร้า</h2>
          {count > 0 && <button type="button" onClick={() => setCart([])} className="min-h-11 px-2 text-base font-medium text-muted">ล้าง</button>}
        </div>
        {!lines.length && <p className="text-base text-muted">แตะเมนูเพื่อเพิ่มลงตะกร้า</p>}
        <ul className="grid gap-2">
          {lines.map((l) => {
            const m = items.get(l.itemId)!;
            const opts = chosen(m, l.choiceIds);
            return (
              <li key={l.key} className="grid gap-1 border-b border-line pb-2 text-base last:border-b-0">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0"><b className="text-brand-strong">{l.qty}×</b> {m.name}</span>
                  <span className="shrink-0 tabular-nums">{formatBaht(l.qty * unitPrice(m, l.choiceIds))}</span>
                </div>
                {opts.length > 0 && <p className="text-sm text-muted">{opts.map((c) => c.name).join(", ")}</p>}
                {l.note && <p className="text-sm text-muted">หมายเหตุ: {l.note}</p>}
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setLineQty(l.key, l.qty - 1)} aria-label={`ลด ${m.name} ในตะกร้า`} className="grid size-11 place-items-center rounded-xl border border-line text-ink">
                    <Icon name="minus" />
                  </button>
                  <button type="button" onClick={() => setLineQty(l.key, l.qty + 1)} aria-label={`เพิ่ม ${m.name} ในตะกร้า`} className="grid size-11 place-items-center rounded-xl border border-line text-ink">
                    <Icon name="plus" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="sticky bottom-2 grid gap-2 rounded-xl bg-white pt-2 lg:static">
          <p className="flex items-baseline justify-between border-t border-line pt-3 text-lg font-bold">
            <span>รวม {count} รายการ</span>
            <span className="tabular-nums">{formatBaht(total)}</span>
          </p>
          <button type="button" disabled={!count || pending} onClick={checkout} className={primary}>
            {pending ? "กำลังสร้างออเดอร์…" : "ชำระเงิน"}
          </button>
        </div>
      </aside>
      {picking && <OptionPicker key={picking.id} item={picking} onClose={() => setPicking(null)} onAdd={(choiceIds, note, qty) => addLine(picking.id, choiceIds, note, qty)} />}
    </div>
  );
}

function OptionPicker({ item, onClose, onAdd }: { item: Item; onClose: () => void; onAdd: (choiceIds: string[], note: string, qty: number) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [qty, setQty] = useState(1);
  const titleId = `counter-option-title-${item.id}`;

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
      className={`${modalClass} max-w-md`}
    >
      <div className="flex items-start gap-3 border-b border-line p-4">
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-lg font-bold text-ink">{item.name}</h2>
          <p className="text-base text-muted">{formatBaht(item.price_satang)}</p>
        </div>
        <button type="button" aria-label="ปิด" onClick={() => ref.current?.close()} className="grid size-11 shrink-0 place-items-center rounded-xl border border-line text-ink">
          <Icon name="plus" className="size-5 rotate-45" />
        </button>
      </div>
      <div className="grid gap-5 p-4">
        {item.options.map((g) => {
          const full = g.max > 1 && countIn(g, picked) >= g.max;
          return (
            <fieldset key={g.id} className="grid gap-1">
              <legend className="mb-1 flex w-full items-baseline justify-between gap-2 text-base font-semibold text-ink">
                <span>{g.name}</span>
                <span className={`text-sm font-normal ${g.min > 0 && countIn(g, picked) < g.min ? "text-red-700" : "text-muted"}`}>{groupRule(g)}</span>
              </legend>
              {g.choices.map((c) => {
                const on = picked.includes(c.id);
                return (
                  <label key={c.id} className={`flex min-h-11 items-center gap-3 rounded-xl px-1 text-base ${c.sold_out || (full && !on) ? "opacity-50" : ""}`}>
                    <input type={choiceInput(g)} name={`counter-group-${g.id}`} checked={on} disabled={c.sold_out || (full && !on)} onChange={() => toggle(g, c.id)} className="size-5 shrink-0 accent-brand" />
                    <span className="min-w-0 flex-1 text-ink">{c.name}</span>
                    <span className="shrink-0 text-sm text-muted">{c.sold_out ? "หมด" : c.price_satang ? `+${formatBaht(c.price_satang)}` : ""}</span>
                  </label>
                );
              })}
            </fieldset>
          );
        })}
        <label className="grid gap-1.5 text-base">
          <span className="font-semibold text-ink">หมายเหตุ (ไม่บังคับ)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={ITEM_NOTE_MAX} rows={2} placeholder="เช่น ไม่ใส่ถั่ว" className={inputClass} />
        </label>
      </div>
      <div className="sticky bottom-0 flex items-center gap-3 border-t border-line bg-white p-4">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="ลดจำนวน" disabled={qty <= 1} onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid size-11 place-items-center rounded-xl border border-line text-ink disabled:opacity-40">
            <Icon name="minus" />
          </button>
          <output aria-label="จำนวน" className="w-8 text-center text-lg font-bold tabular-nums">{qty}</output>
          <button type="button" aria-label="เพิ่มจำนวน" disabled={qty >= 50} onClick={() => setQty((q) => Math.min(50, q + 1))} className="grid size-11 place-items-center rounded-xl border border-line text-ink disabled:opacity-40">
            <Icon name="plus" />
          </button>
        </div>
        <button type="button" disabled={!ready} onClick={add} className={`${primary} flex-1`}>
          {ready ? `ใส่ตะกร้า ${formatBaht(qty * unitPrice(item, picked))}` : "เลือกตัวเลือกให้ครบ"}
        </button>
      </div>
    </dialog>
  );
}

function PayPanel({
  slug,
  order,
  promptPay,
  onChange,
  onPaid,
  onClose,
}: {
  slug: string;
  order: OpenOrder;
  promptPay: boolean;
  onChange: (order: OpenOrder) => void;
  onPaid: (change: number) => void;
  onClose: () => void;
}) {
  const paid = order.payments.reduce((s, p) => s + p.amount_satang, 0);
  const balance = order.total_satang - paid;
  const [method, setMethod] = useState<Method>("cash");
  const [amountText, setAmountText] = useState(bahtText(balance));
  const [receivedText, setReceivedText] = useState("");
  const [qr, setQr] = useState<{ svg: string; amount: number } | null>(null);
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();

  const parsed = parseBahtToSatang(amountText);
  const amount = parsed !== null && parsed > 0 && parsed <= balance ? parsed : null;
  const received = receivedText ? parseBahtToSatang(receivedText) : amount;
  const change = amount !== null && received !== null && received >= amount ? received - amount : null;

  function pickMethod(next: Method) {
    setMethod(next);
    setQr(null);
    setMessage(undefined);
  }

  function changeAmount(text: string) {
    setAmountText(text);
    setQr(null);
  }

  function record(payMethod: Method, value: number, cash: number | null) {
    setMessage(undefined);
    start(async () => {
      const r = await recordCounterPayment(slug, { orderId: order.id, method: payMethod, amountSatang: value, receivedSatang: cash });
      if (!r.ok) {
        setMessage(r.message);
        return;
      }
      const changeGiven = cash === null ? 0 : cash - value;
      if (r.data.paid) {
        onPaid(changeGiven);
        return;
      }
      onChange({ ...order, payments: [...order.payments, { method: payMethod, amount_satang: value, change_satang: cash === null ? null : changeGiven }] });
      setAmountText(bahtText(balance - value));
      setReceivedText("");
      setQr(null);
      setMessage(changeGiven > 0 ? `รับเงินแล้ว ทอน ${formatBaht(changeGiven)}` : "รับเงินแล้ว");
    });
  }

  function showQr() {
    if (amount === null) return;
    setMessage(undefined);
    start(async () => {
      const r = await counterPromptPayQr(slug, amount);
      if (r.ok) setQr({ svg: r.data, amount });
      else setMessage(r.message);
    });
  }

  async function cancel() {
    setMessage(undefined);
    const r = await cancelCounterOrder(slug, order.id);
    if (r.ok) onClose();
    else setMessage(r.message);
  }

  return (
    <div className="mx-auto grid w-full max-w-xl gap-4">
      <button type="button" onClick={onClose} className="justify-self-start text-base font-medium text-brand-strong">← กลับไปหน้าขาย</button>
      <section className="grid gap-3 rounded-2xl border border-line bg-white p-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-bold text-ink">คิว #{order.queue_no}{order.day ? ` · ${order.day}` : ""}</h2>
          <span className="text-base text-muted">ยอดรวม {formatBaht(order.total_satang)}</span>
        </div>
        <ul className="grid gap-1 text-base text-ink">
          {order.items.map((i, k) => (
            <li key={k}>
              <b>{i.qty}×</b> {i.name}
              {i.options.length > 0 && <span className="block pl-6 text-sm text-muted">{i.options.join(", ")}</span>}
              {i.note && <span className="block pl-6 text-sm text-muted">หมายเหตุ: {i.note}</span>}
            </li>
          ))}
        </ul>
        {order.payments.length > 0 && (
          <ul className="grid gap-1 border-t border-line pt-2 text-base">
            {order.payments.map((p, k) => (
              <li key={k} className="flex justify-between gap-2">
                <span>{METHOD_LABEL[p.method]}{p.change_satang ? ` · ทอน ${formatBaht(p.change_satang)}` : ""}</span>
                <span className="tabular-nums">{formatBaht(p.amount_satang)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="flex items-baseline justify-between rounded-xl bg-canvas p-3 text-xl font-bold">
          <span>ค้างชำระ</span>
          <span className="tabular-nums text-attention">{formatBaht(balance)}</span>
        </p>
      </section>

      <section className="grid gap-4 rounded-2xl border border-line bg-white p-4">
        <div className={`grid gap-2 ${promptPay ? "grid-cols-2" : "grid-cols-1"}`} role="group" aria-label="วิธีชำระ">
          {(promptPay ? (["cash", "promptpay"] as const) : (["cash"] as const)).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => pickMethod(m)}
              className={`min-h-12 rounded-xl border text-base font-semibold ${method === m ? "border-brand bg-brand-soft text-brand-strong" : "border-line bg-white text-ink"}`}
            >
              {METHOD_LABEL[m]}
            </button>
          ))}
        </div>

        <label className="grid gap-1.5 text-base">
          <span className="font-medium text-ink">ยอดที่รับรอบนี้ (บาท)</span>
          <input inputMode="decimal" value={amountText} onChange={(e) => changeAmount(e.target.value)} className={`${inputClass} text-lg font-semibold tabular-nums`} />
          <span className="text-muted">แบ่งจ่ายได้ ใส่ยอดน้อยกว่ายอดค้าง แล้วรับส่วนที่เหลือรอบถัดไป</span>
        </label>
        {amount === null && amountText !== "" && <p className="text-base font-medium text-red-700">ยอดต้องมากกว่า 0 และไม่เกิน {formatBaht(balance)}</p>}

        {method === "cash" ? (
          <div className="grid gap-3">
            <label className="grid gap-1.5 text-base">
              <span className="font-medium text-ink">รับเงินมา (บาท)</span>
              <input inputMode="decimal" value={receivedText} placeholder={amount === null ? "" : bahtText(amount)} onChange={(e) => setReceivedText(e.target.value)} className={`${inputClass} text-lg font-semibold tabular-nums`} />
            </label>
            <div className="grid grid-cols-4 gap-2">
              <button type="button" disabled={amount === null} onClick={() => amount !== null && setReceivedText(bahtText(amount))} className={secondary}>พอดี</button>
              {QUICK.map((q) => (
                <button key={q} type="button" disabled={amount === null || q < amount} onClick={() => setReceivedText(bahtText(q))} className={secondary}>{q / 100}</button>
              ))}
            </div>
            <p className="flex items-baseline justify-between rounded-xl bg-amber-50 p-3 text-2xl font-bold text-amber-900">
              <span>เงินทอน</span>
              <span className="tabular-nums">{change === null ? "-" : formatBaht(change)}</span>
            </p>
            <button type="button" disabled={pending || amount === null || change === null} onClick={() => amount !== null && change !== null && record("cash", amount, amount + change)} className={primary}>
              {pending ? "กำลังบันทึก…" : `รับเงินสด ${amount === null ? "" : formatBaht(amount)}`}
            </button>
          </div>
        ) : qr ? (
          <div className="grid justify-items-center gap-3">
            <p className="text-2xl font-bold tabular-nums text-ink">{formatBaht(qr.amount)}</p>
            <div className="w-full max-w-xs rounded-2xl border border-line bg-white p-3 [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr.svg }} />
            <p className="text-center text-base text-muted">ให้ลูกค้าสแกนจากแอปธนาคาร แล้วกดยืนยันเมื่อเห็นเงินเข้าบัญชีร้าน</p>
            <button type="button" disabled={pending} onClick={() => record("promptpay", qr.amount, null)} className={`${primary} w-full`}>
              {pending ? "กำลังบันทึก…" : "ได้รับเงินแล้ว"}
            </button>
          </div>
        ) : (
          <button type="button" disabled={pending || amount === null} onClick={showQr} className={primary}>
            {pending ? "กำลังสร้าง QR…" : `แสดง QR พร้อมเพย์ ${amount === null ? "" : formatBaht(amount)}`}
          </button>
        )}
        {message && <p role="status" className="rounded-xl bg-canvas p-3 text-base font-medium text-ink">{message}</p>}
      </section>

      <section className="grid gap-2">
        <ConfirmButton
          title={`ยกเลิกออเดอร์คิว #${order.queue_no}?`}
          description={paid > 0 ? `รับเงินไปแล้ว ${formatBaht(paid)} ต้องคืนเงินให้ลูกค้าเอง` : undefined}
          confirmLabel="ยืนยันยกเลิก"
          disabled={pending}
          onConfirm={cancel}
          className="justify-self-center min-h-11 px-3 text-base font-medium text-red-700 disabled:opacity-60"
        >
          ยกเลิกออเดอร์นี้
        </ConfirmButton>
      </section>
    </div>
  );
}
