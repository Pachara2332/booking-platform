import { getShopAccess } from "@/lib/auth";
import { LiffSettingsForm, ShopInfoForm } from "../forms";
import { OwnerOnly } from "../owner-only";

export default async function SettingsPage(props: PageProps<"/dashboard/[slug]/settings">) {
  const { slug } = await props.params;
  const { shop, role } = await getShopAccess(slug);
  if (role !== "owner") return <OwnerOnly />;
  return <div className="grid gap-5"><ShopInfoForm slug={slug} shop={shop} /><LiffSettingsForm slug={slug} shop={shop} /></div>;
}

export const instant = false;
