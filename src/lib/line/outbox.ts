import "server-only";
import { formatBaht } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";

type OutboxRow = {
  id: string;
  shop_id: string;
  to_line_user_id: string;
  template: string;
  payload: Record<string, unknown>;
  lease_token: string;
};

type Shop = { name: string; timezone: string };
type Booking = { status: string; starts_at: string; code: string };
type Order = { status: string; pickup_at: string; queue_no: number };
type Reservation = { status: string; party_size: number; table_label: string | null; deposit_satang: number; events: { title: string; starts_at: string; venue_name: string | null; cancelled_at: string | null } | null; event_zones: { name: string; kind: string } | null };
type Outcome = "sent" | "retry" | "failed" | "cancelled";
type DeliveryOutcome = Exclude<Outcome, "cancelled">;
type ReplyRow = { id: string; shop_id: string; to_line_user_id: string; body: string; lease_token: string };

function dateLabel(value: string, timezone: string) {
  return new Intl.DateTimeFormat("th-TH-u-ca-gregory", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function lineMessage(row: OutboxRow, shop: Shop, booking: Booking | null, order: Order | null, now = Date.now()) {
  if (row.template.startsWith("booking_") || row.template === "shop_booking_new") {
    if (!booking) return null;
    const sameTime = new Date(booking.starts_at).getTime() === new Date(String(row.payload.startsAt)).getTime();
    if (row.template === "booking_cancelled") {
      if (booking.status !== "cancelled") return null;
      return `${shop.name}\nยกเลิกการจอง ${booking.code} แล้ว`;
    }
    if (!sameTime || booking.status !== "confirmed") return null;
    const when = dateLabel(booking.starts_at, shop.timezone);
    if (row.template === "booking_reminder") {
      if (new Date(booking.starts_at).getTime() <= now) return null;
      return `${shop.name}\nเตือนนัดหมาย ${booking.code}\n${when}`;
    }
    if (row.template === "booking_rescheduled") return `${shop.name}\nเลื่อนนัดหมาย ${booking.code} เป็น ${when}`;
    if (row.template === "shop_booking_new") return `${shop.name}\nมีการจองใหม่ ${booking.code}\n${when}`;
    if (row.template === "booking_confirmed") return `${shop.name}\nยืนยันการจอง ${booking.code}\n${when}`;
    return null;
  }
  if (!order) return null;
  if (row.template === "order_cancelled" && order.status === "cancelled") return `${shop.name}\nยกเลิกออเดอร์คิว ${order.queue_no} แล้ว`;
  if (row.template === "order_ready" && order.status === "ready") return `${shop.name}\nอาหารคิว ${order.queue_no} พร้อมรับแล้ว`;
  if (row.template === "shop_order_new" && ["wait", "cooking", "ready"].includes(order.status)) {
    return `${shop.name}\nมีออเดอร์ใหม่ คิว ${order.queue_no}\nรับ ${dateLabel(order.pickup_at, shop.timezone)}`;
  }
  return null;
}

type WaitlistRow = { status: string; party_size: number; event_id: string; events: { title: string; starts_at: string; cancelled_at: string | null } | null; event_zones: { name: string } | null; shops: { slug: string } | null };

export function waitlistMessage(shopName: string, w: WaitlistRow | null, baseUrl: string | undefined, now = Date.now()) {
  if (!w || w.status !== "notified" || !w.events || w.events.cancelled_at || new Date(w.events.starts_at).getTime() <= now) return null;
  const link = baseUrl && w.shops ? `\n${new URL(`/s/${w.shops.slug}/e/${w.event_id}`, baseUrl).toString()}` : "";
  return `${shopName}\nมีที่ว่างแล้ว ${w.events.title}\nโซน ${w.event_zones?.name ?? ""} · ${w.party_size} คน\nใครจองก่อนได้ก่อน รีบจองได้เลย${link}`;
}

export async function loadWaitlistMessage(shopId: string, waitlistId: unknown, shopName: string) {
  const { data, error } = await supabaseAdmin().from("event_waitlist").select("status, party_size, event_id, events(title, starts_at, cancelled_at), event_zones(name), shops(slug)").eq("id", waitlistId).eq("shop_id", shopId).maybeSingle<WaitlistRow>();
  if (error) throw new Error("waitlist unavailable");
  return waitlistMessage(shopName, data, process.env.APP_BASE_URL);
}

export function paymentReviewMessage(shop: Shop, payment: { status: string; review_requested_at: string | null; reported_paid_satang: number | null } | null) {
  if (!payment || payment.status !== "pending" || !payment.review_requested_at) return null;
  return `${shop.name}\nมีสลิปรอตรวจ${payment.reported_paid_satang ? ` ${formatBaht(payment.reported_paid_satang)}` : ""}\nตรวจได้ที่หลังร้าน หน้าการชำระเงิน`;
}

export function eventReservationMessage(row: OutboxRow, shop: Shop, reservation: Reservation | null, now = Date.now()) {
  const event = reservation?.events;
  if (!reservation || !event) return null;
  const ticket = reservation.event_zones?.kind === "ticket";
  const unit = ticket ? "ที่นั่ง" : "โต๊ะ";
  const where = `${event.title}\n${dateLabel(event.starts_at, shop.timezone)}${event.venue_name ? `\n${event.venue_name}` : ""}\n${reservation.event_zones?.name ?? ""}${reservation.table_label ? ` · โต๊ะ ${reservation.table_label}` : ""} · ${reservation.party_size} ${ticket ? "ที่นั่ง" : "คน"}`;
  if (row.template === "event_reservation_cancelled") {
    if (reservation.status !== "cancelled") return null;
    if (!event.cancelled_at) return `${shop.name}\nยกเลิกการจอง${unit}แล้ว\n${event.title}`;
    return `${shop.name}\nร้านยกเลิกงาน ${event.title}\nการจอง${unit}ของคุณถูกยกเลิกแล้ว${reservation.deposit_satang > 0 ? `\nหากชำระ${ticket ? "ค่าบัตร" : "มัดจำ"}แล้ว ร้านจะติดต่อเรื่องคืนเงิน` : ""}`;
  }
  if (row.template === "event_reservation_rescheduled") {
    if (!["confirmed", "pending_payment"].includes(reservation.status) || new Date(event.starts_at).getTime() !== new Date(String(row.payload.startsAt)).getTime()) return null;
    return `${shop.name}\nเลื่อนงานเป็นวันใหม่\n${where}\nตั๋วเดิมยังใช้ได้ ถ้ามาไม่ได้ ยกเลิกได้ที่การจองของฉัน`;
  }
  if (reservation.status !== "confirmed") return null;
  if (row.template === "event_reservation_confirmed") return `${shop.name}\nยืนยันการจอง${unit}\n${where}`;
  if (row.template === "shop_event_reservation_new") return `${shop.name}\nมีการจอง${unit}ใหม่\n${where}`;
  if (row.template === "event_reservation_table") return reservation.table_label ? `${shop.name}\nร้านจัดโต๊ะให้แล้ว\n${where}` : null;
  if (row.template === "event_reservation_reminder") return new Date(event.starts_at).getTime() > now ? `${shop.name}\nเตือนงานพรุ่งนี้\n${where}` : null;
  return null;
}

export async function pushLine(id: string, to: string, token: string, message: string, fetcher: typeof fetch = fetch): Promise<{ outcome: DeliveryOutcome; error: string | null }> {
  try {
    const response = await fetcher("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Line-Retry-Key": id,
      },
      body: JSON.stringify({ to, messages: [{ type: "text", text: message.slice(0, 5000) }] }),
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok || response.status === 409) return { outcome: "sent", error: null };
    return { outcome: response.status === 429 || response.status >= 500 ? "retry" : "failed", error: `LINE HTTP ${response.status}` };
  } catch {
    return { outcome: "retry", error: "LINE network error" };
  }
}

async function deliver(row: OutboxRow) {
  const db = supabaseAdmin();
  let outcome: Outcome = "retry";
  let error: string | null = "worker error";
  try {
    const { data: shop, error: shopError } = await db.from("shops").select("name, timezone").eq("id", row.shop_id).maybeSingle<Shop>();
    if (shopError || !shop) throw new Error("shop unavailable");
    let booking: Booking | null = null;
    let order: Order | null = null;
    let message: string | null = null;
    const isEventReservation = row.template.startsWith("event_reservation_") || row.template === "shop_event_reservation_new";
    if (row.template === "event_waitlist_open") {
      message = await loadWaitlistMessage(row.shop_id, row.payload.waitlistId, shop.name);
    } else if (row.template === "shop_payment_review") {
      const result = await db.from("payments").select("status, review_requested_at, reported_paid_satang").eq("id", row.payload.paymentId).eq("shop_id", row.shop_id).maybeSingle<{ status: string; review_requested_at: string | null; reported_paid_satang: number | null }>();
      if (result.error) throw new Error("payment unavailable");
      message = paymentReviewMessage(shop, result.data);
    } else if (row.template === "shop_support_reply") {
      message = `ทีมงาน Queue Desk ตอบข้อความของร้าน ${shop.name} แล้ว ดูได้ที่เมนู "ติดต่อทีมงาน" ในหลังร้าน`;
    } else if (isEventReservation) {
      const result = await db.from("event_reservations").select("status, party_size, table_label, deposit_satang, events(title, starts_at, venue_name, cancelled_at), event_zones(name, kind)").eq("id", row.payload.reservationId).eq("shop_id", row.shop_id).maybeSingle<Reservation>();
      if (result.error) throw new Error("reservation unavailable");
      message = eventReservationMessage(row, shop, result.data);
    } else if (row.template.startsWith("booking_") || row.template === "shop_booking_new") {
      const result = await db.from("bookings").select("status, starts_at, code").eq("id", row.payload.bookingId).eq("shop_id", row.shop_id).maybeSingle<Booking>();
      if (result.error) throw new Error("booking unavailable");
      booking = result.data;
    } else {
      const result = await db.from("orders").select("status, pickup_at, queue_no").eq("id", row.payload.orderId).eq("shop_id", row.shop_id).maybeSingle<Order>();
      if (result.error) throw new Error("order unavailable");
      order = result.data;
    }
    if (!isEventReservation && row.template !== "shop_payment_review" && row.template !== "shop_support_reply" && row.template !== "event_waitlist_open") message = lineMessage(row, shop, booking, order);
    if (!message) {
      outcome = "cancelled";
      error = "stale event";
    } else {
      const token = await db.rpc("line_delivery_token", { p_shop: row.shop_id });
      if (token.error || typeof token.data !== "string" || !token.data) throw new Error("LINE token unavailable");
      ({ outcome, error } = await pushLine(row.id, row.to_line_user_id, token.data, message));
    }
  } catch {
    outcome = "retry";
    error = "worker error";
  }
  const finished = await db.rpc("finish_line_notification", {
    p_id: row.id,
    p_lease: row.lease_token,
    p_outcome: outcome,
    p_error: error,
  });
  if (finished.error) throw new Error("unable to finish LINE notification");
  return outcome;
}

export async function processLineNotifications() {
  const { data, error } = await supabaseAdmin().rpc("claim_line_notifications", { p_limit: 20 });
  if (error) throw new Error("unable to claim LINE notifications");
  const rows = (data ?? []) as OutboxRow[];
  const outcomes: Outcome[] = [];
  for (let i = 0; i < rows.length; i += 5) {
    const batch = await Promise.all(rows.slice(i, i + 5).map(deliver));
    outcomes.push(...batch);
  }
  return { processed: outcomes.length, sent: outcomes.filter((value) => value === "sent").length };
}

async function deliverLineReply(row: ReplyRow): Promise<Outcome> {
  const db = supabaseAdmin();
  let outcome: DeliveryOutcome = "retry";
  let error: string | null = "worker error";
  try {
    const { data: token, error: tokenError } = await db.rpc("line_delivery_token", { p_shop: row.shop_id });
    if (tokenError || typeof token !== "string" || !token) throw new Error("LINE token unavailable");
    ({ outcome, error } = await pushLine(row.id, row.to_line_user_id, token, row.body));
  } catch {
    outcome = "retry";
    error = "LINE reply delivery error";
  }
  const { error: finishError } = await db.rpc("finish_line_reply", {
    p_id: row.id,
    p_lease: row.lease_token,
    p_outcome: outcome,
    p_error: error,
  });
  if (finishError) throw new Error("unable to finish LINE reply");
  return outcome;
}

export async function deliverQueuedLineReply(shopId: string, messageId: string) {
  const { data, error } = await supabaseAdmin().rpc("claim_line_reply_now", { p_shop: shopId, p_id: messageId });
  if (error) throw new Error("unable to claim LINE reply");
  const row = ((data ?? []) as ReplyRow[])[0];
  return row ? deliverLineReply(row) : null;
}

export async function processLineReplies() {
  const { data, error } = await supabaseAdmin().rpc("claim_line_replies", { p_limit: 20 });
  if (error) throw new Error("unable to claim LINE replies");
  const rows = (data ?? []) as ReplyRow[];
  const outcomes: Outcome[] = [];
  for (let i = 0; i < rows.length; i += 5) {
    outcomes.push(...await Promise.all(rows.slice(i, i + 5).map(deliverLineReply)));
  }
  return { processed: outcomes.length, sent: outcomes.filter((value) => value === "sent").length };
}
