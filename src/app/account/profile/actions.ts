"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validateShopImage } from "@/lib/shop-image";
import { fieldErrors } from "@/lib/validation";
import type { ActionState } from "@/lib/action";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const nameSchema = z.object({ displayName: z.string().trim().max(60, "ยาวไม่เกิน 60 ตัวอักษร") });

export async function updateProfile(_: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  const parsed = nameSchema.safeParse({ displayName: formData.get("displayName") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const avatar = await validateShopImage(formData.get("avatar"), "avatar");
  if (avatar.error) return { errors: { avatar: avatar.error } };
  const before = typeof user.user_metadata?.avatar_path === "string" ? (user.user_metadata.avatar_path as string) : null;
  const remove = formData.get("removeAvatar") === "on";
  const storage = supabaseAdmin().storage.from("account-avatars");
  let avatarPath = remove ? null : before;
  if (avatar.file) {
    avatarPath = `${user.id}/${randomUUID()}.${EXT[avatar.file.type]}`;
    const { error } = await storage.upload(avatarPath, avatar.file, { contentType: avatar.file.type, cacheControl: "31536000", upsert: false });
    if (error) return { message: "อัปโหลดรูปไม่สำเร็จ" };
  }
  const { error } = await supabase.auth.updateUser({ data: { display_name: parsed.data.displayName || null, avatar_path: avatarPath } });
  if (error) {
    if (avatar.file && avatarPath) await storage.remove([avatarPath]);
    return { message: "บันทึกโปรไฟล์ไม่สำเร็จ" };
  }
  if (before && before !== avatarPath && before.startsWith(`${user.id}/`)) await storage.remove([before]);
  revalidatePath("/", "layout");
  return { ok: true, message: "บันทึกโปรไฟล์แล้ว" };
}
