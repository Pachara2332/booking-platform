import "server-only";
import type { User } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { loginName } from "@/lib/login-id";

export type Profile = { name: string; login: string; avatarUrl: string | null };

export function profileOf(user: User): Profile {
  const meta = (user.user_metadata ?? {}) as { display_name?: unknown; avatar_path?: unknown };
  const login = user.email ? loginName(user.email) : "";
  const name = typeof meta.display_name === "string" && meta.display_name.trim() ? meta.display_name.trim() : login;
  const path = typeof meta.avatar_path === "string" && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(meta.avatar_path) && meta.avatar_path.startsWith(user.id) ? meta.avatar_path : null;
  return { name, login, avatarUrl: path ? supabaseAdmin().storage.from("account-avatars").getPublicUrl(path).data.publicUrl : null };
}
