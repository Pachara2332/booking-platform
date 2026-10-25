import { NextRequest, NextResponse } from "next/server";
import { cleanupBookingReferencePhotos } from "@/lib/booking/reference-photo-retention";
import { processLineNotifications, processLineReplies } from "@/lib/line/outbox";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32 || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const [notifications, replies, cleanedPhotos] = await Promise.all([
      processLineNotifications(),
      processLineReplies(),
      cleanupBookingReferencePhotos(),
    ]);
    const { data: purged, error } = await supabaseAdmin().rpc("purge_line_inbox_messages");
    if (error) throw new Error("unable to purge old LINE messages");
    return NextResponse.json({ notifications, replies, cleanedPhotos, purged });
  } catch {
    return NextResponse.json({ error: "worker_failed" }, { status: 503 });
  }
}
