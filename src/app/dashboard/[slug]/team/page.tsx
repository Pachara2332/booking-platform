import { getShopAccess } from "@/lib/auth";
import { OwnerOnly } from "../owner-only";
import { Team } from "./team";
import { canManageShop } from "@/lib/shop-access";

export default async function TeamPage(props: PageProps<"/dashboard/[slug]/team">) {
  const { slug } = await props.params;
  const { supabase, shop, role, user, isPlatformAdmin } = await getShopAccess(slug);
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data: members } = await supabase.rpc("shop_member_list", { p_shop: shop.id });
  return <Team slug={slug} shopType={shop.type} me={user.id} isAdmin={isPlatformAdmin} members={(members ?? []) as never} />;
}

export const instant = false;
