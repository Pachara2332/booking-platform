"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { fieldErrors, menuOptionChoiceSchema, menuOptionGroupSchema } from "@/lib/validation";

const uuid = z.string().uuid();
const optionalId = uuid.optional().or(z.literal("").transform(() => undefined));

async function owner(formData: FormData) {
  const access = await getShopAccess(String(formData.get("slug") ?? ""));
  if (!canManageShop(access.role) || access.shop.type !== "food") return { denied: { message: "ไม่มีสิทธิ์จัดการร้านนี้" } as ActionState, access };
  return { denied: null, access };
}

function done(slug: string, message: string): ActionState {
  revalidatePath(`/dashboard/${slug}/menu`);
  revalidatePath(`/s/${slug}`);
  return { ok: true, message };
}

export async function saveOptionGroup(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = optionalId.safeParse(formData.get("id") ?? undefined);
  const menuItemId = uuid.safeParse(formData.get("menuItemId"));
  if (!id.success || !menuItemId.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  const parsed = menuOptionGroupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const row = { name: parsed.data.name, min_select: parsed.data.required ? 1 : 0, max_select: parsed.data.maxSelect };
  const { error } = id.data
    ? await access.supabase.from("menu_option_groups").update(row).eq("id", id.data).eq("shop_id", access.shop.id).eq("menu_item_id", menuItemId.data)
    : await access.supabase.from("menu_option_groups").insert({ ...row, shop_id: access.shop.id, menu_item_id: menuItemId.data });
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug, id.data ? "บันทึกแล้ว" : "เพิ่มกลุ่มตัวเลือกแล้ว");
}

export async function deleteOptionGroup(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await access.supabase.from("menu_option_groups").delete().eq("id", id.data).eq("shop_id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug, "ลบกลุ่มตัวเลือกแล้ว");
}

export async function saveOptionChoice(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = optionalId.safeParse(formData.get("id") ?? undefined);
  const groupId = uuid.safeParse(formData.get("groupId"));
  if (!id.success || !groupId.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  const parsed = menuOptionChoiceSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const row = { name: parsed.data.name, price_delta_satang: parsed.data.price, sold_out: parsed.data.soldOut };
  const { error } = id.data
    ? await access.supabase.from("menu_option_choices").update(row).eq("id", id.data).eq("shop_id", access.shop.id).eq("group_id", groupId.data)
    : await access.supabase.from("menu_option_choices").insert({ ...row, shop_id: access.shop.id, group_id: groupId.data });
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug, id.data ? "บันทึกแล้ว" : "เพิ่มตัวเลือกแล้ว");
}

export async function deleteOptionChoice(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = uuid.safeParse(formData.get("id"));
  if (!id.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await access.supabase.from("menu_option_choices").delete().eq("id", id.data).eq("shop_id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug, "ลบตัวเลือกแล้ว");
}
