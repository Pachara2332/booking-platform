import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { LineInbox } from "./view";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getLineProfile } from "@/lib/line/profile";

export default async function LineInboxPage(props: PageProps<"/dashboard/[slug]/inbox">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { shop, role, supabase } = await getShopAccess(slug);
  if (role === "kitchen") notFound();
  const { data: conversations } = await supabase.from("line_conversations")
    .select("id, line_user_id, unread_count, is_following, last_customer_message_at, last_message_at, last_message_preview")
    .eq("shop_id", shop.id)
    .order("last_message_at", { ascending: false })
    .limit(100);
  const rows = conversations ?? [];
  const selectedId = typeof search.conversation === "string" && rows.some((row) => row.id === search.conversation)
    ? search.conversation
    : null;
  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const { data: token } = rows.length ? await supabaseAdmin().rpc("line_delivery_token", { p_shop: shop.id }) : { data: null };
  const profiles: Record<string, { displayName: string; pictureUrl: string | null }> = {};
  if (typeof token === "string" && token) {
    const signal = AbortSignal.timeout(3500);
    const profileRows = selected ? [selected, ...rows.filter((row) => row.id !== selected.id)] : rows;
    for (let i = 0; i < profileRows.length && !signal.aborted; i += 10) {
      const batch = profileRows.slice(i, i + 10);
      const results = await Promise.all(batch.map((row) => getLineProfile(token, row.line_user_id, signal)));
      batch.forEach((row, index) => { if (results[index]) profiles[row.line_user_id] = results[index]; });
    }
  }
  const userIds = rows.map((row) => row.line_user_id);
  const { data: customers } = userIds.length
    ? await supabase.from("customers").select("line_user_id, display_name").eq("shop_id", shop.id).in("line_user_id", userIds)
    : { data: [] as { line_user_id: string; display_name: string | null }[] };
  const { data: messages } = selected
    ? await supabase.from("line_messages").select("id, direction, body, status, last_error, created_at, sent_at, sent_by").eq("shop_id", shop.id).eq("conversation_id", selected.id).order("created_at", { ascending: false }).limit(200)
    : { data: [] };
  const { data: replyAllowed } = selected
    ? await supabase.rpc("can_reply_line_conversation", { p_conversation: selected.id })
    : { data: false };
  return <LineInbox
    slug={slug}
    shopId={shop.id}
    conversations={rows}
    customerNames={Object.fromEntries((customers ?? []).map((customer) => [customer.line_user_id, customer.display_name]))}
    profiles={profiles}
    selected={selected}
    messages={(messages ?? []).slice().reverse()}
    canReply={replyAllowed === true}
  />;
}

export const instant = false;
