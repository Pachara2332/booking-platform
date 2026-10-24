"use server";

import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { fieldErrors, loginSchema } from "@/lib/validation";
import { emailHash, logAuthEvent } from "@/lib/auth-log";
import { allow } from "@/lib/rate-limit";
import type { ActionState } from "@/lib/action";

function safeNext(value: FormDataEntryValue | null) {
  const v = typeof value === "string" ? value : "";
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/dashboard";
}

export async function signIn(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { email, password } = parsed.data;
  if (!(await allow("login-ip")) || !(await allow("login-verify", emailHash(email)))) {
    await logAuthEvent("login_blocked", email);
    return { message: "ลองเข้าระบบหลายครั้งเกินไป กรุณารอ 15 นาที" };
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    await logAuthEvent("login_failed", email, { error });
    return { message: "อีเมลหรือรหัสผ่านไม่ถูกต้อง" };
  }
  await logAuthEvent("login_success", email, { userId: data.user.id });
  const { data: flag } = await supabase.from("account_flags").select("must_change_password").eq("user_id", data.user.id).maybeSingle<{ must_change_password: boolean }>();
  redirect(flag?.must_change_password ? "/account/password" : safeNext(formData.get("next")));
}

export async function signOut() {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  await supabase.auth.signOut();
  if (user?.email) await logAuthEvent("logout", user.email, { userId: user.id });
  redirect("/login");
}
