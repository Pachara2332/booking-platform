import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { verifyLineWebhookSignature } from "@/lib/line/webhook-signature";

type Event = {
  type?: unknown;
  webhookEventId?: unknown;
  source?: { userId?: unknown };
  message?: { type?: unknown; text?: unknown };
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
    if (typeof eventId !== "string" || typeof userId !== "string" || !/^U[0-9a-f]{32}$/.test(userId)) continue;
    let message: string | null = null;
    if (event.type === "message" && event.message?.type === "text" && typeof event.message.text === "string") {
      if (event.message.text.length < 1 || event.message.text.length > 5000) continue;
      message = event.message.text;
    } else if (event.type !== "follow" && event.type !== "unfollow") {
      continue;
    }
    const { error } = await db.rpc("process_line_webhook_event", {
      p_shop: shop.id,
      p_user_id: userId,
      p_event_id: eventId,
      p_event_type: event.type,
      p_body: message,
    });
    if (error) return NextResponse.json({ error: "event_processing_failed" }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
