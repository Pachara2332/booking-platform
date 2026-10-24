import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { generatePassword } from "@/lib/password";
import { logAuthEvent } from "@/lib/auth-log";

export async function provisionAccount(email: string, actorId: string) {
  const admin = supabaseAdmin();
  const { data: existing, error } = await admin.rpc("find_user_id_by_email", { p_email: email });
  if (error) throw error;
  if (existing) return { userId: existing as string, password: null };
  const password = generatePassword();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error("create user failed");
  const userId = created.data.user.id;
  await admin.from("account_flags").upsert({ user_id: userId, must_change_password: true, created_by: actorId });
  await logAuthEvent("account_created", email, { userId });
  return { userId, password };
}

export async function resetAccountPassword(userId: string, email: string) {
  const admin = supabaseAdmin();
  const password = generatePassword();
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) throw error;
  await admin.from("account_flags").upsert({ user_id: userId, must_change_password: true, updated_at: new Date().toISOString() });
  await logAuthEvent("password_reset", email, { userId });
  return password;
}

export async function canManage(actorId: string, shopId: string, targetId: string) {
  const { data } = await supabaseAdmin().rpc("can_manage_account", { p_actor: actorId, p_shop: shopId, p_target: targetId });
  return data === true;
}
