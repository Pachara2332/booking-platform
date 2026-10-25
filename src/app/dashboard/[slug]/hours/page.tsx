import { getShopAccess } from "@/lib/auth";
import { HoursForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { canManageShop } from "@/lib/shop-access";

export default async function HoursPage(props: PageProps<"/dashboard/[slug]/hours">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase.from("opening_hours").select("weekday, opens, closes, is_24_hours").eq("shop_id", shop.id);
  return <HoursForm slug={slug} shopType={shop.type} hours={data ?? []} />;
}

export const instant = false;
