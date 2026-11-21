import { getShopAccess } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { LiffSettingsForm, ShopBrandForm, ShopInfoForm, ShopPaymentQrForm } from "../forms";
import { OwnerOnly } from "../owner-only";
import { canManageShop } from "@/lib/shop-access";
import { ShopLocationForm } from "./shop-location-form";
import { CancelPolicyForm } from "./cancel-policy-form";
import { cancelRule } from "@/app/s/[slug]/cancel-policy";

export default async function SettingsPage(props: PageProps<"/dashboard/[slug]/settings">) {
  const { slug } = await props.params;
  const { shop, role, supabase } = await getShopAccess(slug);
  if (!canManageShop(role)) return <OwnerOnly />;
  const { data: location, error: locationError } = await supabase.from("shops").select("contact_name, latitude, longitude, cancel_policy").eq("id", shop.id).maybeSingle<{ contact_name: string | null; latitude: number | null; longitude: number | null; cancel_policy: string | null }>();
  const logoUrl = shop.logo_path ? supabaseAdmin().storage.from("shop-logos").getPublicUrl(shop.logo_path).data.publicUrl : null;
  const bannerUrl = shop.banner_path ? supabaseAdmin().storage.from("shop-banners").getPublicUrl(shop.banner_path).data.publicUrl : null;
  const paymentQrUrl = shop.payment_qr_path ? supabaseAdmin().storage.from("shop-payment-qrs").getPublicUrl(shop.payment_qr_path).data.publicUrl : null;
  return <div className="grid gap-5"><ShopBrandForm slug={slug} logoUrl={logoUrl} bannerUrl={bannerUrl} /><ShopPaymentQrForm slug={slug} qrUrl={paymentQrUrl} /><ShopInfoForm slug={slug} shop={shop} />{location && <CancelPolicyForm slug={slug} rule={cancelRule(shop.type, shop.cancel_before_hours, shop.deposits_enabled)} policy={location.cancel_policy} />}{locationError || !location ? <p>โหลดตำแหน่งร้านไม่สำเร็จ กรุณาลองใหม่อีกครั้ง</p> : <ShopLocationForm slug={slug} location={location} />}<LiffSettingsForm slug={slug} shop={shop} /></div>;
}

export const instant = false;
