"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { findCustomer } from "@/lib/customer";
import { customerErrorMessage } from "@/lib/customer-errors";
import { getPublicShop } from "@/lib/shop-public";
import { promptPayQrSvg } from "@/lib/promptpay";
import { parseBahtToSatang } from "@/lib/money";
import { checkSlip, SLIP_REASON_TEXT, type SlipReason } from "@/lib/slip";
import { slipProvider, slipProviderMode, slipProviderReady } from "@/lib/slip/provider";
import { allow, RATE_LIMITED } from "@/lib/rate-limit";

export type PaymentInfo = {
  paymentId: string;
  amountSatang: number;
  qrSvg: string | null;
  qrImageUrl: string | null;
  logoUrl: string | null;
  holdExpiresAt: string | null;
  account: string | null;
  reviewPending: boolean;
  reportedAmount: string;
  reportedReference: string;
  rejectReason: string | null;
  reviewMode: boolean;
  purpose: "deposit" | "balance" | "order";
};

export type SlipResult = { ok: true; reviewPending: boolean } | { ok: false; message: string; attemptsLeft: number };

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

export async function startPayment(slug: string, kind: "booking" | "order" | "balance" | "event", refId: string): Promise<{ ok: true; data: PaymentInfo } | { ok: false; message: string }> {
  const ctx = await context(slug);
  if (!ctx || (!ctx.promptpay && !ctx.shop.payment_qr_path) || !uuid.safeParse(refId).success) return { ok: false, message: "ร้านยังไม่ได้ตั้งค่า QR รับเงิน" };
  if (!await slipProviderReady()) return { ok: false, message: "ร้านยังไม่พร้อมรับชำระออนไลน์ กรุณาติดต่อร้าน" };
  const db = supabaseAdmin();
  const request = kind === "balance"
    ? db.rpc("begin_balance_payment", { p_customer: ctx.customer.id, p_booking: refId })
    : kind === "event"
    ? db.rpc("begin_event_payment", { p_customer: ctx.customer.id, p_reservation: refId })
    : db.rpc("begin_payment", { p_customer: ctx.customer.id, p_booking: kind === "booking" ? refId : null, p_order: kind === "order" ? refId : null });
  const { data: payment, error } = await request
    .single<{ id: string; expected_satang: number; purpose: "deposit" | "balance" | "order"; review_requested_at: string | null; reported_paid_satang: number | null; reported_trans_ref: string | null; reject_reason: string | null }>();
  if (error || !payment) {
    return { ok: false, message: error?.code === "P0012" ? "หมดเวลาชำระแล้ว กรุณาทำรายการใหม่" : customerErrorMessage(error) };
  }
  const { data: ref } = kind === "balance" ? { data: null } : await db
    .from(kind === "booking" ? "bookings" : kind === "event" ? "event_reservations" : "orders")
    .select("hold_expires_at")
    .eq("id", refId)
    .single<{ hold_expires_at: string | null }>();
  const qrSvg = ctx.shop.payment_qr_path || !ctx.promptpay
    ? null
    : await promptPayQrSvg(ctx.promptpay, payment.expected_satang);
  const qrImageUrl = ctx.shop.payment_qr_path
    ? supabaseAdmin().storage.from("shop-payment-qrs").getPublicUrl(ctx.shop.payment_qr_path).data.publicUrl
    : null;
  const logoUrl = qrSvg && ctx.shop.logo_path
    ? supabaseAdmin().storage.from("shop-logos").getPublicUrl(ctx.shop.logo_path).data.publicUrl
    : null;
  return {
    ok: true,
    data: {
      paymentId: payment.id,
      amountSatang: payment.expected_satang,
      qrSvg,
      qrImageUrl,
      logoUrl,
      holdExpiresAt: ref?.hold_expires_at ?? null,
      account: ctx.promptpay ? maskAccount(ctx.promptpay) : null,
      reviewPending: Boolean(payment.review_requested_at),
      reportedAmount: payment.reported_paid_satang === null ? "" : (payment.reported_paid_satang / 100).toFixed(2),
      reportedReference: payment.reported_trans_ref ?? "",
      rejectReason: payment.reject_reason,
      reviewMode: slipProviderMode() === "manual" || Boolean(ctx.shop.payment_qr_path),
      purpose: payment.purpose,
    },
  };
}

