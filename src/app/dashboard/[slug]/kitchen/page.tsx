import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { zonedTime } from "@/lib/booking/availability";
import { addDays, localDate } from "@/lib/shop-public";
import { dashboardDateRange } from "@/lib/dashboard-period";
import { formatDate, formatTime } from "@/lib/format";
import { ShopMetrics } from "../metrics";
import { KitchenBoard } from "./board";

type Upcoming = { id: string; queue_no: number; pickup_at: string; customers: { display_name: string | null } | null; order_items: { name_snapshot: string; qty: number; options: { name: string }[] | null; note: string | null }[] };

export default async function KitchenPage(props: PageProps<"/dashboard/[slug]/kitchen">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "food") notFound();
  const today = localDate(new Date(), shop.timezone);
  const from = zonedTime(today, "00:00", shop.timezone).toISOString();
  const to = zonedTime(addDays(today, 1), "00:00", shop.timezone).toISOString();
  const requestedPeriod = search.period;
  const period = requestedPeriod === "week" || requestedPeriod === "month" || requestedPeriod === "year" ? requestedPeriod : "day";
  const range = dashboardDateRange(today, period);
  const metricStart = zonedTime(range.start, "00:00", shop.timezone).toISOString();
  const metricEnd = zonedTime(range.end, "00:00", shop.timezone).toISOString();

  const [{ data: orders }, { data: menu }, { data: cfg }, metricsResult, { data: upcomingData }] = await Promise.all([
    supabase
      .from("orders")
      .select("id, queue_no, pickup_at, status, pay_method, source, notes, total_satang, created_at, updated_at, customers(display_name, phone), order_items(name_snapshot, qty, options, note)")
      .eq("shop_id", shop.id)
      .gte("pickup_at", from)
      .lt("pickup_at", to)
      .order("pickup_at")
      .order("queue_no"),
    supabase.from("menu_items").select("id, name, sold_out").eq("shop_id", shop.id).eq("active", true).order("sort"),
    supabase.from("pickup_settings").select("capacity").eq("shop_id", shop.id).maybeSingle<{ capacity: number }>(),
    role === "owner" || role === "platform_admin"
      ? supabase.rpc("shop_payment_metrics", { p_shop: shop.id, p_start: metricStart, p_end: metricEnd }).single<{
          confirmed_satang: number;
          pending_satang: number;
          pending_count: number;
          customer_count: number;
        }>()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("orders")
      .select("id, queue_no, pickup_at, customers(display_name), order_items(name_snapshot, qty, options, note)")
      .eq("shop_id", shop.id)
      .eq("status", "wait")
      .gte("pickup_at", to)
      .order("pickup_at")
      .order("queue_no")
      .limit(50),
  ]);
  const upcoming = (upcomingData ?? []) as unknown as Upcoming[];
  const prep = new Map<string, number>();
  for (const o of upcoming) for (const i of o.order_items) prep.set(i.name_snapshot, (prep.get(i.name_snapshot) ?? 0) + i.qty);
  return (
    <div className="grid gap-5">
      {metricsResult.error && <p role="alert" className="rounded-2xl bg-amber-50 p-4 text-amber-900">โหลดสรุปยอดและลูกค้าไม่สำเร็จ กรุณาลองโหลดหน้าอีกครั้ง</p>}
      {(role === "owner" || role === "platform_admin") && !metricsResult.error && (
        <ShopMetrics
          slug={slug}
          basePath={`/dashboard/${slug}/kitchen`}
          period={period}
          confirmedSatang={metricsResult.data?.confirmed_satang ?? 0}
          pendingSatang={metricsResult.data?.pending_satang ?? 0}
          pendingCount={metricsResult.data?.pending_count ?? 0}
          customerCount={metricsResult.data?.customer_count ?? 0}
        />
      )}
      <KitchenBoard
        slug={slug}
        shopId={shop.id}
        timeZone={shop.timezone}
        capacity={cfg?.capacity ?? 0}
        orders={(orders ?? []) as never}
        menu={menu ?? []}
      />
      {upcoming.length > 0 && (
        <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold">ออเดอร์ล่วงหน้าที่ชำระแล้ว ({upcoming.length})</h2>
          <p className="text-base text-zinc-600">ต้องเตรียม: {[...prep].map(([name, qty]) => `${name} ×${qty}`).join(" · ")}</p>
          <ul className="grid gap-2">
            {upcoming.map((o) => (
              <li key={o.id} className="grid gap-0.5 border-t border-zinc-100 pt-2 text-base">
                <span className="font-semibold">#{o.queue_no} · {formatDate(o.pickup_at, shop.timezone)} {formatTime(o.pickup_at, shop.timezone)} น.{o.customers?.display_name ? ` · ${o.customers.display_name}` : ""}</span>
                {o.order_items.map((i, k) => (
                  <span key={k} className="text-zinc-700">{i.qty}× {i.name_snapshot}{i.options?.length ? ` (${i.options.map((c) => c.name).join(", ")})` : ""}{i.note ? ` · “${i.note}”` : ""}</span>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export const instant = false;
