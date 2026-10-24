import { notFound } from "next/navigation";
import { verifiedLineUserId } from "@/lib/customer";
import { getPublicShop } from "@/lib/shop-public";
import { LiffGate } from "./liff-gate";

export default async function ShopLayout({ children, params }: LayoutProps<"/s/[slug]">) {
  const { slug } = await params;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();
  if (shop.liff_id && shop.liff_channel_id) {
    const authenticated = Boolean(await verifiedLineUserId(shop.id, shop.liff_channel_id));
    return <LiffGate slug={slug} liffId={shop.liff_id} shopName={shop.name} authenticated={authenticated}>{authenticated ? children : null}</LiffGate>;
  }
  return children;
}

export const instant = false;
