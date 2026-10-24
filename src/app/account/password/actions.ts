"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { newPasswordSchema } from "@/lib/password";
import { fieldErrors } from "@/lib/validation";
import { logAuthEvent } from "@/lib/auth-log";
import type { ActionState } from "@/lib/action";

export async function changePassword(_: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser({ allowPendingPassword: true });
  const parsed = newPasswordSchema.safeParse({ password: formData.get("password"), confirm: formData.get("confirm") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    return { message: error.code === "same_password" ? "ต้องไม่ซ้ำกับรหัสผ่านเดิม" : "เปลี่ยนรหัสผ่านไม่สำเร็จ ลองใหม่อีกครั้ง" };
  }
  await supabaseAdmin().from("account_flags").upsert({ user_id: user.id, must_change_password: false, updated_at: new Date().toISOString() });
  if (user.email) await logAuthEvent("password_changed", user.email, { userId: user.id });
  redirect("/dashboard");
}
