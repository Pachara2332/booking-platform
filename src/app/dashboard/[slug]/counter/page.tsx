import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { localDate, menuOptions } from "@/lib/shop-public";
import { Counter, type OpenOrder } from "./counter";

export default async function CounterPage(props: PageProps<"/dashboard/[slug]/counter">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "food" || role === "kitchen") notFound();
  const today = localDate(new Date(), shop.timezone);
  const [{ data: menu }, { data: open }] = await Promise.all([
    supabase.from("menu_items").select("id, name, price_satang, sold_out, photo_path, menu_option_groups(id, name, min_select, max_select, sort, created_at, menu_option_choices(id, name, price_delta_satang, sold_out, sort, created_at))").eq("shop_id", shop.id).eq("active", true).order("sort").order("name"),
    supabase
      .from("orders")
      .select("id, queue_no, business_date, total_satang, order_items(name_snapshot, qty, options, note), order_counter_payments(method, amount_satang, change_satang)")
      .eq("shop_id", shop.id)
      .eq("source", "walkin")
      .eq("status", "pending_payment")
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  return (
    <Counter
      slug={slug}
      promptPay={Boolean(shop.promptpay_id)}
      menu={(menu ?? []).map((m) => ({
        id: m.id,
        name: m.name,
        price_satang: m.price_satang,
        sold_out: m.sold_out,
        photo_url: m.photo_path ? supabase.storage.from("item-photos").getPublicUrl(m.photo_path).data.publicUrl : null,
        options: menuOptions(m.menu_option_groups ?? []),
      }))}
      open={(open ?? []).filter((o) => o.business_date === today || o.order_counter_payments.length > 0).map((o): OpenOrder => ({
        id: o.id,
        queue_no: o.queue_no,
        day: o.business_date === today ? null : formatDate(o.business_date, shop.timezone),
        total_satang: o.total_satang,
        items: o.order_items.map((i) => ({ name: i.name_snapshot, qty: i.qty, options: ((i.options ?? []) as { name: string }[]).map((c) => c.name), note: i.note })),
        payments: o.order_counter_payments as OpenOrder["payments"],
      }))}
    />
  );
}

export const instant = false;
