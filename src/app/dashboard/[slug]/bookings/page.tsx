import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { isAppointmentShop } from "@/lib/shop-access";
import { zonedTime } from "@/lib/booking/availability";
import { addDays, localDate, weekdayOf } from "@/lib/shop-public";
import { Schedule } from "./schedule";

export default async function BookingsPage(props: PageProps<"/dashboard/[slug]/bookings">) {
  const { slug } = await props.params;
  const sp = await props.searchParams;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (!isAppointmentShop(shop.type) || role === "kitchen") notFound();

  const today = localDate(new Date(), shop.timezone);
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const from = zonedTime(date, "00:00", shop.timezone).toISOString();
  const to = zonedTime(addDays(date, 1), "00:00", shop.timezone).toISOString();
  const upcomingFrom = new Date().toISOString();
  const upcomingBookingsQuery = () =>
    supabase
      .from("bookings")
      .select("id, starts_at, ends_at, status, staff_id, walkin_name, services(name), customers(display_name)")
      .eq("shop_id", shop.id)
      .in("status", ["pending_payment", "confirmed"])
      .gte("starts_at", upcomingFrom)
      .order("starts_at")
      .order("id");

  const [{ data: staff }, { data: services }, { data: staffServices }, { data: hours }, { data: bookings }, upcomingBookingsResult] = await Promise.all([
    supabase.from("staff").select("id, name").eq("shop_id", shop.id).eq("active", true).order("sort").order("name"),
    supabase.from("services").select("id, name, duration_min").eq("shop_id", shop.id).eq("active", true).order("sort"),
    supabase.from("staff_services").select("staff_id, service_id").eq("shop_id", shop.id),
    supabase.from("opening_hours").select("opens, closes").eq("shop_id", shop.id).eq("weekday", weekdayOf(date)).maybeSingle<{ opens: string; closes: string }>(),
    supabase
      .from("bookings")
      .select("id, code, starts_at, ends_at, status, source, walkin_name, price_satang, deposit_satang, staff_id, service_id, customer_id, services(name), customers(display_name, phone, visit_count, note)")
      .eq("shop_id", shop.id)
      .neq("status", "cancelled")
      .lt("starts_at", to)
      .gt("ends_at", from)
      .order("starts_at"),
    upcomingBookingsQuery().range(0, 999),
  ]);
  if (upcomingBookingsResult.error) throw upcomingBookingsResult.error;
  const upcomingBookings = [...(upcomingBookingsResult.data ?? [])];
  let upcomingOffset = 1000;
  while (upcomingBookingsResult.data?.length === 1000) {
    const { data, error } = await upcomingBookingsQuery().range(upcomingOffset, upcomingOffset + 999);
    if (error) throw error;
    upcomingBookings.push(...(data ?? []));
    if (!data || data.length < 1000) break;
    upcomingOffset += 1000;
  }
  const bookingIds = (bookings ?? []).map((booking) => booking.id);
  let requests: { id: string; customer_request: string }[] = [];
  let photoBookingIds: string[] = [];
  let bookingPayments: { booking_id: string; purpose: string; status: string; paid_satang: number | null }[] = [];
  if (bookingIds.length) {
    const [requestResult, photoResult, paymentResult] = await Promise.all([
      supabase.from("bookings").select("id, customer_request").eq("shop_id", shop.id).in("id", bookingIds),
      supabase.from("booking_reference_photos").select("booking_id").eq("shop_id", shop.id).in("booking_id", bookingIds),
      supabase.from("payments").select("booking_id, purpose, status, paid_satang").eq("shop_id", shop.id).in("booking_id", bookingIds),
    ]);
    requests = (requestResult.data ?? []) as { id: string; customer_request: string }[];
    photoBookingIds = (photoResult.data ?? []).map((photo) => photo.booking_id as string);
    bookingPayments = (paymentResult.data ?? []) as typeof bookingPayments;
  }
  const customerIds = [...new Set((bookings ?? []).map((booking) => booking.customer_id).filter((id): id is string => Boolean(id)))];
  const { data: ledgerData } = customerIds.length
    ? await supabase.from("prepaid_ledger").select("customer_id, kind, service_id, amount_satang, sessions").eq("shop_id", shop.id).in("kind", ["credit", "course"]).in("customer_id", customerIds)
    : { data: null };
  const creditBy = new Map<string, number>();
  const sessionsBy = new Map<string, number>();
  for (const row of (ledgerData ?? []) as { customer_id: string; kind: string; service_id: string | null; amount_satang: number; sessions: number }[]) {
    if (row.kind === "credit") creditBy.set(row.customer_id, (creditBy.get(row.customer_id) ?? 0) + row.amount_satang);
    else sessionsBy.set(`${row.customer_id}:${row.service_id}`, (sessionsBy.get(`${row.customer_id}:${row.service_id}`) ?? 0) + row.sessions);
  }
  const requestsByBooking = new Map(requests.map((request) => [request.id, request.customer_request]));
  const paidByBooking = new Map<string, number>();
  const balancePaymentBookings = new Set<string>();
  for (const payment of bookingPayments) {
    if (payment.status === "verified") paidByBooking.set(payment.booking_id, (paidByBooking.get(payment.booking_id) ?? 0) + (payment.paid_satang ?? 0));
    if (payment.purpose === "balance" && ["pending", "verified", "refund_pending"].includes(payment.status)) balancePaymentBookings.add(payment.booking_id);
  }

  return (
    <Schedule
      slug={slug}
      shopType={shop.type}
      timeZone={shop.timezone}
      date={date}
      today={today}
      bookingDaysAhead={shop.booking_days_ahead}
      initialWalkin={sp.walkin === "1"}
      opens={hours?.opens.slice(0, 5) ?? "09:00"}
      closes={hours?.closes.slice(0, 5) ?? "20:00"}
      staff={staff ?? []}
      services={services ?? []}
      staffServices={staffServices ?? []}
      upcomingBookings={upcomingBookings}
      bookings={(bookings ?? []).map((booking) => ({
        ...booking,
        paid_satang: paidByBooking.get(booking.id) ?? 0,
        balance_satang: Math.max(booking.price_satang - (paidByBooking.get(booking.id) ?? 0), 0),
        hasBalancePayment: balancePaymentBookings.has(booking.id),
        prepaidCredit: booking.customer_id ? creditBy.get(booking.customer_id) ?? 0 : 0,
        prepaidSessions: booking.customer_id ? sessionsBy.get(`${booking.customer_id}:${booking.service_id}`) ?? 0 : 0,
        customer_request: requestsByBooking.get(booking.id) ?? "",
        hasReferencePhoto: photoBookingIds.includes(booking.id),
      })) as never}
    />
  );
}

export const instant = false;
