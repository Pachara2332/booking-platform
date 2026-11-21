"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { dbErrorMessage } from "@/lib/action";

const bodySchema = z.string().trim().min(1).max(2000);

export async function sendAdminSupportMessage(shopId: string, body: string): Promise<{ ok: boolean; message?: string }> {
  const { supabase } = await requireAdmin();
  const text = bodySchema.safeParse(body);
  if (!z.string().uuid().safeParse(shopId).success || !text.success) return { ok: false, message: "พิมพ์ข้อความ 1–2,000 ตัวอักษร" };
  const { error } = await supabase.from("support_messages").insert({ shop_id: shopId, from_admin: true, body: text.data });
  if (error) return { ok: false, message: dbErrorMessage(error) };
  revalidatePath("/admin/support");
  revalidatePath(`/admin/support/${shopId}`);
  return { ok: true };
}
