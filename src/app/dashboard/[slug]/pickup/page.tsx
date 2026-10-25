import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { PickupForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { canManageShop } from "@/lib/shop-access";

export default async function PickupPage(props: PageProps<"/dashboard/[slug]/pickup">) {
  const { slug } = await props.params;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "food") notFound();
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data } = await supabase.from("pickup_settings").select("interval_min, capacity, lead_min").eq("shop_id", shop.id).maybeSingle();
  return <PickupForm slug={slug} settings={data ?? { interval_min: 15, capacity: 3, lead_min: 20 }} />;
}

export const instant = false;
