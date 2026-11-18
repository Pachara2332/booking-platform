import { notFound } from "next/navigation";
import { verifiedLineUserId } from "@/lib/customer";
import { getPublicShop } from "@/lib/shop-public";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { shopBrandMetadata } from "@/lib/branding";
import { redirectMovedShop } from "@/lib/shop-redirect";
import { LiffGate } from "./liff-gate";

export async function generateMetadata({ params }: LayoutProps<"/s/[slug]">) {
  const { slug } = await params;
  const shop = await getPublicShop(slug);
  if (!shop) return {};
  const logoUrl = shop.logo_path ? supabaseAdmin().storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  return shopBrandMetadata(shop.name, logoUrl);
}

export default async function ShopLayout({ children, params }: LayoutProps<"/s/[slug]">) {
  const { slug } = await params;
  const shop = await getPublicShop(slug);
  if (!shop) {
    await redirectMovedShop(slug, "s");
    notFound();
  }
  if (shop.liff_id && shop.liff_channel_id) {
    const authenticated = Boolean(await verifiedLineUserId(shop.id, shop.liff_channel_id));
    return <LiffGate slug={slug} liffId={shop.liff_id} shopName={shop.name} authenticated={authenticated}>{authenticated ? children : null}</LiffGate>;
  }
  return children;
}

export const instant = false;
