import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { loadShopCard } from "@/lib/line/shop-card-reply";
import { buildMessengerShopCard } from "./cards";
import { sendMessenger } from "./graph";

type ReplyRow = { id: string; shop_id: string; to_psid: string; body: string; lease_token: string };
type Outcome = "sent" | "retry" | "failed";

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
