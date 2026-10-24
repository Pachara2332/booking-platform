import { NextRequest, NextResponse } from "next/server";
import { processLineNotifications } from "@/lib/line/outbox";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32 || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await processLineNotifications());
  } catch {
    return NextResponse.json({ error: "worker_failed" }, { status: 503 });
  }
}
