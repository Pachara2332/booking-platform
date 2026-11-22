import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { redirectMovedShop } from "@/lib/shop-redirect";
import { resolveShopAccessRole, type ShopAccessRole, type ShopMemberRole } from "@/lib/shop-access";

export type Role = ShopMemberRole;
export type ShopType = "salon" | "barber" | "clinic" | "food" | "event";
export type Shop = {
  id: string;
  slug: string;
  type: ShopType;
  name: string;
  address: string | null;
  phone: string | null;
  logo_path: string | null;
  banner_path: string | null;
  timezone: string;
  promptpay_id: string | null;
  payment_qr_path: string | null;
  cancel_before_hours: number;
  hold_minutes: number;
  slot_step_min: number;
  booking_lead_min: number;
  booking_days_ahead: number;
  max_active_per_customer: number;
  deposits_enabled: boolean;
  liff_id: string | null;
  liff_channel_id: string | null;
};

export async function requireUser(options: { allowPendingPassword?: boolean } = {}) {
  await connection();
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (!options.allowPendingPassword) {
    const { data: flag } = await supabase.from("account_flags").select("must_change_password").eq("user_id", user.id).maybeSingle<{ must_change_password: boolean }>();
    if (flag?.must_change_password) redirect("/account/password");
  }
  return { supabase, user };
}

export async function requireAdmin() {
  const ctx = await requireUser();
  const { data } = await ctx.supabase.rpc("is_platform_admin");
  if (data !== true) notFound();
  return ctx;
}

export const getShopAccess = cache(async (slug: string) => {
  const ctx = await requireUser();
  const { data: shop } = await ctx.supabase
    .from("shops")
    .select("id, slug, type, name, address, phone, logo_path, banner_path, timezone, promptpay_id, payment_qr_path, cancel_before_hours, hold_minutes, slot_step_min, booking_lead_min, booking_days_ahead, max_active_per_customer, deposits_enabled, liff_id, liff_channel_id")
    .eq("slug", slug)
    .maybeSingle<Shop>();
  if (!shop) {
    await redirectMovedShop(slug, "dashboard");
    notFound();
  }
  const [{ data: member }, { data: isAdmin }] = await Promise.all([
    ctx.supabase.from("shop_members").select("role").eq("shop_id", shop.id).eq("user_id", ctx.user.id).maybeSingle<{ role: Role }>(),
    ctx.supabase.rpc("is_platform_admin"),
  ]);
  const role: ShopAccessRole | null = resolveShopAccessRole(member?.role ?? null, isAdmin === true);
  if (!role) notFound();
  return { ...ctx, shop, role, isPlatformAdmin: isAdmin === true };
});
