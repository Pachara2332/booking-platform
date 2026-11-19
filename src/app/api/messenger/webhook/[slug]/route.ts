import { after, NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { readBody } from "@/lib/read-body";
import { messengerVerifyToken, safeEqual, verifyMessengerSignature } from "@/lib/messenger/signature";
import { messengerCardKind } from "@/lib/messenger/cards";
import { replyMessengerLinked, replyMessengerShopCard } from "@/lib/messenger/outbox";
import { messengerLinkSecret, verifyMessengerLink } from "@/lib/messenger/link-token";

type Shop = { id: string; name: string; messenger_page_id: string | null };
type Messaging = {
  sender?: { id?: unknown };
  timestamp?: unknown;
  message?: { mid?: unknown; text?: unknown; is_echo?: unknown; quick_reply?: { payload?: unknown }; attachments?: unknown };
  postback?: { mid?: unknown; title?: unknown; payload?: unknown; referral?: { ref?: unknown } };
  referral?: { ref?: unknown };
};

const mediaLabels: Record<string, string> = {
  image: "รูปภาพ",
  video: "วิดีโอ",
  audio: "เสียง",
  file: "ไฟล์",
  location: "ตำแหน่งที่ตั้ง",
  sticker: "สติกเกอร์",
};

async function loadShop(slug: string) {
  const db = supabaseAdmin();
  const { data: shop } = await db.from("shops").select("id, name, messenger_page_id").eq("slug", slug).eq("active", true).maybeSingle<Shop>();
  if (!shop?.messenger_page_id) return null;
  const { data: secret, error } = await db.rpc("messenger_app_secret", { p_shop: shop.id });
  if (error || typeof secret !== "string" || !secret) return null;
  return { id: shop.id, name: shop.name, pageId: shop.messenger_page_id, secret };
}

function text(value: unknown, max: number) {
  return typeof value === "string" && value.length >= 1 && value.length <= max ? value : null;
}

function readEvent(event: Messaging) {
  if (event.message) {
    if (event.message.is_echo === true) return null;
    const mid = text(event.message.mid, 256);
    if (!mid) return null;
    const body = text(event.message.text, 5000);
    const payload = text(event.message.quick_reply?.payload, 1000);
    if (body) return { mid, body, payload };
    const type = Array.isArray(event.message.attachments) ? (event.message.attachments[0] as { type?: unknown } | undefined)?.type : undefined;
    const label = typeof type === "string" ? mediaLabels[type] : undefined;
    return { mid, body: label ? `ลูกค้าส่ง${label} · เปิดใน Meta Business Suite เพื่อดู` : "ลูกค้าส่งข้อความที่แสดงที่นี่ไม่ได้", payload: null };
  }
  if (event.postback) {
    const payload = text(event.postback.payload, 1000);
    const mid = text(event.postback.mid, 256);
    const title = text(event.postback.title, 1000);
    return { mid, body: mid ? `กดเมนู: ${title ?? payload ?? "ปุ่ม"}`.slice(0, 5000) : null, payload };
  }
  return null;
}

export async function GET(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const params = request.nextUrl.searchParams;
  const challenge = params.get("hub.challenge");
  const token = params.get("hub.verify_token");
  if (params.get("hub.mode") !== "subscribe" || !token || !challenge || challenge.length > 256) return new NextResponse("forbidden", { status: 403 });
  const shop = await loadShop(slug);
  if (!shop || !safeEqual(token, messengerVerifyToken(shop.secret, shop.id))) return new NextResponse("forbidden", { status: 403 });
  return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 1_048_576) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  const body = await readBody(request, 1_048_576);
  if (body === null) return NextResponse.json({ error: "payload_too_large_or_invalid" }, { status: 413 });
  const shop = await loadShop(slug);
  if (!shop) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!verifyMessengerSignature(body, request.headers.get("x-hub-signature-256"), shop.secret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }
  let payload: { object?: unknown; entry?: { id?: unknown; messaging?: Messaging[] }[] };
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  if (payload.object !== "page" || !Array.isArray(payload.entry)) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  const db = supabaseAdmin();
  for (const entry of payload.entry) {
    if (entry?.id !== shop.pageId || !Array.isArray(entry.messaging)) continue;
    for (const event of entry.messaging) {
      const psid = event?.sender?.id;
      if (typeof psid !== "string" || !/^\d{5,30}$/.test(psid) || psid === shop.pageId
        || typeof event.timestamp !== "number" || !Number.isSafeInteger(event.timestamp) || event.timestamp < 1) continue;
      const parsed = readEvent(event);
      const ref = event.postback?.referral?.ref ?? event.referral?.ref;
      if (!parsed && ref === undefined) continue;
      const { data: inserted, error } = await db.rpc("process_messenger_event", {
        p_shop: shop.id,
        p_psid: psid,
        p_mid: parsed?.mid ?? null,
        p_body: parsed?.body ?? null,
        p_event_timestamp: event.timestamp,
      });
      if (error) return NextResponse.json({ error: "event_processing_failed" }, { status: 503 });
      const linkSecret = ref === undefined ? null : messengerLinkSecret();
      const requestId = linkSecret ? verifyMessengerLink(linkSecret, shop.id, ref) : null;
      if (requestId) {
        const { data: linked, error: linkError } = await db.rpc("link_messenger_customer", { p_shop: shop.id, p_request: requestId, p_psid: psid });
        if (linkError) return NextResponse.json({ error: "event_processing_failed" }, { status: 503 });
        if (linked === true) after(() => replyMessengerLinked(shop.id, psid, shop.name).catch(() => undefined));
      }
      if (!parsed) continue;
      const kind = messengerCardKind(parsed.payload, parsed.payload ? null : parsed.body);
      if (inserted === true && kind) after(() => replyMessengerShopCard(shop.id, psid, kind).catch(() => undefined));
    }
  }
  return NextResponse.json({ ok: true });
}
