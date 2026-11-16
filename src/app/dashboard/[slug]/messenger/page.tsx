import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { messengerVerifyToken } from "@/lib/messenger/signature";
import { OwnerOnly } from "../owner-only";
import { MessengerChannelForm, MessengerMenuForm } from "./form";

export default async function MessengerSettingsPage(props: PageProps<"/dashboard/[slug]/messenger">) {
  const { slug } = await props.params;
  const { shop, role, supabase } = await getShopAccess(slug);
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase.from("shops")
    .select("messenger_page_id, messenger_token_secret_id, messenger_app_secret_secret_id")
    .eq("id", shop.id)
    .single<{ messenger_page_id: string | null; messenger_token_secret_id: string | null; messenger_app_secret_secret_id: string | null }>();
  const { data: secret } = data?.messenger_page_id ? await supabaseAdmin().rpc("messenger_app_secret", { p_shop: shop.id }) : { data: null };
  const verifyToken = typeof secret === "string" && secret ? messengerVerifyToken(secret, shop.id) : null;
  const base = process.env.APP_BASE_URL;
  const webhookUrl = base ? new URL(`/api/messenger/webhook/${encodeURIComponent(slug)}`, base).toString() : `https://[โดเมนของระบบ]/api/messenger/webhook/${slug}`;
  return <div className="grid gap-5">
    <MessengerChannelForm slug={slug} pageId={data?.messenger_page_id ?? null} hasToken={Boolean(data?.messenger_token_secret_id)} hasAppSecret={Boolean(data?.messenger_app_secret_secret_id)} webhookUrl={webhookUrl} verifyToken={verifyToken} />
    {data?.messenger_page_id && <MessengerMenuForm slug={slug} shopType={shop.type} />}
  </div>;
}

export const instant = false;
