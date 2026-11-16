import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { LineInbox, type Conversation, type InboxChannel } from "./view";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getLineProfile } from "@/lib/line/profile";
import { getMessengerProfile } from "@/lib/messenger/graph";
import { messengerCredentials } from "@/lib/messenger/outbox";
import { canManageShop } from "@/lib/shop-access";
import { addDays, localDate } from "@/lib/shop-public";
import { zonedTime } from "@/lib/booking/availability";
import { ChatMetrics, type ChatMetricRow } from "../chat-metrics";

type Profile = { displayName: string; pictureUrl: string | null };

async function loadProfiles(rows: Conversation[], selected: Conversation | null, lookup: (userId: string, signal: AbortSignal) => Promise<Profile | null>) {
  const profiles: Record<string, Profile> = {};
  const signal = AbortSignal.timeout(3500);
  const profileRows = selected ? [selected, ...rows.filter((row) => row.id !== selected.id)] : rows;
  for (let i = 0; i < profileRows.length && !signal.aborted; i += 10) {
    const batch = profileRows.slice(i, i + 10);
    const results = await Promise.all(batch.map((row) => lookup(row.user_id, signal)));
    batch.forEach((row, index) => { if (results[index]) profiles[row.user_id] = results[index]; });
  }
  return profiles;
}

export default async function LineInboxPage(props: PageProps<"/dashboard/[slug]/inbox">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { shop, role, supabase } = await getShopAccess(slug);
  if (role === "kitchen") notFound();
  const channel: InboxChannel = search.channel === "messenger" ? "messenger" : "line";
  const messenger = channel === "messenger";
  const { data: conversations } = messenger
    ? await supabase.from("messenger_conversations")
      .select("id, psid, unread_count, last_customer_message_at, last_message_at, last_message_preview")
      .eq("shop_id", shop.id).order("last_message_at", { ascending: false }).limit(100)
    : await supabase.from("line_conversations")
      .select("id, line_user_id, unread_count, is_following, last_customer_message_at, last_message_at, last_message_preview")
      .eq("shop_id", shop.id).order("last_message_at", { ascending: false }).limit(100);
  const rows: Conversation[] = (conversations ?? []).map((row) => "psid" in row
    ? { ...row, user_id: row.psid, is_following: false }
    : { ...row, user_id: row.line_user_id });
  const selectedId = typeof search.conversation === "string" && rows.some((row) => row.id === search.conversation)
    ? search.conversation
    : null;
  const selected = rows.find((row) => row.id === selectedId) ?? null;
  let profiles: Record<string, Profile> = {};
  if (rows.length && messenger) {
    const credentials = await messengerCredentials(shop.id).catch(() => null);
    if (credentials) profiles = await loadProfiles(rows, selected, (userId, signal) => getMessengerProfile(credentials.token, credentials.appSecret, userId, signal));
  } else if (rows.length) {
    const { data: token } = await supabaseAdmin().rpc("line_delivery_token", { p_shop: shop.id });
    if (typeof token === "string" && token) profiles = await loadProfiles(rows, selected, (userId, signal) => getLineProfile(token, userId, signal));
  }
  const userIds = rows.map((row) => row.user_id);
  const { data: customers } = !messenger && userIds.length
    ? await supabase.from("customers").select("line_user_id, display_name").eq("shop_id", shop.id).in("line_user_id", userIds)
    : { data: [] as { line_user_id: string; display_name: string | null }[] };
  const { data: messages } = selected
    ? await supabase.from(messenger ? "messenger_messages" : "line_messages").select("id, direction, body, status, last_error, created_at, sent_at, sent_by").eq("shop_id", shop.id).eq("conversation_id", selected.id).order("created_at", { ascending: false }).limit(200)
    : { data: [] };
  const { data: replyAllowed } = selected
    ? await supabase.rpc(messenger ? "can_reply_messenger_conversation" : "can_reply_line_conversation", { p_conversation: selected.id })
    : { data: false };
  const today = localDate(new Date(), shop.timezone);
  const { data: chatMetrics } = canManageShop(role)
    ? await supabase.rpc("shop_chat_metrics", { p_shop: shop.id, p_start: zonedTime(today, "00:00", shop.timezone).toISOString(), p_end: zonedTime(addDays(today, 1), "00:00", shop.timezone).toISOString() })
    : { data: null };
  return <div className="grid gap-5">
    {chatMetrics && <ChatMetrics slug={slug} rows={chatMetrics as ChatMetricRow[]} title="ลูกค้าทักแชทวันนี้" />}
    <LineInbox
      key={channel}
      channel={channel}
      slug={slug}
      shopId={shop.id}
      conversations={rows}
      customerNames={Object.fromEntries((customers ?? []).map((customer) => [customer.line_user_id, customer.display_name]))}
      profiles={profiles}
      selected={selected}
      messages={(messages ?? []).slice().reverse()}
      canReply={replyAllowed === true}
    />
  </div>;
}

export const instant = false;
