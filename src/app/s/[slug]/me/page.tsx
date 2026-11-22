import Link from "next/link";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { customerIdentity, findCustomer } from "@/lib/customer";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ticketQrDataUrl } from "@/lib/event-ticket";
import { getPublicShop, type PublicShop, type ZoneKind } from "@/lib/shop-public";
import { brandColor } from "@/lib/format";
import { isAppointmentShop } from "@/lib/shop-access";
import { MyBookings, MyOrders, MyReservations } from "./lists";
import { PhoneMembership } from "./phone-membership";
import { CustomerDataExportLink } from "./data-export";
import { DeleteCustomerAccount } from "./delete-account";
import { ForgetDeviceButton } from "../forget-device";
import { MessengerOptIn } from "./messenger-opt-in";
import { MyWaitlist, type WaitlistEntry } from "./waitlist";
import { LoyaltyCard } from "./loyalty-card";
import { PrepaidCard } from "./prepaid-card";

async function loadMine(shop: PublicShop, customerId: string) {
  const db = supabaseAdmin();
  const now = Date.now();
  const since = new Date(now - 1000 * 60 * 60 * 24).toISOString();
  if (shop.type === "event") {
    const { data } = await db
      .from("event_reservations")
      .select("id, party_size, status, table_label, deposit_satang, ticket_code, events(title, starts_at, doors_open_at, venue_name, cancelled_at), event_zones(name, kind)")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(50);
    const reservations = ((data ?? []) as unknown as { id: string; party_size: number; status: string; table_label: string | null; deposit_satang: number; ticket_code: string; events: { title: string; starts_at: string; doors_open_at: string | null; venue_name: string | null; cancelled_at: string | null }; event_zones: { name: string; kind: ZoneKind } }[])
      .filter((r) => new Date(r.events.starts_at).getTime() >= now - 86_400_000)
      .map((r) => ({ ...r, qr: null as string | null, changeable: r.status === "pending_payment" || (r.status === "confirmed" && new Date(r.events.starts_at).getTime() - now >= shop.cancel_before_hours * 3600_000) }));
    await Promise.all(reservations.filter((r) => r.status === "confirmed").map(async (r) => { r.qr = await ticketQrDataUrl(shop.slug, r.ticket_code); }));
    const { data: waiting } = await db
      .from("event_waitlist")
      .select("id, event_id, party_size, status, events(title, starts_at, cancelled_at), event_zones(name, kind)")
      .eq("customer_id", customerId)
      .in("status", ["waiting", "notified"])
      .order("created_at");
    const waitlist = ((waiting ?? []) as unknown as (WaitlistEntry & { events: { cancelled_at: string | null } })[])
      .filter((w) => !w.events.cancelled_at && new Date(w.events.starts_at).getTime() > now);
    return { orders: [], bookings: [], reservations, waitlist };
  }
  if (shop.type === "food") {
    const { data } = await db
      .from("orders")
      .select("id, queue_no, pickup_at, status, total_satang, notes, order_items(name_snapshot, qty, unit_price_satang, options, note)")
      .eq("customer_id", customerId)
      .gte("pickup_at", since)
      .order("pickup_at", { ascending: false });
    return { orders: data ?? [], bookings: [], reservations: [], waitlist: [] };
  }
  const { data } = await db
    .from("bookings")
    .select("id, code, starts_at, ends_at, status, staff_id, service_id, price_satang, services(name, duration_min), staff(name)")
    .eq("customer_id", customerId)
    .or(`ends_at.gte.${since},status.eq.completed`)
    .order("starts_at");
  const { data: paymentRows } = await db.rpc("customer_booking_payments", { p_customer: customerId });
  const balances = new Map(((paymentRows ?? []) as { booking_id: string; paid_satang: number; balance_satang: number; balance_payment_id: string | null; balance_review_requested_at: string | null; reported_paid_satang: number | null; reported_trans_ref: string | null }[]).map((row) => [row.booking_id, row]));
  const bookings = (data ?? []).map((b) => ({
    ...b,
    paid_satang: balances.get(b.id)?.paid_satang ?? 0,
    balance_satang: balances.get(b.id)?.balance_satang ?? 0,
    balance_payment_id: balances.get(b.id)?.balance_payment_id ?? null,
    balance_review_requested_at: balances.get(b.id)?.balance_review_requested_at ?? null,
    reported_paid_satang: balances.get(b.id)?.reported_paid_satang ?? null,
    reported_trans_ref: balances.get(b.id)?.reported_trans_ref ?? null,
    changeable: ["pending_payment", "confirmed"].includes(b.status) && new Date(b.starts_at).getTime() - now >= shop.cancel_before_hours * 3600_000,
  }));
  return { orders: [], bookings, reservations: [], waitlist: [] };
}

