"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { dbErrorMessage } from "@/lib/action";
import { allow, RATE_LIMITED } from "@/lib/rate-limit";

const bodySchema = z.string().trim().min(1).max(2000);

export async function sendSupportMessage(slug: string, body: string): Promise<{ ok: boolean; message?: string }> {
  const { supabase, shop, role } = await getShopAccess(slug);
  const text = bodySchema.safeParse(body);
  if (role !== "owner") return { ok: false, message: "เฉพาะเจ้าของร้าน" };
  if (!text.success) return { ok: false, message: "พิมพ์ข้อความ 1–2,000 ตัวอักษร" };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED };
  const { error } = await supabase.from("support_messages").insert({ shop_id: shop.id, from_admin: false, body: text.data });
  if (error) return { ok: false, message: dbErrorMessage(error) };
  revalidatePath(`/dashboard/${slug}/support`);
  revalidatePath("/admin/support");
  return { ok: true };
}
