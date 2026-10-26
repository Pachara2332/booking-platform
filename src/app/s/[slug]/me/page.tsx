import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { findCustomer } from "@/lib/customer";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getPublicShop, type PublicShop } from "@/lib/shop-public";
import { BRAND } from "@/lib/format";
import { MyBookings, MyOrders } from "./lists";
import { PhoneMembership } from "./phone-membership";
import { CustomerDataExportLink } from "./data-export";
import { DeleteCustomerAccount } from "./delete-account";

async function loadMine(shop: PublicShop, customerId: string) {
  const db = supabaseAdmin();
  const now = Date.now();
  const since = new Date(now - 1000 * 60 * 60 * 24).toISOString();
  if (shop.type === "food") {
    const { data } = await db
      .from("orders")
      .select("id, queue_no, pickup_at, status, total_satang, notes, order_items(name_snapshot, qty, unit_price_satang)")
      .eq("customer_id", customerId)
      .gte("pickup_at", since)
      .order("pickup_at", { ascending: false });
    return { orders: data ?? [], bookings: [] };
  }
  const { data } = await db
    .from("bookings")
    .select("id, code, starts_at, ends_at, status, staff_id, service_id, services(name, duration_min), staff(name)")
    .eq("customer_id", customerId)
    .gte("ends_at", since)
    .order("starts_at");
  const bookings = (data ?? []).map((b) => ({
    ...b,
    changeable: ["pending_payment", "confirmed"].includes(b.status) && new Date(b.starts_at).getTime() - now >= shop.cancel_before_hours * 3600_000,
  }));
  return { orders: [], bookings };
}

export default async function MePage(props: PageProps<"/s/[slug]/me">) {
  const { slug } = await props.params;
  const searchParams = await props.searchParams;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();
  const customer = await findCustomer(shop.id);
  const mine = customer ? await loadMine(shop, customer.id) : { orders: [], bookings: [] };
  let content = <p className="rounded-2xl bg-white p-4 text-base text-zinc-600 shadow-sm">ยังไม่มีรายการนัดหรือออเดอร์ล่าสุด</p>;
  if (mine.bookings.length) content = <MyBookings slug={slug} timeZone={shop.timezone} bookings={mine.bookings as never} />;
  if (mine.orders.length) content = <MyOrders slug={slug} timeZone={shop.timezone} orders={mine.orders as never} />;

  return (
    <main data-customer-ui className="mx-auto grid w-full max-w-md gap-4 px-4 py-4" style={{ "--brand": BRAND[shop.type] } as CSSProperties}>
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">{shop.type === "food" ? "ออเดอร์ของฉัน" : "นัดของฉัน"}</h1>
        <Link href={`/s/${slug}`} className="inline-flex min-h-11 items-center px-2 text-base font-semibold text-[var(--brand)] underline">
          {shop.type === "food" ? "สั่งเพิ่ม" : "จองเพิ่ม"}
        </Link>
      </header>
      <PhoneMembership slug={slug} phone={customer?.phone ?? null} verified={Boolean(customer?.phone_verified_at)} />
      {customer && <><CustomerDataExportLink slug={slug} /><DeleteCustomerAccount slug={slug} /></>}
      {searchParams.deleted === "1" && <p role="status" className="rounded-xl bg-green-50 p-4 text-sm text-green-900">ลบข้อมูลระบุตัวตนแล้ว ประวัติธุรกรรมที่ต้องเก็บยังคงอยู่โดยไม่ผูกกับข้อมูลติดต่อ{searchParams.files === "pending" ? " ไฟล์แนบบางรายการลบไม่ได้ทันทีและจะถูกเก็บกวาดอัตโนมัติภายใน 90 วัน" : " รวมถึงไฟล์แนบ"}</p>}
      {content}
    </main>
  );
}

export const instant = false;
