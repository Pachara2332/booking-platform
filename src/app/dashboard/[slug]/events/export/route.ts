import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { toCsv } from "@/lib/csv";
import { formatDate, formatTime } from "@/lib/format";

const STATUS: Record<string, string> = { pending_payment: "รอมัดจำ", confirmed: "จองแล้ว", arrived: "เข้างานแล้ว", no_show: "ไม่มา", cancelled: "ยกเลิก" };

type Row = {
  party_size: number;
  arrived_count: number;
  status: string;
  table_label: string | null;
  deposit_satang: number;
  ticket_code: string;
  created_at: string;
  event_zones: { name: string } | null;
  customers: { display_name: string | null; phone: string | null } | null;
};

export async function GET(request: NextRequest, ctx: RouteContext<"/dashboard/[slug]/events/export">) {
  const { slug } = await ctx.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  const eventId = z.string().uuid().safeParse(request.nextUrl.searchParams.get("event"));
  if (shop.type !== "event" || role === "kitchen" || !eventId.success) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data: event } = await supabase.from("events").select("title").eq("id", eventId.data).eq("shop_id", shop.id).maybeSingle<{ title: string }>();
  if (!event) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data } = await supabase
    .from("event_reservations")
    .select("party_size, arrived_count, status, table_label, deposit_satang, ticket_code, created_at, event_zones(name), customers(display_name, phone)")
    .eq("shop_id", shop.id)
    .eq("event_id", eventId.data)
    .order("created_at");
  const money = canManageShop(role);
  const header = ["ลำดับ", "ชื่อ", "เบอร์", "โซน", "จำนวนคน", "เข้าแล้ว", "โต๊ะ", "สถานะ", ...(money ? ["มัดจำ/ค่าบัตร (บาท)"] : []), "รหัสตั๋ว", "จองเมื่อ"];
  const rows = ((data ?? []) as unknown as Row[]).map((r, i) => [
    i + 1,
    r.customers?.display_name ?? "",
    r.customers?.phone ?? "",
    r.event_zones?.name ?? "",
    r.party_size,
    r.arrived_count,
    r.table_label ?? "",
    STATUS[r.status] ?? r.status,
    ...(money ? [(r.deposit_satang / 100).toFixed(2)] : []),
    r.ticket_code,
    `${formatDate(r.created_at, shop.timezone)} ${formatTime(r.created_at, shop.timezone)}`,
  ]);
  return new NextResponse(toCsv([header, ...rows]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="reservations-${eventId.data.slice(0, 8)}.csv"; filename*=UTF-8''${encodeURIComponent(`รายชื่อ ${event.title}.csv`)}`,
      "Cache-Control": "no-store",
    },
  });
}
