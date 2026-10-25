import { NextRequest, NextResponse } from "next/server";
import { cleanupBookingReferencePhotos } from "@/lib/booking/reference-photo-retention";
import { processLineNotifications } from "@/lib/line/outbox";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32 || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const [notifications, cleanedPhotos] = await Promise.all([
      processLineNotifications(),
      cleanupBookingReferencePhotos(),
    ]);
    return NextResponse.json({ ...notifications, cleanedPhotos });
  } catch {
    return NextResponse.json({ error: "worker_failed" }, { status: 503 });
  }
}
