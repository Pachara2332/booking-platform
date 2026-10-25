"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage } from "@/lib/action";

const uuid = z.string().uuid();

export async function slipUrl(slug: string, paymentId: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen" || !uuid.safeParse(paymentId).success) return { ok: false, message: "ไม่มีสิทธิ์" };
  const { data: p } = await supabase.from("payments").select("slip_path").eq("id", paymentId).eq("shop_id", shop.id).maybeSingle<{ slip_path: string | null }>();
  if (!p?.slip_path) return { ok: false, message: "ไม่มีรูปสลิป" };
  const { data, error } = await supabase.storage.from("slips").createSignedUrl(p.slip_path, 300);
  if (error || !data) return { ok: false, message: "เปิดรูปสลิปไม่ได้" };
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
