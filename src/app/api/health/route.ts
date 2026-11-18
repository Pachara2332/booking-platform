import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  const db = supabaseAdmin();
  const [{ error }, { count, error: outboxError }] = await Promise.all([
    db.from("shops").select("id", { head: true, count: "exact" }).limit(1),
    db.from("notifications_outbox").select("id", { head: true, count: "exact" }).eq("status", "pending").lt("next_attempt_at", new Date(Date.now() - 15 * 60_000).toISOString()),
  ]);
  const database = !error;
  const worker = !outboxError && (count ?? 0) === 0;
  return NextResponse.json({ ok: database && worker, database, worker }, { status: database && worker ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
