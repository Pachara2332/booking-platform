import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { PaymentsTable } from "./table";
import { canManageShop } from "@/lib/shop-access";

export default async function PaymentsPage(props: PageProps<"/dashboard/[slug]/payments">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen") notFound();
  const { data } = await supabase
    .from("payments")
    .select("id, purpose, status, expected_satang, paid_satang, reported_paid_satang, reported_trans_ref, review_requested_at, reviewed_at, attempts, reject_reason, created_at, verified_at, slip_path, slip_trans_ref, bookings(code, starts_at, customers(display_name, phone)), orders(queue_no, pickup_at, customers(display_name, phone)), event_reservations(table_label, events(title, starts_at), customers(display_name, phone))")
    .eq("shop_id", shop.id)
    .order("created_at", { ascending: false })
    .limit(100);
  return <PaymentsTable slug={slug} timeZone={shop.timezone} isOwner={canManageShop(role)} paymentAvailable={Boolean(shop.promptpay_id || shop.payment_qr_path)} payments={(data ?? []) as never} />;
}

export const instant = false;
