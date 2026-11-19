import { NextRequest, NextResponse } from "next/server";
import { cleanupBookingReferencePhotos } from "@/lib/booking/reference-photo-retention";
import { processLineNotifications, processLineReplies } from "@/lib/line/outbox";
import { processMessengerNotifications, processMessengerReplies } from "@/lib/messenger/outbox";
import { cleanupExpiredSlips } from "@/lib/payments/slip-retention";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32 || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const [notifications, replies, messengerNotifications, messengerReplies, cleanedPhotos, cleanedSlips] = await Promise.all([
      processLineNotifications(),
      processLineReplies(),
      processMessengerNotifications(),
      processMessengerReplies(),
      cleanupBookingReferencePhotos(),
      cleanupExpiredSlips(),
    ]);
    const { data: purged, error } = await supabaseAdmin().rpc("purge_line_inbox_messages");
    if (error) throw new Error("unable to purge old LINE messages");
    const { data: purgedMessenger, error: messengerPurgeError } = await supabaseAdmin().rpc("purge_messenger_inbox_messages");
    if (messengerPurgeError) throw new Error("unable to purge old Messenger messages");
    const { data: anonymized, error: anonymizeError } = await supabaseAdmin().rpc("anonymize_expired_customer_profiles");
    if (anonymizeError) throw new Error("unable to anonymize expired customer profiles");
    const { data: purgedAuthEvents, error: authEventsPurgeError } = await supabaseAdmin().rpc("purge_auth_events");
    if (authEventsPurgeError) throw new Error("unable to purge old auth events");
    return NextResponse.json({ notifications, replies, messengerNotifications, messengerReplies, cleanedPhotos, cleanedSlips, purged, purgedMessenger, anonymized, purgedAuthEvents });
  } catch {
    return NextResponse.json({ error: "worker_failed" }, { status: 503 });
  }
}
