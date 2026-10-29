import { getShopAccess } from "@/lib/auth";
import { OwnerOnly } from "../owner-only";
import { LineChannelForm } from "./form";
import { canManageShop } from "@/lib/shop-access";
import { BRAND } from "@/lib/format";
import type { RichMenuConfig } from "@/lib/line/rich-menu";
import { RichMenuForm } from "./rich-menu-form";

export default async function LineSettingsPage(props: PageProps<"/dashboard/[slug]/line">) {
  const { slug } = await props.params;
  const { shop, role, supabase } = await getShopAccess(slug);
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase.from("shops")
    .select("line_channel_id, line_notify_user_id, line_token_secret_id, line_channel_secret_secret_id")
    .eq("id", shop.id)
    .single<{ line_channel_id: string | null; line_notify_user_id: string | null; line_token_secret_id: string | null; line_channel_secret_secret_id: string | null }>();
  const { data: richMenu } = canManageShop(role) && data?.line_channel_id
    ? await supabase.from("line_rich_menu_configs").select("draft_config, active_menu_id, previous_menu_id").eq("shop_id", shop.id).maybeSingle<{ draft_config: RichMenuConfig; active_menu_id: string | null; previous_menu_id: string | null }>()
    : { data: null };
  return <div className="grid gap-5"><LineChannelForm slug={slug} channelId={data?.line_channel_id ?? null} notifyUserId={data?.line_notify_user_id ?? null} hasToken={Boolean(data?.line_token_secret_id)} hasChannelSecret={Boolean(data?.line_channel_secret_secret_id)} />{canManageShop(role) && data?.line_channel_id && <RichMenuForm slug={slug} shopName={shop.name} accent={BRAND[shop.type]} draft={richMenu?.draft_config ?? null} activeMenuId={richMenu?.active_menu_id ?? null} previousMenuId={richMenu?.previous_menu_id ?? null} />}</div>;
}

export const instant = false;