export default async function MePage(props: PageProps<"/s/[slug]/me">) {
  const { slug } = await props.params;
  const searchParams = await props.searchParams;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();
  const [customer, identity] = await Promise.all([findCustomer(shop.id), customerIdentity(shop.id, false)]);
  const mine = customer ? await loadMine(shop, customer.id) : { orders: [], bookings: [], reservations: [], waitlist: [] };
  let content = <p className="rounded-2xl border border-hairline bg-white p-4 text-base text-stone">{shop.type === "event" ? "ยังไม่มีการจองล่าสุด" : shop.type === "food" ? "ยังไม่มีออเดอร์ล่าสุด" : "ยังไม่มีนัดล่าสุด"}</p>;
  const policy = { hours: shop.cancel_before_hours, text: shop.cancel_policy ?? null };
  if (mine.bookings.length) content = <MyBookings slug={slug} shopType={shop.type} timeZone={shop.timezone} bookings={mine.bookings as never} policy={policy} />;
  if (mine.orders.length) content = <MyOrders slug={slug} timeZone={shop.timezone} orders={mine.orders as never} policy={policy} />;
  if (mine.reservations.length) content = <MyReservations slug={slug} timeZone={shop.timezone} reservations={mine.reservations} policy={policy} />;

  return (
    <main data-customer-ui className="mx-auto grid w-full max-w-md gap-4 px-4 py-6" style={{ "--brand": brandColor(shop) } as CSSProperties}>
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{shop.type === "food" ? "ออเดอร์ของฉัน" : shop.type === "event" ? "การจองของฉัน" : "นัดของฉัน"}</h1>
        {shop.type === "food" ? (
          <Link href={`/s/${slug}`} className="inline-flex min-h-11 items-center rounded-full border border-zinc-300 bg-white px-4 text-base font-medium">สั่งเพิ่ม</Link>
        ) : shop.type === "event" ? (
          <Link href={`/s/${slug}`} className="inline-flex min-h-11 items-center rounded-full border border-zinc-300 bg-white px-4 text-base font-medium">จองเพิ่ม</Link>
        ) : (
          <a href={`/s/${slug}`} className="inline-flex min-h-11 items-center rounded-full border border-zinc-300 bg-white px-4 text-base font-medium">จองเพิ่ม</a>
        )}
      </header>
      {customer && <MessengerOptIn slug={slug} shopId={shop.id} customerId={customer.id} />}
      {searchParams.deleted === "1" && <p role="status" className="rounded-2xl bg-green-50 p-4 text-sm text-green-900">ลบข้อมูลระบุตัวตนแล้ว ประวัติธุรกรรมที่ต้องเก็บยังคงอยู่โดยไม่ผูกกับข้อมูลติดต่อ{searchParams.files === "pending" ? " ไฟล์แนบบางรายการลบไม่ได้ทันทีและจะถูกเก็บกวาดอัตโนมัติภายใน 90 วัน" : " รวมถึงไฟล์แนบ"}</p>}
      {content}
      {mine.waitlist.length > 0 && <MyWaitlist slug={slug} timeZone={shop.timezone} entries={mine.waitlist} />}
      {customer && isAppointmentShop(shop.type) && <PrepaidCard shopId={shop.id} customerId={customer.id} />}
      <LoyaltyCard slug={slug} />
      <h2 className="mt-4 text-lg font-bold">บัญชีและข้อมูลของฉัน</h2>
      <PhoneMembership key={customer?.id ?? "guest"} slug={slug} phone={customer?.phone ?? null} verified={Boolean(customer?.phone_verified_at)} />
      {customer && <><CustomerDataExportLink slug={slug} /><DeleteCustomerAccount slug={slug} /></>}
      {identity?.startsWith("guest:") && (
        <section className="grid gap-2 rounded-2xl border border-hairline bg-white p-4">
          <p className="text-base text-stone">ใช้เครื่องนี้ร่วมกับคนอื่น? ล้างตัวตนบนเครื่องนี้ได้ ถ้ายืนยันเบอร์ไว้ จะเรียกประวัติคืนบนเครื่องอื่นได้ด้วย OTP</p>
          <div><ForgetDeviceButton slug={slug} label="ไม่ใช่ฉัน · ลืมข้อมูลบนเครื่องนี้" /></div>
        </section>
      )}
      <a href={`/s/${slug}/privacy`} className="inline-flex min-h-11 items-center text-sm text-stone underline">ประกาศความเป็นส่วนตัว</a>
    </main>
  );
}

export const instant = false;
