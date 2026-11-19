"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { provisionAccount } from "@/lib/accounts";
import { createShopSchema, fieldErrors } from "@/lib/validation";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import { validateShopImage } from "@/lib/shop-image";
import { parseBahtToSatang } from "@/lib/money";
import { loginId } from "@/lib/login-id";

export async function createShop(_: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = createShopSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { slug, type, name, ownerEmail } = parsed.data;
  const logo = await validateShopImage(formData.get("logo"), "logo");
  const banner = await validateShopImage(formData.get("banner"), "banner");
  if (logo.error || banner.error) {
    return { errors: { ...(logo.error ? { logo: logo.error } : {}), ...(banner.error ? { banner: banner.error } : {}) } };
  }

  const db = supabaseAdmin();
  const { count } = await db.from("shops").select("id", { count: "exact", head: true }).eq("slug", slug);
  if (count) return { errors: { slug: "slug นี้ถูกใช้แล้ว" } };

  let account;
  try {
    account = await provisionAccount(ownerEmail, user.id);
  } catch {
    return { message: "สร้างบัญชีเจ้าของร้านไม่สำเร็จ" };
  }

  const { data: shop, error } = await db.rpc("admin_create_shop", {
    p_slug: slug,
    p_type: type,
    p_name: name,
    p_owner: account.userId,
    p_actor: user.id,
  });
  if (error) {
    if (account.password) await db.auth.admin.deleteUser(account.userId);
    return error.code === "23505" ? { errors: { slug: "slug นี้ถูกใช้แล้ว" } } : { message: dbErrorMessage(error) };
  }
  const assets = [
    ...(logo.file ? [{ kind: "logo", bucket: "shop-logos", file: logo.file }] : []),
    ...(banner.file ? [{ kind: "banner", bucket: "shop-banners", file: banner.file }] : []),
  ];
  const uploaded: { bucket: string; path: string }[] = [];
  const paths: { logo_path?: string; banner_path?: string } = {};
  let brandingSaved = true;
  const createdShop = Array.isArray(shop) ? shop[0] : shop;
  const shopId = (createdShop as { id?: string } | null)?.id;
  if (assets.length && !shopId) brandingSaved = false;
  if (shopId) {
    for (const asset of assets) {
      const extension = asset.file.type === "image/jpeg" ? "jpg" : asset.file.type === "image/png" ? "png" : "webp";
      const path = `${shopId}/${randomUUID()}.${extension}`;
      const { error: uploadError } = await db.storage.from(asset.bucket).upload(path, asset.file, {
        contentType: asset.file.type,
        cacheControl: "31536000",
        upsert: false,
      });
      if (uploadError) {
        brandingSaved = false;
        break;
      }
      uploaded.push({ bucket: asset.bucket, path });
      if (asset.kind === "logo") paths.logo_path = path;
      else paths.banner_path = path;
    }
    if (brandingSaved && uploaded.length) {
      const { error: updateError } = await db.from("shops").update(paths).eq("id", shopId);
      if (updateError) brandingSaved = false;
    }
  }
  if (!brandingSaved) {
    await Promise.all(uploaded.map(({ bucket, path }) => db.storage.from(bucket).remove([path])));
  }
  revalidatePath("/admin");
  const warning = assets.length && !brandingSaved ? " · ร้านสร้างแล้ว แต่บันทึกรูปไม่สำเร็จ เพิ่มภายหลังได้ที่ตั้งค่าร้าน" : "";
  return account.password
    ? { ok: true, message: `สร้างร้าน ${name} แล้ว${warning}`, secret: { email: ownerEmail, password: account.password } }
    : { ok: true, message: `สร้างร้าน ${name} แล้ว · ${ownerEmail} มีบัญชีอยู่แล้ว ใช้รหัสผ่านเดิมเข้าระบบได้เลย${warning}` };
}

const shopThemeSchema = z.object({
  shopId: z.string().uuid(),
  brand: z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, "ใส่สีเป็นรหัส hex 6 หลัก เช่น #db2777").optional(),
});

