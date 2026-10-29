import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { normalizeCustomerPhone } from "@/lib/phone";
import { verifyStandardWebhook } from "@/lib/standard-webhook";

const MAX_BODY = 16_384;
const schema = z.object({
  user: z.object({ phone: z.string().trim().min(1).max(32) }),
  sms: z.object({ otp: z.string().regex(/^\d{6}$/) }),
});

function hookError(status: number, message: string) {
  return NextResponse.json({ error: { http_code: status, message } }, { status });
}

function thaiMobile(value: string) {
  const phone = normalizeCustomerPhone(/^\d+$/.test(value) && !value.startsWith("0") ? `+${value}` : value);
  return phone && /^\+66[689]\d{8}$/.test(phone) ? phone : null;
}

export async function POST(request: NextRequest) {
  const secret = process.env.SEND_SMS_HOOK_SECRET;
  const apiKey = process.env.THAIBULKSMS_API_KEY;
  const apiSecret = process.env.THAIBULKSMS_API_SECRET;
  const sender = process.env.THAIBULKSMS_SENDER;
  if (!secret || !apiKey || !apiSecret || !sender) return hookError(500, "SMS provider is not configured");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return hookError(400, "Invalid request");
  const body = await request.text();
  if (body.length > MAX_BODY || !verifyStandardWebhook(body, request.headers, secret)) return hookError(401, "Invalid signature");
  let input: unknown;
  try {
    input = JSON.parse(body);
  } catch {
    return hookError(400, "Invalid request");
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return hookError(400, "Invalid request");
  const phone = thaiMobile(parsed.data.user.phone);
  if (!phone) return hookError(400, "รองรับเฉพาะเบอร์มือถือในประเทศไทย");

  const response = await fetch("https://api-v2.thaibulksms.com/sms", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString("base64")}`,
      Accept: "application/json",
    },
    body: new URLSearchParams({ msisdn: phone, message: `รหัสยืนยันของคุณคือ ${parsed.data.sms.otp} ห้ามบอกรหัสนี้กับผู้อื่น`, sender }),
    signal: AbortSignal.timeout(4_000),
  }).catch(() => null);
  if (!response?.ok) return hookError(502, "ส่ง SMS ไม่สำเร็จ กรุณาลองใหม่");
  const result = await response.json().catch(() => null) as { bad_phone_number_list?: unknown } | null;
  if (Array.isArray(result?.bad_phone_number_list) && result.bad_phone_number_list.length > 0) return hookError(502, "ส่ง SMS ไม่สำเร็จ กรุณาลองใหม่");
  return NextResponse.json({});
}
