import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { hashed, ipHash } from "@/lib/rate-limit";
import { maskEmail } from "@/lib/mask";

export type AuthEvent =
  | "login_success"
  | "login_failed"
  | "login_blocked"
  | "logout"
  | "account_created"
  | "password_changed"
  | "password_reset"
  | "member_added"
  | "member_removed";

export function emailHash(email: string) {
  return hashed(`email:${email.trim().toLowerCase()}`);
}

export async function logAuthEvent(
  event: AuthEvent,
  email: string,
  extra: { userId?: string | null; error?: { code?: string; message?: string; status?: number } | null } = {},
) {
  const { error } = await supabaseAdmin()
    .from("auth_events")
    .insert({
      event,
      email_hash: emailHash(email),
      email_masked: maskEmail(email),
      user_id: extra.userId ?? null,
      ip_hash: await ipHash(),
      error_code: extra.error ? String(extra.error.code ?? extra.error.status ?? "unknown") : null,
      error_message: extra.error?.message?.slice(0, 300) ?? null,
    });
  if (error) console.error("auth log failed", error.message);
}
