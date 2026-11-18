"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage } from "@/lib/action";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { parseBahtToSatang } from "@/lib/money";

const uuid = z.string().uuid();

export async function slipUrl(slug: string, paymentId: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen" || !uuid.safeParse(paymentId).success) return { ok: false, message: "ไม่มีสิทธิ์" };
  const { data: p } = await supabase.from("payments").select("slip_path").eq("id", paymentId).eq("shop_id", shop.id).maybeSingle<{ slip_path: string | null }>();
  if (!p?.slip_path) return { ok: false, message: "ไม่มีรูปสลิป" };
  const storage = role === "platform_admin" ? supabaseAdmin() : supabase;
  const { data, error } = await storage.storage.from("slips").createSignedUrl(p.slip_path, 300);
  if (error || !data?.signedUrl) return { ok: false, message: "เปิดรูปสลิปไม่ได้" };
  return { ok: true, url: data.signedUrl };
}

export async function markRefunded(slug: string, paymentId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (!canManageShop(role) || !uuid.safeParse(paymentId).success) return { ok: false, message: "ไม่มีสิทธิ์จัดการรายการนี้" };
  const { error, count } = await supabase
    .from("payments")
    .update({ status: "refunded" }, { count: "exact" })
    .eq("id", paymentId)
    .eq("shop_id", shop.id)
    .eq("status", "refund_pending");
  if (error) return { ok: false, message: dbErrorMessage(error) };
  if (!count) return { ok: false, message: "รายการนี้ไม่ได้อยู่ในสถานะรอคืนเงิน" };
  revalidatePath(`/dashboard/${slug}/payments`);
  return { ok: true };
}

export async function confirmSlipReview(slug: string, paymentId: string, amount: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { shop, role, user } = await getShopAccess(slug);
  if (!canManageShop(role) || !uuid.safeParse(paymentId).success) return { ok: false, message: "ไม่มีสิทธิ์จัดการรายการนี้" };
  const paidSatang = parseBahtToSatang(amount) ?? 0;
  if (!paidSatang) return { ok: false, message: "กรอกยอดเงินที่ตรวจจากบัญชีแล้ว" };
  const { error } = await supabaseAdmin().rpc("confirm_slip_review", {
    p_shop: shop.id,
    p_payment: paymentId,
    p_actor: user.id,
    p_paid_satang: paidSatang,
  });
  if (error) return { ok: false, message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/${slug}/payments`);
  revalidatePath(`/dashboard/${slug}`);
  revalidatePath(`/dashboard/${slug}/events`);
  return { ok: true };
}

export async function rejectSlipReview(slug: string, paymentId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { shop, role, user } = await getShopAccess(slug);
  if (!canManageShop(role) || !uuid.safeParse(paymentId).success) return { ok: false, message: "ไม่มีสิทธิ์จัดการรายการนี้" };
  const { error } = await supabaseAdmin().rpc("reject_slip_review", {
    p_shop: shop.id,
    p_payment: paymentId,
    p_actor: user.id,
  });
  if (error) return { ok: false, message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/${slug}/payments`);
  return { ok: true };
}
