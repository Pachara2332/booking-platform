"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { provisionAccount } from "@/lib/accounts";
import { createShopSchema, fieldErrors } from "@/lib/validation";
import { dbErrorMessage, type ActionState } from "@/lib/action";

export async function createShop(_: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = createShopSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { slug, type, name, ownerEmail } = parsed.data;

  const { count } = await supabaseAdmin().from("shops").select("id", { count: "exact", head: true }).eq("slug", slug);
  if (count) return { errors: { slug: "slug นี้ถูกใช้แล้ว" } };

  let account;
  try {
    account = await provisionAccount(ownerEmail, user.id);
  } catch {
    return { message: "สร้างบัญชีเจ้าของร้านไม่สำเร็จ" };
  }

  const { error } = await supabaseAdmin().rpc("admin_create_shop", {
    p_slug: slug,
    p_type: type,
    p_name: name,
    p_owner: account.userId,
    p_actor: user.id,
  });
  if (error) {
    if (account.password) await supabaseAdmin().auth.admin.deleteUser(account.userId);
    return error.code === "23505" ? { errors: { slug: "slug นี้ถูกใช้แล้ว" } } : { message: dbErrorMessage(error) };
  }
  revalidatePath("/admin");
  return account.password
    ? { ok: true, message: `สร้างร้าน ${name} แล้ว`, secret: { email: ownerEmail, password: account.password } }
    : { ok: true, message: `สร้างร้าน ${name} แล้ว · ${ownerEmail} มีบัญชีอยู่แล้ว ใช้รหัสผ่านเดิมเข้าระบบได้เลย` };
}
