"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { type ActionState, dbErrorMessage } from "@/lib/action";
import { canManageShop } from "@/lib/shop-access";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validateRichMenuConfig, validateRichMenuPng, type RichMenuConfig } from "@/lib/line/rich-menu";
import { createLineRichMenu, deleteLineRichMenu, findLineRichMenuByName, getDefaultLineRichMenuId, setDefaultLineRichMenu, uploadLineRichMenuImage } from "@/lib/line/rich-menu-api";

const configSchema = z.object({ buttons: z.array(z.object({ label: z.string(), action: z.discriminatedUnion("type", [
  z.object({ type: z.literal("booking") }),
  z.object({ type: z.literal("appointments") }),
  z.object({ type: z.literal("url"), url: z.string() }),
]) })).length(6) });

const fieldsSchema = z.object({ slug: z.string().min(1).max(80), config: z.string().max(20_000) });
const operationSchema = fieldsSchema.extend({ image: z.string().max(1_400_000).optional(), confirmReplace: z.string().optional() });
type RichMenuRow = {
  draft_config: RichMenuConfig;
  active_menu_id: string | null;
  previous_menu_id: string | null;
  pending_operation_id: string | null;
  pending_operation_kind: "publish" | "restore" | null;
  pending_menu_id: string | null;
};

function parseConfig(value: string) {
  let input: unknown;
  try {
    input = JSON.parse(value);
  } catch {
    throw new Error("ตั้งค่าปุ่มไม่ถูกต้อง");
  }
  const parsed = configSchema.safeParse(input);
  if (!parsed.success) throw new Error("กรุณาตั้งค่าปุ่มให้ครบ 6 ปุ่ม");
  return parsed.data;
}

