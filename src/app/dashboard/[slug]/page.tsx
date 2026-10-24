import { getShopAccess } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function ShopHome(props: PageProps<"/dashboard/[slug]">) {
  const { slug } = await props.params;
  const { shop, role } = await getShopAccess(slug);
  if (shop.type === "food") redirect(`/dashboard/${slug}/kitchen`);
  redirect(`/dashboard/${slug}/${role === "kitchen" ? "settings" : "bookings"}`);
}

export const instant = false;
