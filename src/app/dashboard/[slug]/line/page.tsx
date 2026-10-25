import { getShopAccess } from "@/lib/auth";
import { OwnerOnly } from "../owner-only";
import { LineChannelForm } from "./form";
import { canManageShop } from "@/lib/shop-access";

export default async function LineSettingsPage(props: PageProps<"/dashboard/[slug]/line">) {
  const { slug } = await props.params;
  const { shop, role, supabase } = await getShopAccess(slug);
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase.from("shops")
    .select("line_channel_id, line_notify_user_id, line_token_secret_id, line_channel_secret_secret_id")
    .eq("id", shop.id)
    .single<{ line_channel_id: string | null; line_notify_user_id: string | null; line_token_secret_id: string | null; line_channel_secret_secret_id: string | null }>();
  return <LineChannelForm slug={slug} channelId={data?.line_channel_id ?? null} notifyUserId={data?.line_notify_user_id ?? null} hasToken={Boolean(data?.line_token_secret_id)} hasChannelSecret={Boolean(data?.line_channel_secret_secret_id)} />;
}

export const instant = false;
