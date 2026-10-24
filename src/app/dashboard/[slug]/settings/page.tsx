import { getShopAccess } from "@/lib/auth";
import { ShopInfoForm } from "../forms";
import { OwnerOnly } from "../owner-only";

export default async function SettingsPage(props: PageProps<"/dashboard/[slug]/settings">) {
  const { slug } = await props.params;
  const { shop, role } = await getShopAccess(slug);
  if (role !== "owner") return <OwnerOnly />;
  return <ShopInfoForm slug={slug} shop={shop} />;
}

export const instant = false;
