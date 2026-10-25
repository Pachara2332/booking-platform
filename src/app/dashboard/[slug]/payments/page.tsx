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
    .select("id, status, expected_satang, paid_satang, attempts, reject_reason, created_at, verified_at, slip_path, slip_trans_ref, bookings(code, starts_at, customers(display_name, phone)), orders(queue_no, pickup_at, customers(display_name, phone))")
    .eq("shop_id", shop.id)
    .order("created_at", { ascending: false })
    .limit(100);
  return <PaymentsTable slug={slug} timeZone={shop.timezone} isOwner={canManageShop(role)} depositsEnabled={shop.deposits_enabled} payments={(data ?? []) as never} />;
}

export const instant = false;
