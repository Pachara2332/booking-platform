import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { loadShopCard } from "@/lib/line/shop-card-reply";
import { eventReservationMessage, lineMessage, loadWaitlistMessage } from "@/lib/line/outbox";
import { buildMessengerShopCard } from "./cards";
import { sendMessenger } from "./graph";

type ReplyRow = { id: string; shop_id: string; to_psid: string; body: string; lease_token: string };
type Outcome = "sent" | "retry" | "failed";
type NotificationRow = { id: string; shop_id: string; psid: string; template: string; payload: Record<string, unknown>; lease_token: string };
type NotificationOutcome = Outcome | "cancelled";

export async function messengerCredentials(shopId: string) {
  const db = supabaseAdmin();
  const [token, secret] = await Promise.all([
    db.rpc("messenger_delivery_token", { p_shop: shopId }),
    db.rpc("messenger_app_secret", { p_shop: shopId }),
  ]);
  if (token.error || secret.error || typeof token.data !== "string" || !token.data || typeof secret.data !== "string" || !secret.data) {
    throw new Error("Messenger credentials unavailable");
  }
  return { token: token.data, appSecret: secret.data };
}

export async function replyMessengerShopCard(shopId: string, psid: string, kind: "services" | "contact") {
  const [{ shop, items, hours, shopUrl }, { token, appSecret }] = await Promise.all([loadShopCard(shopId, kind), messengerCredentials(shopId)]);
  const result = await sendMessenger(token, appSecret, psid, buildMessengerShopCard(kind, shop, items, hours, shopUrl));
  if (result.outcome !== "sent") throw new Error(result.error ?? "Messenger card failed");
}

export async function replyMessengerLinked(shopId: string, psid: string, shopName: string) {
  const { token, appSecret } = await messengerCredentials(shopId);
  const text = `${shopName}\nเชื่อมการแจ้งเตือนทาง Messenger แล้ว ร้านจะแจ้งสถานะการจองและออเดอร์ในแชทนี้\nทักแชทนี้ได้ทุกเมื่อ Messenger ให้ร้านส่งแจ้งเตือนได้ภายใน 24 ชั่วโมงหลังคุณทักล่าสุด`;
  const result = await sendMessenger(token, appSecret, psid, { text: text.slice(0, 2000) });
  if (result.outcome !== "sent") throw new Error(result.error ?? "Messenger link reply failed");
}

export async function messengerNotificationText(row: NotificationRow) {
  const db = supabaseAdmin();
  const { data: shop, error } = await db.from("shops").select("name, timezone").eq("id", row.shop_id).maybeSingle<{ name: string; timezone: string }>();
  if (error || !shop) throw new Error("shop unavailable");
  const target = { ...row, to_line_user_id: row.psid };
  if (row.template === "event_waitlist_open") return loadWaitlistMessage(row.shop_id, row.payload.waitlistId, shop.name);
  if (row.template.startsWith("event_reservation_")) {
    const result = await db.from("event_reservations").select("status, party_size, table_label, deposit_satang, events(title, starts_at, venue_name, cancelled_at), event_zones(name, kind)").eq("id", row.payload.reservationId).eq("shop_id", row.shop_id).maybeSingle<NonNullable<Parameters<typeof eventReservationMessage>[2]>>();
    if (result.error) throw new Error("reservation unavailable");
    return eventReservationMessage(target, shop, result.data);
  }
  if (row.template.startsWith("booking_")) {
    const result = await db.from("bookings").select("status, starts_at, code").eq("id", row.payload.bookingId).eq("shop_id", row.shop_id).maybeSingle<NonNullable<Parameters<typeof lineMessage>[2]>>();
    if (result.error) throw new Error("booking unavailable");
    return lineMessage(target, shop, result.data, null);
  }
  if (row.template.startsWith("order_")) {
    const result = await db.from("orders").select("status, pickup_at, queue_no").eq("id", row.payload.orderId).eq("shop_id", row.shop_id).maybeSingle<NonNullable<Parameters<typeof lineMessage>[3]>>();
    if (result.error) throw new Error("order unavailable");
    return lineMessage(target, shop, null, result.data);
  }
  return null;
}

async function deliverMessengerNotification(row: NotificationRow): Promise<NotificationOutcome> {
  let outcome: NotificationOutcome = "retry";
  let error: string | null = "worker error";
  try {
    const message = await messengerNotificationText(row);
    if (!message) {
      outcome = "cancelled";
      error = "stale event";
    } else {
      const { token, appSecret } = await messengerCredentials(row.shop_id);
      ({ outcome, error } = await sendMessenger(token, appSecret, row.psid, { text: message.slice(0, 2000) }, fetch, "UPDATE"));
    }
  } catch {
    outcome = "retry";
    error = "worker error";
  }
  const { error: finishError } = await supabaseAdmin().rpc("finish_messenger_notification", {
    p_id: row.id,
    p_lease: row.lease_token,
    p_outcome: outcome,
    p_error: error,
  });
  if (finishError) throw new Error("unable to finish Messenger notification");
  return outcome;
}

export async function processMessengerNotifications() {
  const { data, error } = await supabaseAdmin().rpc("claim_messenger_notifications", { p_limit: 20 });
  if (error) throw new Error("unable to claim Messenger notifications");
  const rows = (data ?? []) as NotificationRow[];
  const outcomes: NotificationOutcome[] = [];
  for (let i = 0; i < rows.length; i += 5) {
    outcomes.push(...await Promise.all(rows.slice(i, i + 5).map(deliverMessengerNotification)));
  }
  return { processed: outcomes.length, sent: outcomes.filter((value) => value === "sent").length };
}

async function deliverMessengerReply(row: ReplyRow): Promise<Outcome> {
  let outcome: Outcome = "retry";
  let error: string | null = "worker error";
  try {
    const { token, appSecret } = await messengerCredentials(row.shop_id);
    ({ outcome, error } = await sendMessenger(token, appSecret, row.to_psid, { text: row.body.slice(0, 2000) }));
  } catch {
    outcome = "retry";
    error = "Messenger reply delivery error";
  }
  const { error: finishError } = await supabaseAdmin().rpc("finish_messenger_reply", {
    p_id: row.id,
    p_lease: row.lease_token,
    p_outcome: outcome,
    p_error: error,
  });
  if (finishError) throw new Error("unable to finish Messenger reply");
  return outcome;
}

export async function deliverQueuedMessengerReply(shopId: string, messageId: string) {
  const { data, error } = await supabaseAdmin().rpc("claim_messenger_reply_now", { p_shop: shopId, p_id: messageId });
  if (error) throw new Error("unable to claim Messenger reply");
  const row = ((data ?? []) as ReplyRow[])[0];
  return row ? deliverMessengerReply(row) : null;
}

export async function processMessengerReplies() {
  const { data, error } = await supabaseAdmin().rpc("claim_messenger_replies", { p_limit: 20 });
  if (error) throw new Error("unable to claim Messenger replies");
  const rows = (data ?? []) as ReplyRow[];
  const outcomes: Outcome[] = [];
  for (let i = 0; i < rows.length; i += 5) {
    outcomes.push(...await Promise.all(rows.slice(i, i + 5).map(deliverMessengerReply)));
  }
  return { processed: outcomes.length, sent: outcomes.filter((value) => value === "sent").length };
}
