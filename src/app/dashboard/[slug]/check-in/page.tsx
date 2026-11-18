import Link from "next/link";
import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { formatDate, formatTime } from "@/lib/format";
import { inputClass } from "@/components/form";
import { CheckInButton } from "./check-in-button";

type Ticket = {
  id: string;
  status: string;
  party_size: number;
  table_label: string | null;
  ticket_code: string;
  events: { id: string; title: string; starts_at: string } | null;
  event_zones: { name: string; kind: "table" | "ticket" } | null;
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
  const { data } = code
    ? await supabase
        .from("event_reservations")
        .select("id, status, party_size, table_label, ticket_code, events(id, title, starts_at), event_zones(name, kind), customers(display_name, phone)")
        .eq("shop_id", shop.id)
        .eq("ticket_code", code)
        .maybeSingle()
    : { data: null };
  const ticket = data as unknown as Ticket | null;
  const tz = shop.timezone;
  const [label, tone] = ticket ? STATUS[ticket.status] ?? [ticket.status, "bg-zinc-100 text-zinc-700"] : ["", ""];

  return (
    <div className="grid max-w-xl gap-4">
      <h1 className="text-xl font-bold">เช็คอินหน้างาน</h1>
      <p className="text-base text-zinc-600">สแกน QR บนตั๋วลูกค้าด้วยกล้องมือถือที่ล็อกอินหลังร้านไว้ ระบบจะเปิดหน้านี้ให้เอง หรือพิมพ์รหัสตั๋ว 10 ตัว</p>
      <form className="flex flex-wrap gap-2" action={`/dashboard/${slug}/check-in`}>
        <label htmlFor="code" className="sr-only">รหัสตั๋ว</label>
        <input id="code" name="code" defaultValue={raw} autoComplete="off" autoCapitalize="characters" inputMode="text" maxLength={14} placeholder="เช่น A1B2C 3D4E5" className={`${inputClass} min-w-0 flex-1 font-mono tracking-widest`} />
        <button className="h-12 rounded-xl bg-brand px-5 font-semibold text-white">ค้นหา</button>
      </form>
      {raw && !ticket && <p role="alert" className="rounded-xl bg-red-50 p-4 text-base font-semibold text-red-700">ไม่พบตั๋วรหัสนี้ในร้าน ตรวจรหัสอีกครั้ง</p>}
      {ticket && (
        <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <span className={`w-fit rounded-full px-3 py-1 text-base font-semibold ${tone}`}>{label}</span>
          <p className="text-2xl font-bold">{ticket.customers?.display_name ?? "ลูกค้า"} · {ticket.party_size} คน</p>
          <p className="text-base">{ticket.event_zones?.name}{ticket.table_label ? ` · โต๊ะ ${ticket.table_label}` : ""}</p>
          {ticket.events && <p className="text-base text-zinc-600">{ticket.events.title} · {formatDate(ticket.events.starts_at, tz)} {formatTime(ticket.events.starts_at, tz)} น.</p>}
          <p className="font-mono text-sm text-zinc-500">รหัส {ticket.ticket_code}</p>
          {ticket.status === "confirmed" && <CheckInButton slug={slug} id={ticket.id} />}
          {ticket.events && <Link href={`/dashboard/${slug}/events?event=${ticket.events.id}`} className="w-fit text-base font-medium text-brand underline">ดูรายชื่อทั้งงาน</Link>}
        </section>
      )}
    </div>
  );
}

export const instant = false;
