"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { formatBaht } from "@/lib/money";
import { formatTime } from "@/lib/format";
import { setOrderStatus, setSoldOut } from "../ops-actions";

type Order = {
  id: string;
  queue_no: number;
  pickup_at: string;
  status: string;
  pay_method: string;
  source: string;
  notes: string[];
  total_satang: number;
  created_at: string;
  updated_at: string;
  customers: { display_name: string | null; phone: string | null } | null;
  order_items: { name_snapshot: string; qty: number; options: { name: string }[] | null; note: string | null }[];
};

const NEXT: Record<string, [string, string, string]> = {
  wait: ["cooking", "เริ่มทำ", "bg-amber-600"],
  cooking: ["ready", "พร้อมรับ", "bg-green-600"],
  ready: ["picked", "ลูกค้ารับแล้ว", "bg-zinc-600"],
};
const UNDO: Record<string, string> = { cooking: "wait", ready: "cooking", picked: "ready" };
const LABEL: Record<string, string> = { wait: "รอทำ", cooking: "กำลังทำ", ready: "พร้อมรับ", picked: "รับแล้ว", pending_payment: "รอชำระ", cancelled: "ยกเลิก" };

export function KitchenBoard({
  slug,
  shopId,
  timeZone,
  capacity,
  orders,
  menu,
}: {
  slug: string;
  shopId: string;
  timeZone: string;
  capacity: number;
  orders: Order[];
  menu: { id: string; name: string; sold_out: boolean }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  const [live, setLive] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10000);
    const first = setTimeout(() => setNow(Date.now()), 0);
    return () => {
      clearInterval(t);
      clearTimeout(first);
    };
  }, []);

  useEffect(() => {
    const supabase = supabaseBrowser();
    const channel = supabase
      .channel(`kitchen-${shopId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `shop_id=eq.${shopId}` }, () => router.refresh())
      .subscribe((status) => setLive(status === "SUBSCRIBED"));
    const fallback = setInterval(() => router.refresh(), 30000);
    return () => {
      clearInterval(fallback);
      supabase.removeChannel(channel);
    };
  }, [shopId, router]);

  function act(fn: () => Promise<{ ok: boolean; message?: string }>) {
    setMessage(undefined);
    start(async () => {
      const r = await fn();
      if (!r.ok) setMessage(r.message);
      router.refresh();
    });
  }

  const visible = orders.filter((o) => o.status !== "pending_payment");
  const active = visible.filter((o) => o.status === "wait" || o.status === "cooking");
  const shelf = visible.filter((o) => o.status === "ready");
  const picked = visible.filter((o) => o.status === "picked").length;
  const cancelled = visible.filter((o) => o.status === "cancelled");
  const sales = visible.filter((o) => o.status !== "cancelled").reduce((s, o) => s + o.total_satang, 0);
  const walkIns = active.filter((o) => o.source === "walkin");
  const times = Array.from(new Set(active.filter((o) => o.source !== "walkin").map((o) => o.pickup_at))).sort();
  const fresh = (o: Order) => now !== null && o.status === "wait" && now - new Date(o.source === "walkin" ? o.updated_at : o.created_at).getTime() < 10 * 60000;

  return (
    <div className="-mx-4 grid gap-4 bg-zinc-950 p-4 text-zinc-100 sm:-mx-6 sm:rounded-2xl">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-2xl font-bold tabular-nums">{now === null ? "" : formatTime(new Date(now).toISOString(), timeZone)}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs ${live ? "bg-green-900 text-green-300" : "bg-zinc-800 text-zinc-400"}`}>
          {live ? "อัปเดตอัตโนมัติ" : "กำลังเชื่อมต่อ…"}
        </span>
        <span className="flex-1" />
        <span className="text-sm text-zinc-400">ยอดขายวันนี้ <b className="text-white">{formatBaht(sales)}</b> · รับแล้ว {picked}</span>
      </div>
      {message && <p className="rounded-xl bg-red-900 p-3 text-sm">{message}</p>}
      {cancelled.length > 0 && (
        <p className="rounded-xl bg-red-950 p-3 text-sm text-red-200">ยกเลิกวันนี้: {cancelled.map((o) => `#${o.queue_no}`).join(", ")}</p>
      )}

      <div className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        {walkIns.length > 0 && (
          <section className="grid content-start gap-2 rounded-2xl bg-zinc-900 p-3">
            <h3 className="flex justify-between font-semibold">หน้าร้าน <span className="text-sm text-zinc-400">{walkIns.length}</span></h3>
            {walkIns.map((o) => (
              <Ticket key={o.id} o={o} fresh={fresh(o)} pending={pending} onNext={(s) => act(() => setOrderStatus(slug, o.id, s))} onUndo={(s) => act(() => setOrderStatus(slug, o.id, s))} />
            ))}
          </section>
        )}
        {times.map((t) => {
          const list = active.filter((o) => o.pickup_at === t && o.source !== "walkin");
          const all = visible.filter((o) => o.pickup_at === t && o.status !== "cancelled" && o.source !== "walkin").length;
          return (
            <section key={t} className="grid content-start gap-2 rounded-2xl bg-zinc-900 p-3">
              <h3 className="flex justify-between font-semibold">
                รับ {formatTime(t, timeZone)}
                <span className="text-sm text-zinc-400">{all}{capacity ? `/${capacity}` : ""}</span>
              </h3>
              {list.map((o) => (
                <Ticket key={o.id} o={o} fresh={fresh(o)} pending={pending} onNext={(s) => act(() => setOrderStatus(slug, o.id, s))} onUndo={(s) => act(() => setOrderStatus(slug, o.id, s))} />
              ))}
            </section>
          );
        })}
        <section className="grid content-start gap-2 rounded-2xl bg-green-950 p-3">
          <h3 className="flex justify-between font-semibold">ชั้นวางรอรับ <span className="text-sm text-green-300">{shelf.length}</span></h3>
          {shelf.map((o) => (
            <Ticket key={o.id} o={o} fresh={false} pending={pending} showTime timeZone={timeZone} onNext={(s) => act(() => setOrderStatus(slug, o.id, s))} onUndo={(s) => act(() => setOrderStatus(slug, o.id, s))} />
          ))}
          {!shelf.length && <p className="text-sm text-green-300/70">ยังไม่มีออเดอร์ที่พร้อม</p>}
        </section>
      </div>
      {!active.length && !shelf.length && <p className="text-center text-zinc-400">ยังไม่มีออเดอร์ค้าง</p>}

      <section className="grid gap-2 rounded-2xl bg-zinc-900 p-4">
        <h3 className="font-semibold">เมนูหมด / เปิดขาย</h3>
        {menu.map((m) => (
          <div key={m.id} className="flex items-center gap-3 border-t border-zinc-800 pt-2">
            <span className="flex-1">{m.name}</span>
            <button
              type="button"
              role="switch"
              aria-checked={!m.sold_out}
              aria-label={`เปิดขาย ${m.name}`}
              disabled={pending}
              onClick={() => act(() => setSoldOut(slug, m.id, !m.sold_out))}
              className={`rounded-full px-3 py-1 text-sm font-semibold ${m.sold_out ? "bg-zinc-700 text-zinc-300" : "bg-green-600 text-white"}`}
            >
              {m.sold_out ? "หมด" : "เปิดขาย"}
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}

function Ticket({
  o,
  fresh,
  pending,
  showTime,
  timeZone,
  onNext,
  onUndo,
}: {
  o: Order;
  fresh: boolean;
  pending: boolean;
  showTime?: boolean;
  timeZone?: string;
  onNext: (status: string) => void;
  onUndo: (status: string) => void;
}) {
  const next = NEXT[o.status];
  return (
    <article className={`overflow-hidden rounded-xl border bg-zinc-800 ${fresh ? "border-orange-500 ring-2 ring-orange-500" : "border-zinc-700"}`}>
      <header className={`flex items-center justify-between px-3 py-2 font-bold ${fresh ? "bg-orange-600" : o.status === "cooking" ? "bg-amber-900" : "bg-zinc-700"}`}>
        <span>#{o.queue_no}{showTime && timeZone ? ` · ${formatTime(o.pickup_at, timeZone)}` : ""}</span>
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          {o.source === "walkin" && <span className="rounded bg-sky-900 px-1.5 py-0.5 text-sky-200">หน้าร้าน</span>}
          {fresh ? "ใหม่" : LABEL[o.status]}
        </span>
      </header>
      <ul className="px-3 py-2 text-[15px]">
        {o.order_items.map((i, k) => (
          <li key={k}>
            <b className="text-orange-400">{i.qty}×</b> {i.name_snapshot}
            {!!i.options?.length && <div className="pl-6 text-sm text-zinc-300">{i.options.map((c) => c.name).join(", ")}</div>}
            {i.note && <div className="pl-6 text-sm font-semibold text-amber-200">“{i.note}”</div>}
          </li>
        ))}
      </ul>
      {o.notes.length > 0 && (
        <div className="flex flex-wrap gap-1 px-3 pb-2">
          {o.notes.map((n) => <span key={n} className="rounded bg-amber-950 px-2 text-sm font-semibold text-amber-200">{n}</span>)}
        </div>
      )}
      <div className="flex items-center justify-between px-3 pb-2 text-xs text-zinc-400">
        <span>{o.customers?.display_name ?? ""}</span>
        <span className={o.pay_method === "prepaid" ? "text-green-400" : "text-amber-300"}>{o.pay_method === "prepaid" ? "จ่ายแล้ว" : `เก็บเงิน ${formatBaht(o.total_satang)}`}</span>
      </div>
      <div className="flex gap-2 px-3 pb-3">
        {next && (
          <button type="button" disabled={pending} onClick={() => onNext(next[0])} className={`flex-1 rounded-lg py-2 font-bold text-white disabled:opacity-50 ${next[2]}`}>
            {next[1]}
          </button>
        )}
        {UNDO[o.status] && (
          <button type="button" disabled={pending} onClick={() => onUndo(UNDO[o.status])} className="rounded-lg border border-zinc-600 px-3 text-sm text-zinc-300">
            ย้อน
          </button>
        )}
      </div>
    </article>
  );
}