export async function submitSlip(slug: string, paymentId: string, amount: string, reference: string, formData: FormData): Promise<SlipResult> {
  const ctx = await context(slug);
  const file = formData.get("slip");
  if (!ctx || (!ctx.promptpay && !ctx.shop.payment_qr_path) || !uuid.safeParse(paymentId).success) return { ok: false, message: "ไม่พบรายการ", attemptsLeft: 0 };
  if (!await slipProviderReady()) return { ok: false, message: "ระบบตรวจสลิปยังไม่พร้อม กรุณาติดต่อร้าน", attemptsLeft: 0 };
  if (!(await allow("change"))) return { ok: false, message: RATE_LIMITED, attemptsLeft: 1 };
  if (!(file instanceof File) || !TYPES[file.type] || file.size === 0 || file.size > MAX_BYTES) {
    return { ok: false, message: "แนบรูปสลิป (jpg, png, webp, heic) ขนาดไม่เกิน 3MB", attemptsLeft: 1 };
  }
  const manual = slipProviderMode() === "manual" || Boolean(ctx.shop.payment_qr_path);
  const reportedSatang = parseBahtToSatang(amount) ?? 0;
  const cleanReference = reference.trim();
  if (manual && (!reportedSatang || cleanReference.length < 4 || cleanReference.length > 128)) {
    return { ok: false, message: "กรอกยอดเงินและเลขอ้างอิงจากสลิปให้ครบก่อนส่งให้ร้านตรวจ", attemptsLeft: MAX_ATTEMPTS };
  }

  const db = supabaseAdmin();
  const { data: payment } = await db
    .rpc("customer_payment", { p_payment: paymentId, p_customer: ctx.customer.id })
    .maybeSingle<{ id: string | null; status: string; expected_satang: number; attempts: number; created_at: string; booking_id: string | null; review_requested_at: string | null; slip_path: string | null }>();
  if (!payment?.id) return { ok: false, message: "ไม่พบรายการชำระเงิน", attemptsLeft: 0 };
  if (payment.status !== "pending") return { ok: true, reviewPending: false };
  if (payment.review_requested_at) return { ok: true, reviewPending: true };
  if (payment.attempts >= MAX_ATTEMPTS) return { ok: false, message: "แนบสลิปครบจำนวนครั้งแล้ว กรุณาติดต่อร้าน", attemptsLeft: 0 };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const path = `${ctx.shop.id}/${payment.id}/${Date.now()}.${TYPES[file.type]}`;
  const upload = await db.storage.from("slips").upload(path, bytes, { contentType: file.type, upsert: false });
  if (upload.error) return { ok: false, message: "อัปโหลดสลิปไม่สำเร็จ ลองใหม่อีกครั้ง", attemptsLeft: MAX_ATTEMPTS - payment.attempts };

  if (manual) {
    const { data: saved, error } = await db.rpc("record_slip_submission", {
      p_payment: payment.id,
      p_customer: ctx.customer.id,
      p_reported_paid_satang: reportedSatang,
      p_reported_trans_ref: cleanReference,
      p_slip_path: path,
    }).single<{ status: string; review_requested_at: string | null }>();
    if (error || !saved) {
      await db.storage.from("slips").remove([path]);
      return { ok: false, message: customerErrorMessage(error), attemptsLeft: MAX_ATTEMPTS - payment.attempts };
    }
    if (payment.slip_path && payment.slip_path !== path) await db.storage.from("slips").remove([payment.slip_path]);
    revalidatePath(`/s/${slug}/me`);
    return { ok: true, reviewPending: Boolean(saved.review_requested_at) };
  }

  const provider = slipProvider();
  let read;
  try {
    read = await provider.read(bytes, { shopId: ctx.shop.id, expectedSatang: payment.expected_satang, receiverAccount: ctx.promptpay ?? "", fileName: file.name });
  } catch {
    read = { error: "provider_failed" };
  }
  if ("error" in read && ["provider_unavailable", "provider_failed", "unsupported_image"].includes(read.error)) {
    await db.storage.from("slips").remove([path]);
    return { ok: false, message: read.error === "unsupported_image" ? "รองรับสลิป JPG, PNG หรือ WebP เท่านั้น" : "ระบบตรวจสลิปขัดข้อง กรุณาลองอีกครั้ง", attemptsLeft: MAX_ATTEMPTS - payment.attempts };
  }
  const check = checkSlip(read, {
    amountSatang: payment.expected_satang,
    receiverAccount: ctx.promptpay ?? "",
    notBefore: new Date(new Date(payment.created_at).getTime() - 5 * 60_000),
  });
  if (!check.ok && check.reason === "receiver_unverified" && check.slip) {
    const { data: queued, error: queueError } = await db.rpc("record_slip_submission", {
      p_payment: payment.id,
      p_customer: ctx.customer.id,
      p_reported_paid_satang: check.slip.amountSatang,
      p_reported_trans_ref: check.slip.transRef,
      p_slip_path: path,
    }).single<{ status: string; review_requested_at: string | null }>();
    if (queueError || !queued) {
      await db.storage.from("slips").remove([path]);
      return { ok: false, message: customerErrorMessage(queueError), attemptsLeft: MAX_ATTEMPTS - payment.attempts };
    }
    if (payment.slip_path && payment.slip_path !== path) await db.storage.from("slips").remove([payment.slip_path]);
    revalidatePath(`/s/${slug}/me`);
    return { ok: true, reviewPending: Boolean(queued.review_requested_at) };
  }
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
  if (error || !saved) {
    await db.storage.from("slips").remove([path]);
    return { ok: false, message: customerErrorMessage(error), attemptsLeft: MAX_ATTEMPTS - payment.attempts - 1 };
  }

  if (payment.slip_path && payment.slip_path !== path) await db.storage.from("slips").remove([payment.slip_path]);
  revalidatePath(`/s/${slug}/me`);
  if (saved.status === "verified") return { ok: true, reviewPending: false };
  if (saved.status === "refund_pending") {
    return { ok: false, message: "ได้รับเงินแล้ว แต่รายการหมดเวลาไปก่อน ร้านจะติดต่อคืนเงินให้", attemptsLeft: 0 };
  }
  const reason = (saved.reject_reason ?? "unreadable") as SlipReason | "duplicate_slip";
  return { ok: false, message: SLIP_REASON_TEXT[reason] ?? SLIP_REASON_TEXT.unreadable, attemptsLeft: Math.max(MAX_ATTEMPTS - saved.attempts, 0) };
}