function parsePng(value: string | undefined) {
  if (!value || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error("กรุณารอภาพตัวอย่างโหลดให้เสร็จก่อนเผยแพร่");
  const image = Buffer.from(value.slice("data:image/png;base64,".length), "base64");
  validateRichMenuPng(image);
  return image;
}

async function getOwner(slug: string) {
  const access = await getShopAccess(slug);
  if (access.shop.slug !== slug) throw new Error("ไม่พบร้านนี้");
  if (!canManageShop(access.role) || access.role !== "owner") throw new Error("เฉพาะเจ้าของร้านเท่านั้นที่จัดการ Rich Menu ได้");
  return access;
}

async function getRow(access: Awaited<ReturnType<typeof getShopAccess>>) {
  const { data, error } = await access.supabase.from("line_rich_menu_configs")
    .select("draft_config, active_menu_id, previous_menu_id, pending_operation_id, pending_operation_kind, pending_menu_id")
    .eq("shop_id", access.shop.id).maybeSingle<RichMenuRow>();
  if (error) throw new Error(dbErrorMessage(error));
  return data;
}

async function getToken(shopId: string) {
  const { data, error } = await supabaseAdmin().rpc("line_delivery_token", { p_shop: shopId });
  if (error || typeof data !== "string" || !data) throw new Error("ยังไม่ได้เชื่อม Channel access token ของ LINE OA ร้านนี้");
  return data;
}

async function claimOperation(access: Awaited<ReturnType<typeof getShopAccess>>, operationId: string) {
  const { data, error } = await access.supabase.rpc("claim_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
  if (error) throw new Error(dbErrorMessage(error));
  return typeof data === "string" ? data : null;
}

async function releaseOperation(access: Awaited<ReturnType<typeof getShopAccess>>, operationId: string, claimId: string) {
  await access.supabase.rpc("release_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId, p_claim: claimId });
}

function confirmExternal(currentId: string | null, activeId: string | null, confirmed: boolean) {
  return (activeId === null || currentId !== activeId) && !confirmed;
}

function operationError(error: unknown) {
  return error instanceof Error ? error.message : "เกิดข้อผิดพลาดกับการเชื่อมต่อ LINE";
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, nested]) => `${JSON.stringify(key)}:${canonicalJson(nested)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export async function saveRichMenuDraft(formData: FormData): Promise<ActionState> {
  const parsed = fieldsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { message: "ข้อมูล Rich Menu ไม่ถูกต้อง" };
  try {
    const access = await getOwner(parsed.data.slug);
    const config = parseConfig(parsed.data.config);
    validateRichMenuConfig(config, access.shop.slug, process.env.APP_BASE_URL ?? "");
    const { error } = await access.supabase.rpc("save_line_rich_menu_draft", { p_shop: access.shop.id, p_config: config });
    if (error) return { message: dbErrorMessage(error) };
    revalidatePath(`/dashboard/${access.shop.slug}/line`);
    return { ok: true, message: "บันทึกร่าง Rich Menu แล้ว" };
  } catch (error) {
    return { message: operationError(error) };
  }
}

export async function saveOrPublishRichMenu(_: ActionState, formData: FormData): Promise<ActionState> {
  const mode = formData.get("mode");
  if (mode === "publish") return publishRichMenu(formData);
  return saveRichMenuDraft(formData);
}

export async function publishRichMenu(formData: FormData): Promise<ActionState> {
  const parsed = operationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { message: "ข้อมูล Rich Menu ไม่ถูกต้อง" };
  let operationId: string | null = null;
  let createdId: string | null = null;
  let token: string | null = null;
  let currentId: string | null = null;
  let activeId: string | null = null;
  let releaseAccess: Awaited<ReturnType<typeof getShopAccess>> | null = null;
  let claimId: string | null = null;
  try {
    const access = await getOwner(parsed.data.slug);
    releaseAccess = access;
    const appBaseUrl = process.env.APP_BASE_URL;
    if (!appBaseUrl) throw new Error("ยังไม่ได้ตั้งค่า APP_BASE_URL สำหรับระบบนี้");
    const config = parseConfig(parsed.data.config);
    validateRichMenuConfig(config, access.shop.slug, appBaseUrl);
    const image = parsePng(parsed.data.image);
    const row = await getRow(access);
    activeId = row?.active_menu_id ?? null;
    const needsRecordId = !row?.pending_menu_id;
    token = await getToken(access.shop.id);
    currentId = await getDefaultLineRichMenuId(token);

    if (row?.pending_operation_id) {
      if (row.pending_operation_kind !== "publish") return { message: "มีงานกู้คืน Rich Menu ค้างอยู่ กรุณาทำรายการกู้คืนให้เสร็จก่อน" };
      if (canonicalJson(row.draft_config) !== canonicalJson(config)) return { message: "มีการเผยแพร่ค้างอยู่ กรุณาใช้ร่างเดิมเพื่อกู้คืนสถานะ" };
      operationId = row.pending_operation_id;
      claimId = await claimOperation(access, operationId);
      if (!claimId) return { message: "มีคำขอจัดการ Rich Menu กำลังทำงานอยู่ กรุณารอสักครู่แล้วลองใหม่" };
      createdId = row.pending_menu_id;
      if (createdId && currentId === createdId) {
        const { error } = await access.supabase.rpc("complete_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
        if (error) throw new Error(dbErrorMessage(error));
        revalidatePath(`/dashboard/${access.shop.slug}/line`);
        return { ok: true, message: "ตรวจพบว่า LINE ใช้เมนูใหม่แล้ว และกู้คืนสถานะสำเร็จ" };
      }
      if (currentId !== activeId) return { message: "ค่าเมนูเริ่มต้นใน LINE เปลี่ยนจากที่ระบบคาดไว้ งานเผยแพร่ถูกพักไว้เพื่อความปลอดภัย" };
    } else {
      if (parsed.data.confirmReplace !== "yes") return { message: "กรุณายืนยันก่อนเผยแพร่ เพราะเมนูเริ่มต้นของ LINE OA จะถูกแทนที่" };
      if (confirmExternal(currentId, activeId, parsed.data.confirmReplace === "yes")) return { message: "เมนูเริ่มต้นใน LINE ถูกสร้างจากที่อื่น กรุณายืนยันการแทนที่ก่อนเผยแพร่" };
      const { data, error } = await access.supabase.rpc("begin_line_rich_menu_publish", { p_shop: access.shop.id, p_config: config });
      if (error || typeof data !== "string") throw new Error(error ? dbErrorMessage(error) : "เริ่มเผยแพร่ Rich Menu ไม่สำเร็จ");
      operationId = data;
      claimId = await claimOperation(access, operationId);
      if (!claimId) throw new Error("เริ่มจัดการ Rich Menu ไม่สำเร็จ กรุณาลองใหม่");
    }

    if (!createdId && row?.pending_operation_id && operationId) {
      const menuName = validateRichMenuConfig(config, access.shop.slug, appBaseUrl, operationId).name;
      createdId = await findLineRichMenuByName(token, menuName);
    }

    if (!createdId) {
      if (!operationId) throw new Error("Rich Menu operation unavailable");
      const lineMenu = validateRichMenuConfig(config, access.shop.slug, appBaseUrl, operationId);
      try {
        createdId = await createLineRichMenu(token, lineMenu);
      } catch {
        return { message: "LINE ไม่ตอบกลับการสร้างเมนูอย่างชัดเจน ระบบเก็บงานไว้เพื่อตรวจหาเมนูเดิมก่อนลองอีกครั้ง" };
      }
    }

    if (createdId && needsRecordId) {
      const { error } = await access.supabase.rpc("record_line_rich_menu_id", { p_shop: access.shop.id, p_operation: operationId, p_menu_id: createdId });
      if (error) {
        await deleteLineRichMenu(token, createdId).catch(() => undefined);
        await access.supabase.rpc("abort_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
        throw new Error(dbErrorMessage(error));
      }
    }

    try {
      await uploadLineRichMenuImage(token, createdId, image);
    } catch (error) {
      await deleteLineRichMenu(token, createdId).catch(() => undefined);
      await access.supabase.rpc("abort_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
      throw new Error(`อัปโหลดภาพเมนูไม่สำเร็จ: ${operationError(error)}`);
    }

    try {
      await setDefaultLineRichMenu(token, createdId);
    } catch (error) {
      const observedId = await getDefaultLineRichMenuId(token).catch(() => "unknown");
      if (observedId === createdId) {
        const { error: finalizeError } = await access.supabase.rpc("complete_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
        if (finalizeError) throw new Error("LINE เปลี่ยนเมนูแล้ว แต่บันทึกสถานะไม่สำเร็จ ระบบจะกู้คืนให้อัตโนมัติเมื่อเผยแพร่อีกครั้ง");
        revalidatePath(`/dashboard/${access.shop.slug}/line`);
        return { ok: true, message: "เผยแพร่ Rich Menu แล้ว" };
      }
      if (observedId === activeId) {
        await deleteLineRichMenu(token, createdId).catch(() => undefined);
        await access.supabase.rpc("abort_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
        throw new Error(`LINE ยังไม่ได้เปลี่ยนเมนู: ${operationError(error)}`);
      }
      return { message: "ยังยืนยันผลจาก LINE ไม่ได้ ระบบเก็บงานไว้เพื่อให้กู้คืนโดยไม่สร้างเมนูซ้ำ" };
    }

    const { error } = await access.supabase.rpc("complete_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
    if (error) throw new Error("LINE เปลี่ยนเมนูแล้ว แต่บันทึกสถานะไม่สำเร็จ ระบบจะกู้คืนให้อัตโนมัติเมื่อเผยแพร่อีกครั้ง");
    revalidatePath(`/dashboard/${access.shop.slug}/line`);
    return { ok: true, message: "เผยแพร่ Rich Menu แล้ว" };
  } catch (error) {
    return { message: operationError(error) };
  } finally {
    if (releaseAccess && operationId && claimId) await releaseOperation(releaseAccess, operationId, claimId).catch(() => undefined);
  }
}

export async function restorePreviousRichMenu(formData: FormData): Promise<ActionState> {
  const parsed = z.object({ slug: z.string().min(1).max(80), confirmReplace: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { message: "ข้อมูลร้านไม่ถูกต้อง" };
  let releaseAccess: Awaited<ReturnType<typeof getShopAccess>> | null = null;
  let releaseOperationId: string | null = null;
  let claimId: string | null = null;
  try {
    const access = await getOwner(parsed.data.slug);
    releaseAccess = access;
    const row = await getRow(access);
    if (!row?.previous_menu_id) return { message: "ยังไม่มี Rich Menu ก่อนหน้าสำหรับกู้คืน" };
    const token = await getToken(access.shop.id);
    const currentId = await getDefaultLineRichMenuId(token);
    let operationId = row.pending_operation_id;
    let targetId = row.pending_menu_id;
    if (operationId && row.pending_operation_kind !== "restore") return { message: "มีงานเผยแพร่ Rich Menu ค้างอยู่ กรุณากู้คืนงานนั้นก่อน" };
    if (operationId) {
      claimId = await claimOperation(access, operationId);
      if (!claimId) return { message: "มีคำขอจัดการ Rich Menu กำลังทำงานอยู่ กรุณารอสักครู่แล้วลองใหม่" };
      releaseOperationId = operationId;
    }
    if (operationId && currentId === targetId) {
      const { error } = await access.supabase.rpc("complete_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
      if (error) throw new Error("LINE กู้คืนเมนูแล้ว แต่บันทึกสถานะไม่สำเร็จ ระบบจะซิงก์สถานะให้อีกครั้ง");
      revalidatePath(`/dashboard/${access.shop.slug}/line`);
      return { ok: true, message: "กู้คืน Rich Menu ก่อนหน้าแล้ว" };
    }
    if (confirmExternal(currentId, row.active_menu_id, parsed.data.confirmReplace === "yes")) return { message: "เมนูเริ่มต้นใน LINE ถูกเปลี่ยนจากที่อื่น กรุณายืนยันก่อนกู้คืน" };
    if (!operationId) {
      const { data, error } = await access.supabase.rpc("begin_line_rich_menu_restore", { p_shop: access.shop.id });
      if (error || typeof data !== "string") throw new Error(error ? dbErrorMessage(error) : "เริ่มกู้คืน Rich Menu ไม่สำเร็จ");
      operationId = data;
      releaseOperationId = operationId;
      targetId = row.previous_menu_id;
      claimId = await claimOperation(access, operationId);
      if (!claimId) throw new Error("เริ่มจัดการ Rich Menu ไม่สำเร็จ กรุณาลองใหม่");
    }
    if (!targetId) return { message: "ไม่มี Rich Menu สำหรับกู้คืน" };
    if (currentId !== targetId) {
      try {
        await setDefaultLineRichMenu(token, targetId);
      } catch {
        const observedId = await getDefaultLineRichMenuId(token).catch(() => "unknown");
        if (observedId !== targetId) return { message: "ยังยืนยันผลการกู้คืนจาก LINE ไม่ได้ ระบบเก็บงานไว้ให้ลองใหม่" };
      }
    }
    const { error } = await access.supabase.rpc("complete_line_rich_menu_operation", { p_shop: access.shop.id, p_operation: operationId });
    if (error) throw new Error("LINE กู้คืนเมนูแล้ว แต่บันทึกสถานะไม่สำเร็จ ระบบจะซิงก์สถานะให้อีกครั้ง");
    revalidatePath(`/dashboard/${access.shop.slug}/line`);
    return { ok: true, message: "กู้คืน Rich Menu ก่อนหน้าแล้ว" };
  } catch (error) {
    return { message: operationError(error) };
  } finally {
    if (releaseAccess && releaseOperationId && claimId) await releaseOperation(releaseAccess, releaseOperationId, claimId).catch(() => undefined);
  }
}

export async function restoreRichMenuAction(_: ActionState, formData: FormData): Promise<ActionState> {
  return restorePreviousRichMenu(formData);
}
