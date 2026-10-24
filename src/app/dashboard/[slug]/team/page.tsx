import { getShopAccess } from "@/lib/auth";
import { OwnerOnly } from "../owner-only";
import { Team } from "./team";

export default async function TeamPage(props: PageProps<"/dashboard/[slug]/team">) {
  const { slug } = await props.params;
  const { supabase, shop, role, user } = await getShopAccess(slug);
  if (role !== "owner") return <OwnerOnly />;
  const [{ data: members }, { data: isAdmin }] = await Promise.all([
    supabase.rpc("shop_member_list", { p_shop: shop.id }),
    supabase.rpc("is_platform_admin"),
  ]);
  return <Team slug={slug} shopType={shop.type} me={user.id} isAdmin={isAdmin === true} members={(members ?? []) as never} />;
}

export const instant = false;
