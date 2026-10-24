"use server";

import { revalidatePath } from "next/cache";
import QRCode from "qrcode";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { findCustomer } from "@/lib/customer";
import { customerErrorMessage } from "@/lib/customer-errors";
import { getPublicShop } from "@/lib/shop-public";
import { promptPayPayload } from "@/lib/promptpay";
import { checkSlip, SLIP_REASON_TEXT, type SlipReason } from "@/lib/slip";
import { slipProvider, slipProviderReady } from "@/lib/slip/provider";
import { allow, RATE_LIMITED } from "@/lib/rate-limit";

export type PaymentInfo = {
  paymentId: string;
  amountSatang: number;
  qrSvg: string;
  holdExpiresAt: string | null;
  account: string;
};

export type SlipResult = { ok: true } | { ok: false; message: string; attemptsLeft: number };

const MAX_ATTEMPTS = 5;
const MAX_BYTES = 3 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };
const uuid = z.string().uuid();

function maskAccount(id: string) {
  return id.length === 10 ? `${id.slice(0, 3)}-xxx-${id.slice(6)}` : `x-xxxx-xxxxx-${id.slice(10, 12)}-${id.slice(12)}`;
}

async function context(slug: string) {
  const shop = await getPublicShop(slug);
  const customer = shop && (await findCustomer(shop.id));
  if (!shop || !customer) return null;
  const { data } = await supabaseAdmin().from("shops").select("promptpay_id").eq("id", shop.id).single<{ promptpay_id: string | null }>();
  return { shop, customer, promptpay: data?.promptpay_id ?? null };
}

export async function startPayment(slug: string, kind: "booking" | "order", refId: string): Promise<{ ok: true; data: PaymentInfo } | { ok: false; message: string }> {
  const ctx = await context(slug);
  if (!ctx || !ctx.promptpay || !uuid.safeParse(refId).success) return { ok: false, message: "ไม่พบรายการ" };
  if (!await slipProviderReady(ctx.shop.id)) return { ok: false, message: "ร้านยังไม่พร้อมรับชำระออนไลน์ กรุณาติดต่อร้าน" };
  const db = supabaseAdmin();
  const { data: payment, error } = await db
    .rpc("begin_payment", { p_customer: ctx.customer.id, p_booking: kind === "booking" ? refId : null, p_order: kind === "order" ? refId : null })
    .single<{ id: string; expected_satang: number }>();
  if (error || !payment) {
    return { ok: false, message: error?.code === "P0012" ? "หมดเวลาชำระแล้ว กรุณาทำรายการใหม่" : customerErrorMessage(error) };
  }
  const { data: ref } = await db
    .from(kind === "booking" ? "bookings" : "orders")
    .select("hold_expires_at")
    .eq("id", refId)
    .single<{ hold_expires_at: string | null }>();
  const qrSvg = await QRCode.toString(promptPayPayload(ctx.promptpay, payment.expected_satang), { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return {
    ok: true,
    data: {
      paymentId: payment.id,
      amountSatang: payment.expected_satang,
      qrSvg,
      holdExpiresAt: ref?.hold_expires_at ?? null,
      account: maskAccount(ctx.promptpay),
    },
  };
}

export async function submitSlip(slug: string, paymentId: string, formData: FormData): Promise<SlipResult> {
  const ctx = await context(slug);
  const file = formData.get("slip");
  if (!ctx || !ctx.promptpay || !uuid.safeParse(paymentId).success) return { ok: false, message: "ไม่พบรายการ", attemptsLeft: 0 };
  if (!await slipProviderReady(ctx.shop.id)) return { ok: false, message: "ระบบตรวจสลิปยังไม่พร้อม กรุณาติดต่อร้าน", attemptsLeft: 0 };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED, attemptsLeft: 1 };
  if (!(file instanceof File) || !TYPES[file.type] || file.size === 0 || file.size > MAX_BYTES) {
    return { ok: false, message: "แนบรูปสลิป (jpg, png, webp, heic) ขนาดไม่เกิน 3MB", attemptsLeft: 1 };
  }

  const db = supabaseAdmin();
  const { data: payment } = await db
    .rpc("customer_payment", { p_payment: paymentId, p_customer: ctx.customer.id })
    .maybeSingle<{ id: string | null; status: string; expected_satang: number; attempts: number; created_at: string; booking_id: string | null }>();
  if (!payment?.id) return { ok: false, message: "ไม่พบรายการชำระเงิน", attemptsLeft: 0 };
  if (payment.status !== "pending") return { ok: true };
  if (payment.attempts >= MAX_ATTEMPTS) return { ok: false, message: "แนบสลิปครบจำนวนครั้งแล้ว กรุณาติดต่อร้าน", attemptsLeft: 0 };

  const provider = slipProvider();

  const bytes = new Uint8Array(await file.arrayBuffer());
  const path = `${ctx.shop.id}/${payment.id}/${Date.now()}.${TYPES[file.type]}`;
  const upload = await db.storage.from("slips").upload(path, bytes, { contentType: file.type, upsert: false });
  if (upload.error) return { ok: false, message: "อัปโหลดสลิปไม่สำเร็จ ลองใหม่อีกครั้ง", attemptsLeft: MAX_ATTEMPTS - payment.attempts };

  let read;
  try {
    read = await provider.read(bytes, { shopId: ctx.shop.id, expectedSatang: payment.expected_satang, receiverAccount: ctx.promptpay, fileName: file.name });
  } catch {
    read = { error: "provider_failed" };
  }
  if ("error" in read && ["provider_unavailable", "provider_failed", "unsupported_image"].includes(read.error)) {
    await db.storage.from("slips").remove([path]);
    return { ok: false, message: read.error === "unsupported_image" ? "รองรับสลิป JPG, PNG หรือ WebP เท่านั้น" : "ระบบตรวจสลิปขัดข้อง กรุณาลองอีกครั้ง", attemptsLeft: MAX_ATTEMPTS - payment.attempts };
  }
  const check = checkSlip(read, {
    amountSatang: payment.expected_satang,
    receiverAccount: ctx.promptpay,
    notBefore: new Date(new Date(payment.created_at).getTime() - 5 * 60_000),
  });
  const { data: saved, error } = await db
    .rpc("record_slip_result", {
      p_payment: payment.id,
      p_ok: check.ok,
      p_trans_ref: check.ok ? check.slip.transRef : null,
      p_paid_satang: check.ok ? check.slip.amountSatang : null,
      p_provider: provider.name,
      p_response: { reason: check.ok ? null : check.reason, slip: "slip" in check ? { ...check.slip, transferredAt: check.slip?.transferredAt.toISOString() } : null },
      p_reason: check.ok ? null : check.reason,
      p_slip_path: path,
    })
    .single<{ status: string; reject_reason: string | null; attempts: number }>();
  if (error || !saved) return { ok: false, message: customerErrorMessage(error), attemptsLeft: MAX_ATTEMPTS - payment.attempts - 1 };

  revalidatePath(`/s/${slug}/me`);
  if (saved.status === "verified") return { ok: true };
  if (saved.status === "refund_pending") {
    return { ok: false, message: "ได้รับเงินแล้ว แต่รายการหมดเวลาไปก่อน ร้านจะติดต่อคืนเงินให้", attemptsLeft: 0 };
  }
  const reason = (saved.reject_reason ?? "unreadable") as SlipReason | "duplicate_slip";
  return { ok: false, message: SLIP_REASON_TEXT[reason] ?? SLIP_REASON_TEXT.unreadable, attemptsLeft: Math.max(MAX_ATTEMPTS - saved.attempts, 0) };
}
