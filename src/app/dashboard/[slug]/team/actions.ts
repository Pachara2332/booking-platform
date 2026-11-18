"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { loginId } from "@/lib/login-id";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { canManage, provisionAccount, resetAccountPassword } from "@/lib/accounts";
import { logAuthEvent } from "@/lib/auth-log";
import { fieldErrors } from "@/lib/validation";
import type { ActionState } from "@/lib/action";

const addSchema = z.object({
  email: loginId("ชื่อผู้ใช้ a-z 0-9 . _ - ยาว 3–32 ตัว หรือใส่อีเมล"),
  role: z.enum(["owner", "staff", "kitchen"], { message: "เลือกหน้าที่" }),
});

async function ownerAccess(slug: string) {
  const access = await getShopAccess(slug);
  if (!canManageShop(access.role)) return null;
  return { ...access, isAdmin: access.isPlatformAdmin };
}

export async function addMember(_: ActionState, formData: FormData): Promise<ActionState> {
  const access = await ownerAccess(String(formData.get("slug") ?? ""));
  if (!access) return { message: "เฉพาะเจ้าของร้านเท่านั้น" };
  const parsed = addSchema.safeParse({ email: formData.get("email"), role: formData.get("role") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (parsed.data.role === "owner" && !access.isAdmin) return { errors: { role: "เพิ่มเจ้าของร้านได้เฉพาะผู้ดูแลระบบ" } };
  if (access.shop.type === "food" && parsed.data.role === "staff") return { errors: { role: "ร้านอาหารใช้หน้าที่ครัว" } };
  if (access.shop.type === "event" && parsed.data.role === "kitchen") return { errors: { role: "ร้านจองโต๊ะไม่มีหน้าที่ครัว" } };

  let account;
  try {
    account = await provisionAccount(parsed.data.email, access.user.id);
  } catch {
    return { message: "สร้างบัญชีไม่สำเร็จ" };
  }
  const { error } = await supabaseAdmin().from("shop_members").insert({ shop_id: access.shop.id, user_id: account.userId, role: parsed.data.role });
  if (error) return { message: error.code === "23505" ? "คนนี้อยู่ในทีมร้านนี้แล้ว" : "เพิ่มเข้าทีมไม่สำเร็จ" };
  await logAuthEvent("member_added", parsed.data.email, { userId: account.userId });
  revalidatePath(`/dashboard/${access.shop.slug}/team`);
  return account.password
    ? { ok: true, message: "เพิ่มเข้าทีมแล้ว", secret: { email: parsed.data.email, password: account.password } }
    : { ok: true, message: "เพิ่มเข้าทีมแล้ว · บัญชีนี้มีอยู่แล้ว ใช้รหัสผ่านเดิมเข้าระบบได้เลย" };
}

export async function resetMemberPassword(slug: string, userId: string): Promise<ActionState> {
  const access = await ownerAccess(slug);
  if (!access || !z.string().uuid().safeParse(userId).success) return { message: "ไม่มีสิทธิ์" };
  if (!(await canManage(access.user.id, access.shop.id, userId))) return { message: "รีเซ็ตบัญชีนี้ไม่ได้ (เป็นเจ้าของร้าน หรือทำงานกับร้านอื่นด้วย ติดต่อผู้ดูแลระบบ)" };
  const { data: target } = await supabaseAdmin().auth.admin.getUserById(userId);
  const email = target.user?.email;
  if (!email) return { message: "ไม่พบบัญชี" };
  try {
    const password = await resetAccountPassword(userId, email);
    return { ok: true, message: "รีเซ็ตรหัสผ่านแล้ว", secret: { email, password } };
  } catch {
    return { message: "รีเซ็ตรหัสผ่านไม่สำเร็จ" };
  }
}

export async function removeMember(slug: string, userId: string): Promise<ActionState> {
  const access = await ownerAccess(slug);
  if (!access || !z.string().uuid().safeParse(userId).success) return { message: "ไม่มีสิทธิ์" };
  const admin = supabaseAdmin();
  const { data: row } = await admin.from("shop_members").select("role").eq("shop_id", access.shop.id).eq("user_id", userId).maybeSingle<{ role: string }>();
  if (!row) return { message: "ไม่พบสมาชิก" };
  if (userId === access.user.id) return { message: "ลบตัวเองออกจากร้านไม่ได้" };
  if (row.role === "owner") {
    if (!access.isAdmin) return { message: "ลบเจ้าของร้านได้เฉพาะผู้ดูแลระบบ" };
    const { count } = await admin.from("shop_members").select("user_id", { count: "exact", head: true }).eq("shop_id", access.shop.id).eq("role", "owner");
    if ((count ?? 0) <= 1) return { message: "ร้านต้องมีเจ้าของอย่างน้อย 1 คน" };
  }
  const { error } = await admin.from("shop_members").delete().eq("shop_id", access.shop.id).eq("user_id", userId);
  if (error) return { message: "ลบไม่สำเร็จ" };
  const { data: target } = await admin.auth.admin.getUserById(userId);
  if (target.user?.email) await logAuthEvent("member_removed", target.user.email, { userId });
  revalidatePath(`/dashboard/${access.shop.slug}/team`);
  return { ok: true, message: "นำออกจากทีมแล้ว" };
}
