import Link from "next/link";
import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { formatDate, formatTime } from "@/lib/format";
import { inputClass } from "@/components/form";
import { CheckInButton } from "./check-in-button";
import { BillCredit } from "./bill-credit";
import { TicketScanner } from "./scanner";

type Ticket = {
  id: string;
  status: string;
  party_size: number;
  table_label: string | null;
  ticket_code: string;
  arrived_count: number;
  arrived_at: string | null;
  events: { id: string; title: string; starts_at: string } | null;
  event_zones: { name: string; kind: "table" | "ticket"; min_spend_satang: number } | null;
  customers: { display_name: string | null; phone: string | null } | null;
};

const STATUS: Record<string, [string, string]> = {
  confirmed: ["พร้อมเข้างาน", "bg-green-50 text-green-800"],
  arrived: ["เข้างานแล้ว", "bg-blue-50 text-blue-800"],
  pending_payment: ["ยังไม่ได้ชำระ ห้ามให้เข้า", "bg-amber-50 text-amber-900"],
  no_show: ["บันทึกว่าไม่มา", "bg-zinc-100 text-zinc-700"],
  cancelled: ["ยกเลิกแล้ว ห้ามให้เข้า", "bg-red-50 text-red-700"],
};

export default async function CheckInPage(props: PageProps<"/dashboard/[slug]/check-in">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "event" || role === "kitchen") notFound();
  const raw = typeof search.code === "string" ? search.code.replace(/[\s-]/g, "").toUpperCase() : "";
  const code = /^[0-9A-F]{10}$/.test(raw) ? raw : null;
  const typed = typeof search.code === "string" ? search.code.trim() : "";
  const fields = "id, status, party_size, table_label, ticket_code, arrived_count, arrived_at, events(id, title, starts_at), event_zones(name, kind, min_spend_satang), customers(display_name, phone)";
  const { data } = code
    ? await supabase
        .from("event_reservations")
        .select(fields)
        .eq("shop_id", shop.id)
        .eq("ticket_code", code)
        .maybeSingle()
    : { data: null };
  const ticket = data as unknown as Ticket | null;
  const term = ticket || (code && /[A-F]/.test(code)) ? "" : typed.replace(/[,()%*\\:."']/g, "").trim();
  const digits = /^[\d\s+-]+$/.test(term) ? term.replace(/\D/g, "").replace(/^(66|0)/, "") : "";
  const { data: found } = term.length >= 2
    ? await supabase
        .from("event_reservations")
        .select(fields.replace("events(", "events!inner(").replace("customers(", "customers!inner("))
        .eq("shop_id", shop.id)
        .neq("status", "cancelled")
        .gte("events.starts_at", new Date(new Date().getTime() - 86_400_000).toISOString())
        .or(digits.length >= 3 ? `phone.like.%${digits}%` : `display_name.ilike.%${term}%`, { referencedTable: "customers" })
        .order("created_at")
        .limit(20)
    : { data: null };
  const matches = (found ?? []) as unknown as Ticket[];
  const tz = shop.timezone;
  const [label, tone] = ticket ? STATUS[ticket.status] ?? [ticket.status, "bg-zinc-100 text-zinc-700"] : ["", ""];
  const now = new Date().getTime();
  const remaining = ticket && (ticket.status === "confirmed" || ticket.status === "arrived") ? ticket.party_size - ticket.arrived_count : 0;
  const justDone = search.done === "1";
  const { data: billLeft } = ticket?.event_zones?.min_spend_satang && ["confirmed", "arrived"].includes(ticket.status) ? await supabase.rpc("event_bill_credit_left", { p_reservation: ticket.id }) : { data: null };
  const secondsAgo = ticket?.arrived_at ? Math.round((now - new Date(ticket.arrived_at).getTime()) / 1000) : null;

  return (
    <div className="grid max-w-xl gap-4">
      <h1 className="text-xl font-bold">เช็คอินหน้างาน</h1>
      <p className="text-base text-zinc-600">กดเปิดกล้องแล้วส่อง QR บนตั๋วลูกค้า หรือพิมพ์รหัสตั๋ว 10 ตัว ชื่อลูกค้า หรือเบอร์ 4 ตัวท้าย</p>
      <TicketScanner slug={slug} />
      <form className="flex flex-wrap gap-2" action={`/dashboard/${slug}/check-in`}>
        <label htmlFor="code" className="sr-only">รหัสตั๋ว ชื่อ หรือเบอร์</label>
        <input id="code" name="code" defaultValue={typed} autoComplete="off" inputMode="text" maxLength={40} placeholder="รหัสตั๋ว ชื่อ หรือเบอร์" className={`${inputClass} min-w-0 flex-1`} />
        <button className="h-12 rounded-xl bg-brand px-5 font-semibold text-white">ค้นหา</button>
      </form>
      {code && !ticket && !term && <p role="alert" className="rounded-xl bg-red-50 p-4 text-base font-semibold text-red-700">ไม่พบตั๋วรหัสนี้ในร้าน ตรวจรหัสอีกครั้ง</p>}
      {term.length >= 2 && (matches.length ? (
        <ul className="grid gap-2" aria-label="ผลการค้นหา">
          {matches.map((m) => (
            <li key={m.id}>
              <Link href={`/dashboard/${slug}/check-in?code=${m.ticket_code}`} className="grid gap-1 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-base font-semibold">{m.customers?.display_name ?? "ลูกค้า"} · {m.party_size} คน</span>
                  <span className={`rounded-full px-2 py-0.5 text-sm font-semibold ${(STATUS[m.status] ?? ["", "bg-zinc-100 text-zinc-700"])[1]}`}>{m.status === "arrived" ? `เข้าแล้ว ${m.arrived_count}/${m.party_size}` : (STATUS[m.status] ?? [m.status])[0]}</span>
                </span>
                <span className="text-sm text-zinc-600">{m.events?.title} · {m.event_zones?.name}{m.table_label ? ` · โต๊ะ ${m.table_label}` : ""}{m.customers?.phone ? ` · ${m.customers.phone.slice(-4)}` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p role="alert" className="rounded-xl bg-zinc-100 p-4 text-base">ไม่พบการจองที่ตรงกับ “{term}” ในงานที่กำลังจะถึง</p>)}
      {ticket && (
        <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <span className={`w-fit rounded-full px-3 py-1 text-base font-semibold ${tone}`}>{ticket.status === "arrived" ? `เข้าแล้ว ${ticket.arrived_count}/${ticket.party_size} คน` : label}</span>
          {justDone && ticket.status === "arrived" && <p role="status" className="rounded-xl bg-green-50 p-3 text-base font-semibold text-green-800">เช็คอินสำเร็จ</p>}
          {!justDone && secondsAgo !== null && secondsAgo < 120 && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-base font-semibold text-amber-900">เพิ่งเช็คอินไปเมื่อ {Math.max(secondsAgo, 1)} วินาทีก่อน ถ้าไม่ใช่เครื่องนี้ ระวังตั๋วซ้ำ</p>}
          <p className="text-2xl font-bold">{ticket.customers?.display_name ?? "ลูกค้า"} · {ticket.party_size} คน</p>
          <p className="text-base">{ticket.event_zones?.name}{ticket.table_label ? ` · โต๊ะ ${ticket.table_label}` : ""}</p>
          {ticket.events && <p className="text-base text-zinc-600">{ticket.events.title} · {formatDate(ticket.events.starts_at, tz)} {formatTime(ticket.events.starts_at, tz)} น.</p>}
          <p className="font-mono text-sm text-zinc-500">รหัส {ticket.ticket_code}</p>
          {ticket.event_zones?.min_spend_satang && typeof billLeft === "number" ? <BillCredit key={`${ticket.id}-${billLeft}`} slug={slug} id={ticket.id} left={billLeft} minSpend={ticket.event_zones.min_spend_satang} /> : null}
          {remaining > 0 && <CheckInButton key={`${ticket.id}-${ticket.arrived_count}`} slug={slug} id={ticket.id} code={ticket.ticket_code} remaining={remaining} />}
          {ticket.events && <Link href={`/dashboard/${slug}/events?event=${ticket.events.id}&tab=list`} className="w-fit text-base font-medium text-brand underline">ดูรายชื่อทั้งงาน</Link>}
        </section>
      )}
    </div>
  );
}

export const instant = false;
