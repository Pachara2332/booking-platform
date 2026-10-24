import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { zonedTime } from "@/lib/booking/availability";
import { addDays, localDate } from "@/lib/shop-public";
import { KitchenBoard } from "./board";

export default async function KitchenPage(props: PageProps<"/dashboard/[slug]/kitchen">) {
  const { slug } = await props.params;
  const { supabase, shop } = await getShopAccess(slug);
  if (shop.type !== "food") notFound();
  const today = localDate(new Date(), shop.timezone);
  const from = zonedTime(today, "00:00", shop.timezone).toISOString();
  const to = zonedTime(addDays(today, 1), "00:00", shop.timezone).toISOString();

  const [{ data: orders }, { data: menu }, { data: cfg }] = await Promise.all([
    supabase
      .from("orders")
      .select("id, queue_no, pickup_at, status, pay_method, notes, total_satang, created_at, customers(display_name, phone), order_items(name_snapshot, qty)")
      .eq("shop_id", shop.id)
      .gte("pickup_at", from)
      .lt("pickup_at", to)
      .order("pickup_at")
      .order("queue_no"),
    supabase.from("menu_items").select("id, name, sold_out").eq("shop_id", shop.id).eq("active", true).order("sort"),
    supabase.from("pickup_settings").select("capacity").eq("shop_id", shop.id).maybeSingle<{ capacity: number }>(),
  ]);

  return (
    <KitchenBoard
      slug={slug}
      shopId={shop.id}
      timeZone={shop.timezone}
      capacity={cfg?.capacity ?? 0}
      orders={(orders ?? []) as never}
      menu={menu ?? []}
    />
  );
}

export const instant = false;
