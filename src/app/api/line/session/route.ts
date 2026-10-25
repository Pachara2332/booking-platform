import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { currentGuestId, lineUserIdFor } from "@/lib/customer";
import { lineCookieName, verifyLineIdToken } from "@/lib/line/id-token";
import { allow } from "@/lib/rate-limit";
import { getPublicShop } from "@/lib/shop-public";
import { supabaseAdmin } from "@/lib/supabase/admin";

const inputSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{3,40}$/),
  idToken: z.string().min(1).max(4096),
});

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!(await allow("login-ip"))) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const shop = await getPublicShop(parsed.data.slug);
  if (!shop?.liff_id || !shop.liff_channel_id) return NextResponse.json({ error: "not_found" }, { status: 404 });

  let identity;
  try {
    identity = await verifyLineIdToken(parsed.data.idToken, shop.liff_channel_id);
  } catch {
    return NextResponse.json({ error: "line_unavailable" }, { status: 503 });
  }
  if (!identity) return NextResponse.json({ error: "invalid_token" }, { status: 401 });

  const previousToken = request.cookies.get(lineCookieName(shop.id))?.value;
  let previousUserId: string | null = null;
  if (previousToken === parsed.data.idToken) previousUserId = identity.userId;
  else if (previousToken) {
    try {
      previousUserId = (await verifyLineIdToken(previousToken, shop.liff_channel_id))?.userId ?? null;
    } catch {
      previousUserId = null;
    }
  }

  const guest = await currentGuestId();
  if (guest) {
    const { error } = await supabaseAdmin().rpc("link_guest_customer", {
      p_shop: shop.id,
      p_guest_id: lineUserIdFor(guest),
      p_line_user_id: identity.userId,
    });
    if (error?.code === "P0001" && error.message === "verified phone mismatch") {
      return NextResponse.json({ error: "identity_conflict" }, { status: 409 });
    }
    if (error) return NextResponse.json({ error: "link_failed" }, { status: 500 });
  }

  const response = NextResponse.json({ ok: true, changed: previousUserId !== identity.userId });
  response.cookies.set(lineCookieName(shop.id), parsed.data.idToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(1, Math.min(identity.expiresAt - Math.floor(Date.now() / 1000), 3600)),
  });
  return response;
}
