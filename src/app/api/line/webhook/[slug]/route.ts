import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { verifyLineWebhookSignature } from "@/lib/line/webhook-signature";
import { LineReplyError, replyShopCard } from "@/lib/line/shop-card-reply";

type Event = {
  type?: unknown;
  webhookEventId?: unknown;
  timestamp?: unknown;
  replyToken?: unknown;
  deliveryContext?: { isRedelivery?: unknown };
  source?: { userId?: unknown };
  message?: { id?: unknown; type?: unknown; text?: unknown };
  unsend?: { messageId?: unknown };
};

async function readBody(request: NextRequest, maxBytes: number) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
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
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 1_048_576) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  const body = await readBody(request, 1_048_576);
  if (body === null) return NextResponse.json({ error: "payload_too_large_or_invalid" }, { status: 413 });
  const db = supabaseAdmin();
  const { data: shop } = await db.from("shops").select("id").eq("slug", slug).eq("active", true).maybeSingle<{ id: string }>();
  if (!shop) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data: secret, error: secretError } = await db.rpc("line_webhook_secret", { p_shop: shop.id });
  if (secretError || typeof secret !== "string" || !secret) return NextResponse.json({ error: "not_configured" }, { status: 404 });
  if (!verifyLineWebhookSignature(body, request.headers.get("x-line-signature"), secret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }
  let payload: { events?: Event[] };
  try {
    payload = JSON.parse(body) as { events?: Event[] };
  } catch {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  if (!Array.isArray(payload.events)) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  for (const event of payload.events) {
    const eventId = event.webhookEventId;
    const userId = event.source?.userId;
    if (typeof eventId !== "string" || typeof userId !== "string" || !/^U[0-9a-f]{32}$/.test(userId)
      || typeof event.timestamp !== "number" || !Number.isSafeInteger(event.timestamp) || event.timestamp < 1) continue;
    let message: string | null = null;
    let lineMessageId: string | null = null;
    if (event.type === "message") {
      if (typeof event.message?.id !== "string" || event.message.id.length < 1 || event.message.id.length > 128) continue;
      lineMessageId = event.message.id;
      if (event.message.type === "text" && typeof event.message.text === "string") {
        if (event.message.text.length < 1 || event.message.text.length > 5000) continue;
        message = event.message.text;
      } else {
        const mediaLabels: Record<string, string> = {
          image: "รูปภาพ",
          video: "วิดีโอ",
          audio: "เสียง",
          file: "ไฟล์",
          location: "ตำแหน่งที่ตั้ง",
          sticker: "สติกเกอร์",
        };
        const label = typeof event.message.type === "string" ? mediaLabels[event.message.type] : undefined;
        if (!label) continue;
        message = `ลูกค้าส่ง${label} · เปิดใน LINE OA Manager เพื่อดู`;
      }
    } else if (event.type === "unsend") {
      if (typeof event.unsend?.messageId !== "string" || event.unsend.messageId.length < 1 || event.unsend.messageId.length > 128) continue;
      lineMessageId = event.unsend.messageId;
    } else if (event.type !== "follow" && event.type !== "unfollow") {
      continue;
    }
    const { error } = await db.rpc("process_line_webhook_event", {
      p_shop: shop.id,
      p_user_id: userId,
      p_event_id: eventId,
      p_event_type: event.type,
      p_body: message,
      p_line_message_id: lineMessageId,
      p_event_timestamp: event.timestamp,
    });
    if (error) return NextResponse.json({ error: "event_processing_failed" }, { status: 503 });
    if (event.type === "message" && typeof event.replyToken === "string" && event.replyToken.length > 0 && event.replyToken.length <= 256 && (message === "ดูบริการ" || message === "ติดต่อร้าน")) {
      try {
        await replyShopCard(shop.id, event.replyToken, message === "ดูบริการ" ? "services" : "contact");
      } catch (replyError) {
        if (event.deliveryContext?.isRedelivery === true && replyError instanceof LineReplyError && replyError.status === 400) continue;
        return NextResponse.json({ error: "card_reply_failed" }, { status: 503 });
      }
    }
  }
  return NextResponse.json({ ok: true });
}