export async function setShopTheme(_: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const intent = formData.get("intent") === "reset" ? "reset" : "save";
  const parsed = shopThemeSchema.safeParse({ shopId: formData.get("shopId"), brand: intent === "save" ? formData.get("brand") ?? "" : undefined });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { shopId, brand } = parsed.data;
  const { error } = await supabaseAdmin().rpc("admin_set_shop_theme", { p_shop: shopId, p_actor: user.id, p_brand: brand ?? null });
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/admin/shops/${shopId}`);
  return { ok: true, message: brand ? `บันทึกสีแบรนด์ ${brand} แล้ว` : "กลับไปใช้สีเริ่มต้นตามประเภทร้านแล้ว" };
}

const shopIdentitySchema = z.object({
  shopId: z.string().uuid(),
  slug: createShopSchema.shape.slug,
  active: z.boolean(),
});

export async function updateShopIdentity(_: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = shopIdentitySchema.safeParse({ shopId: formData.get("shopId"), slug: formData.get("slug") ?? "", active: formData.get("active") === "on" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { shopId, slug, active } = parsed.data;
  const db = supabaseAdmin();
  const { data: before } = await db.from("shops").select("slug").eq("id", shopId).maybeSingle<{ slug: string }>();
  if (!before) return { message: "ไม่พบร้าน" };
  const { error } = await db.rpc("admin_update_shop", { p_shop: shopId, p_actor: user.id, p_slug: slug, p_active: active });
  if (error) return error.code === "23505" ? { errors: { slug: "slug นี้ถูกใช้แล้ว" } } : { message: dbErrorMessage(error) };
  revalidatePath("/admin");
  revalidatePath(`/admin/shops/${shopId}`);
  revalidatePath(`/s/${before.slug}`, "layout");
  revalidatePath(`/s/${slug}`, "layout");
  return { ok: true, message: before.slug === slug ? "บันทึกแล้ว" : `เปลี่ยนลิงก์ร้านเป็น /s/${slug} แล้ว` };
}

const shopBillingSchema = z.object({
  shopId: z.string().uuid(),
  plan: z.enum(["trial", "monthly", "per_booking", "monthly_plus_booking"]),
  monthly: z.string().trim().default("0"),
  booking: z.string().trim().default("0"),
});

export async function setShopBilling(_: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = shopBillingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const monthly = parseBahtToSatang(parsed.data.monthly || "0");
  const booking = parseBahtToSatang(parsed.data.booking || "0");
  if (monthly === null || monthly > 100_000_000) return { errors: { monthly: "กรอกจำนวนเงินไม่เกิน 2 ตำแหน่งทศนิยม" } };
  if (booking === null || booking > 10_000_000) return { errors: { booking: "กรอกจำนวนเงินไม่เกิน 2 ตำแหน่งทศนิยม" } };
  const { error } = await supabaseAdmin().rpc("admin_set_shop_billing", { p_shop: parsed.data.shopId, p_actor: user.id, p_plan: parsed.data.plan, p_monthly: monthly, p_booking: booking });
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath("/admin");
  revalidatePath(`/admin/shops/${parsed.data.shopId}`);
  return { ok: true, message: "บันทึกค่าบริการแล้ว" };
}

const adminLoginSchema = z.object({ login: loginId("ชื่อผู้ใช้ a-z 0-9 . _ - ยาว 3–32 ตัว หรือใส่อีเมล") });

export async function addPlatformAdmin(_: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireAdmin();
  const parsed = adminLoginSchema.safeParse({ login: formData.get("login") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  let account;
  try {
    account = await provisionAccount(parsed.data.login, user.id);
  } catch {
    return { message: "สร้างบัญชีไม่สำเร็จ" };
  }
  const { error } = await supabaseAdmin().rpc("admin_add_platform_admin", { p_actor: user.id, p_user: account.userId });
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath("/admin/admins");
  return account.password
    ? { ok: true, message: "เพิ่มผู้ดูแลระบบแล้ว", secret: { email: parsed.data.login, password: account.password } }
    : { ok: true, message: "เพิ่มสิทธิ์ผู้ดูแลระบบให้บัญชีเดิมแล้ว ใช้รหัสผ่านเดิมเข้าระบบได้" };
}

export async function removePlatformAdmin(userId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { user } = await requireAdmin();
  if (!z.string().uuid().safeParse(userId).success) return { ok: false, message: "ข้อมูลไม่ถูกต้อง" };
  const { error } = await supabaseAdmin().rpc("admin_remove_platform_admin", { p_actor: user.id, p_user: userId });
  if (error) return { ok: false, message: error.code === "P0025" ? "ลบตัวเองหรือผู้ดูแลคนสุดท้ายไม่ได้" : dbErrorMessage(error) };
  revalidatePath("/admin/admins");
  return { ok: true };
}
