"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { supabaseServer } from "@/lib/supabase/server";
import { REMEMBER_COOKIE } from "@/lib/supabase/cookies";
import { fieldErrors, loginSchema } from "@/lib/validation";
import { emailHash, logAuthEvent } from "@/lib/auth-log";
import { allow } from "@/lib/rate-limit";
import type { ActionState } from "@/lib/action";

export async function signIn(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { email, password } = parsed.data;
  if (!(await allow("login-ip")) || !(await allow("login-verify", emailHash(email)))) {
    await logAuthEvent("login_blocked", email);
    return { message: "ลองเข้าระบบหลายครั้งเกินไป กรุณารอ 15 นาที" };
  }
  const remember = formData.get("remember") === "on";
  const supabase = await supabaseServer(remember);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    await logAuthEvent("login_failed", email, { error });
    return { message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" };
  }
  await logAuthEvent("login_success", email, { userId: data.user.id });
  const store = await cookies();
  if (remember) store.delete(REMEMBER_COOKIE);
  else store.set(REMEMBER_COOKIE, "0", { httpOnly: false, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 400 * 24 * 60 * 60 });
  const { data: flag } = await supabase.from("account_flags").select("must_change_password").eq("user_id", data.user.id).maybeSingle<{ must_change_password: boolean }>();
  redirect(flag?.must_change_password ? "/account/password" : safeNext(formData.get("next")));
}

export async function signOut() {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  await supabase.auth.signOut();
  (await cookies()).delete(REMEMBER_COOKIE);
  if (user?.email) await logAuthEvent("logout", user.email, { userId: user.id });
  redirect("/login");
}
