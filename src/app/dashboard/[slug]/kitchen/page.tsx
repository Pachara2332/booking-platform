import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { zonedTime } from "@/lib/booking/availability";
import { addDays, localDate } from "@/lib/shop-public";
import { dashboardDateRange } from "@/lib/dashboard-period";
import { ShopMetrics } from "../metrics";
import { KitchenBoard } from "./board";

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

  const [{ data: orders }, { data: menu }, { data: cfg }, metricsResult] = await Promise.all([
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
  ]);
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
    </div>
  );
}

export const instant = false;
