import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { customerIdentity } from "@/lib/customer";
import { normalizeCustomerPhone } from "@/lib/phone";
import { allow, hashed } from "@/lib/rate-limit";
import { getPublicShop } from "@/lib/shop-public";
import { supabaseAdmin } from "@/lib/supabase/admin";

const CONSENT_VERSION = "customer-phone-link-2026-10-25";
const schema = z.object({
  action: z.enum(["send", "verify"]),
  slug: z.string().regex(/^[a-z0-9-]{3,40}$/),
  phone: z.string().trim().min(1).max(32),
  code: z.string().trim().regex(/^\d{4,10}$/).optional(),
  consent: z.literal(true),
});

async function readJson(request: NextRequest): Promise<unknown | null> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2048) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 2048) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const body = await readJson(request);
  if (!body) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  if (!/^\d{10}$/.test(parsed.data.phone)) return NextResponse.json({ error: "invalid_phone" }, { status: 400 });
  const phone = normalizeCustomerPhone(parsed.data.phone);
  if (!phone) return NextResponse.json({ error: "invalid_phone" }, { status: 400 });
  const shop = await getPublicShop(parsed.data.slug);
  if (!shop) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const withinLimit = parsed.data.action === "send"
    ? await allow("phone-otp-send-ip") && await allow("phone-otp-send-phone", hashed(phone))
    : await allow("phone-otp-verify-ip") && await allow("phone-otp-verify-phone", hashed(phone));
  if (!withinLimit) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const identity = await customerIdentity(shop.id, true);
  if (!identity) return NextResponse.json({ error: "identity_unavailable" }, { status: 401 });
  const auth = supabaseAdmin().auth;
  if (parsed.data.action === "send") {
    const { error } = await auth.signInWithOtp({ phone, options: { shouldCreateUser: true } });
    if (error) return NextResponse.json({ error: "otp_unavailable" }, { status: 503 });
    return NextResponse.json({ ok: true, state: "code_sent" });
  }

  if (!parsed.data.code) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const { data, error } = await auth.verifyOtp({ phone, token: parsed.data.code, type: "sms" });
  if (error || !data.user?.phone_confirmed_at || data.user.phone !== phone) return NextResponse.json({ error: "invalid_code" }, { status: 400 });
  const { error: linkError } = await supabaseAdmin().rpc("link_customer_phone", {
    p_shop: shop.id,
    p_identity: identity,
    p_phone: phone,
    p_consent_version: CONSENT_VERSION,
  });
  if (linkError) return NextResponse.json({ error: "link_unavailable" }, { status: 409 });
  return NextResponse.json({ ok: true, state: "phone_linked" });
}
