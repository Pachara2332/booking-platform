import Link from "next/link";
import { getShopAccess } from "@/lib/auth";
import { getShopSetupReadiness } from "@/lib/shop-setup";
import { redirect } from "next/navigation";
import { addDays, localDate } from "@/lib/shop-public";
import { zonedTime } from "@/lib/booking/availability";
import { dashboardDateRange } from "@/lib/dashboard-period";
import { appointmentLabels, formatDate, formatTime } from "@/lib/format";
import { canManageShop } from "@/lib/shop-access";
import { ShopMetrics } from "./metrics";
import { ChatMetrics, type ChatMetricRow } from "./chat-metrics";

const BOOKING_STATUS: Record<string, string> = {
  pending_payment: "รอมัดจำ",
  confirmed: "ยืนยันแล้ว",
  arrived: "มาถึงแล้ว",
};

export default async function ShopHome(props: PageProps<"/dashboard/[slug]">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type === "food") redirect(`/dashboard/${slug}/kitchen`);
  if (shop.type === "event") redirect(`/dashboard/${slug}/events`);
  if (!canManageShop(role)) redirect(`/dashboard/${slug}/${role === "kitchen" ? "settings" : "bookings"}`);
  const [{ data: hours }, { data: services }, { data: staff }, { data: assignments }] = await Promise.all([
    supabase.from("opening_hours").select("weekday").eq("shop_id", shop.id),
    supabase.from("services").select("id").eq("shop_id", shop.id).eq("active", true),
    supabase.from("staff").select("id, title").eq("shop_id", shop.id).eq("active", true),
    supabase.from("staff_services").select("service_id, staff_id").eq("shop_id", shop.id),
  ]);
  const readiness = getShopSetupReadiness({
    hasShopContact: Boolean(shop.address?.trim() || shop.phone?.trim()),
    openingDayCount: hours?.length ?? 0,
    activeServiceIds: (services ?? []).map((service) => service.id),
    activeStaffIds: (staff ?? []).map((member) => member.id),
    assignments: (assignments ?? []).map((assignment) => ({ serviceId: assignment.service_id, staffId: assignment.staff_id })),
  });
  if (!readiness.ready) redirect(`/dashboard/${slug}/setup`);

  const today = localDate(new Date(), shop.timezone);
  const requestedPeriod = search.period;
  const period = requestedPeriod === "week" || requestedPeriod === "month" || requestedPeriod === "year" ? requestedPeriod : "day";
  const range = dashboardDateRange(today, period);
  const metricStart = zonedTime(range.start, "00:00", shop.timezone).toISOString();
  const metricEnd = zonedTime(range.end, "00:00", shop.timezone).toISOString();
  const { data: metrics, error: metricsError } = await supabase.rpc("shop_payment_metrics", { p_shop: shop.id, p_start: metricStart, p_end: metricEnd }).single<{
    confirmed_satang: number;
    pending_satang: number;
    pending_count: number;
    customer_count: number;
  }>();
  if (metricsError) throw metricsError;
  const { data: chatMetrics } = await supabase.rpc("shop_chat_metrics", { p_shop: shop.id, p_start: metricStart, p_end: metricEnd });
  const start = zonedTime(today, "00:00", shop.timezone).toISOString();
  const end = zonedTime(addDays(today, 1), "00:00", shop.timezone).toISOString();
  const now = new Date().toISOString();
  const [todayCountResult, pendingPaymentResult, confirmedTodayResult, arrivedTodayResult, upcomingResult] = await Promise.all([
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("shop_id", shop.id).gte("starts_at", start).lt("starts_at", end).neq("status", "cancelled"),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("shop_id", shop.id).gte("starts_at", start).lt("starts_at", end).eq("status", "pending_payment"),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("shop_id", shop.id).gte("starts_at", start).lt("starts_at", end).eq("status", "confirmed"),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("shop_id", shop.id).gte("starts_at", start).lt("starts_at", end).eq("status", "arrived"),
    supabase.from("bookings").select("id, starts_at, ends_at, status, walkin_name, services(name), staff(name), customers(display_name)")
      .eq("shop_id", shop.id).gte("starts_at", now).lt("starts_at", end).in("status", ["pending_payment", "confirmed", "arrived"]).order("starts_at").limit(4),
  ]);
  if (todayCountResult.error) throw todayCountResult.error;
  if (pendingPaymentResult.error) throw pendingPaymentResult.error;
  if (confirmedTodayResult.error) throw confirmedTodayResult.error;
  if (arrivedTodayResult.error) throw arrivedTodayResult.error;
  if (upcomingResult.error) throw upcomingResult.error;
  const upcoming = (upcomingResult.data ?? []) as {
    id: string;
    starts_at: string;
    ends_at: string;
    status: string;
    walkin_name: string | null;
    services: { name: string }[];
    staff: { name: string }[];
    customers: { display_name: string | null }[];
  }[];
  const todayBookingCount = todayCountResult.count ?? 0;
  const waitingPaymentCount = pendingPaymentResult.count ?? 0;
  const confirmedTodayCount = confirmedTodayResult.count ?? 0;
  const arrivedTodayCount = arrivedTodayResult.count ?? 0;
  const ownerSoloMode = staff?.length === 1 && staff[0].title === "เจ้าของร้าน · ช่าง";
  const labels = appointmentLabels(shop.type);
  const base = `/dashboard/${slug}`;

  return (
    <div className="grid gap-5">
      <header className="grid gap-1">
        <p className="text-sm font-semibold text-brand">ภาพรวมร้าน</p>
        <h1 className="text-2xl font-bold sm:text-3xl">สวัสดี, {shop.name}</h1>
        <p className="text-base text-zinc-600">{formatDate(today, shop.timezone)} · งานที่ต้องดูวันนี้</p>
      </header>

      <ShopMetrics
        slug={slug}
        basePath={`/dashboard/${slug}`}
        period={period}
        confirmedSatang={metrics?.confirmed_satang ?? 0}
        pendingSatang={metrics?.pending_satang ?? 0}
        pendingCount={metrics?.pending_count ?? 0}
        customerCount={metrics?.customer_count ?? 0}
      />

      {chatMetrics && <ChatMetrics slug={slug} rows={chatMetrics as ChatMetricRow[]} />}

      <section className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-[minmax(0,1fr)_2fr] sm:p-5" aria-label="นัดหมายวันนี้">
        <div className="grid content-start gap-1 rounded-xl bg-zinc-50 p-4">
          <p className="text-sm font-medium text-zinc-600">นัดวันนี้</p>
          <p className="text-4xl font-bold">{todayBookingCount}</p>
          <p className="text-sm text-zinc-600">รอชำระ/ยืนยัน {waitingPaymentCount} · ยืนยันแล้ว {confirmedTodayCount} · มาถึงแล้ว {arrivedTodayCount}</p>
          <Link href={`${base}/bookings?date=${today}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-brand underline">เปิดตารางวันนี้และดูนัดที่รอชำระ</Link>
        </div>
        <div className="grid content-start gap-3">
          <h2 className="text-lg font-semibold">นัดถัดไป</h2>
          {upcoming.length ? upcoming.map((booking) => (
            <div key={booking.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3 last:border-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate font-semibold">{formatTime(booking.starts_at, shop.timezone)} · {booking.customers[0]?.display_name ?? booking.walkin_name ?? "ลูกค้า"}</p>
                <p className="text-sm text-zinc-600">{booking.services[0]?.name ?? `ไม่ระบุ${labels.service}`} · {booking.staff[0]?.name ?? `ไม่ระบุ${labels.staff}`}</p>
              </div>
              <span className="shrink-0 rounded-full bg-zinc-100 px-3 py-1 text-sm">{BOOKING_STATUS[booking.status] ?? booking.status}</span>
            </div>
          )) : <p className="rounded-xl bg-zinc-50 p-4 text-zinc-600">วันนี้ยังไม่มีนัดที่กำลังจะมาถึง</p>}
        </div>
      </section>

      <section className="grid gap-3" aria-label="ทางลัดจัดการร้าน">
        <div>
          <h2 className="text-lg font-semibold">{ownerSoloMode ? "ร้านเจ้าของลงมือทำเอง" : "งานที่ทำบ่อย"}</h2>
          {ownerSoloMode && <p className="text-sm text-zinc-600">ใช้บัญชีเดิมจัดคิว ปิดงาน และจัดการบริการได้ ตารางร้านเป็นเวลาเริ่มต้นของคุณ</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Link href={`${base}/bookings?date=${today}`} className="flex min-h-16 items-center rounded-2xl bg-brand px-4 font-semibold text-white shadow-sm">ตารางนัดวันนี้</Link>
          <Link href={`${base}/bookings?date=${today}&walkin=1`} className="flex min-h-16 items-center rounded-2xl bg-white px-4 font-semibold shadow-sm">เพิ่ม walk-in</Link>
          <Link href={`${base}/services`} className="flex min-h-16 items-center rounded-2xl bg-white px-4 font-semibold shadow-sm">{ownerSoloMode && shop.type !== "clinic" ? "บริการและบริการที่ฉันรับทำ" : `จัดการ${labels.service}`}</Link>
          {ownerSoloMode ? (
            <Link href={`${base}/staff`} className="flex min-h-16 items-center rounded-2xl bg-white px-4 font-semibold shadow-sm">ตั้งเวลารับงานของฉัน</Link>
          ) : (
            <>
              <Link href={`${base}/staff`} className="flex min-h-16 items-center rounded-2xl bg-white px-4 font-semibold shadow-sm">จัดการ{labels.staff}</Link>
              <Link href={`${base}/hours`} className="flex min-h-16 items-center rounded-2xl bg-white px-4 font-semibold shadow-sm">ตั้งเวลาเปิดร้าน</Link>
              <a href={`/s/${slug}`} target="_blank" rel="noreferrer" className="flex min-h-16 items-center rounded-2xl bg-white px-4 font-semibold shadow-sm">เปิดหน้าร้านลูกค้า</a>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

export const instant = false;
