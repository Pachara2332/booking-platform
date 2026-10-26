import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

type ExpiredSlip = { payment_id: string; shop_id: string; slip_path: string };

const SLIP_PATH = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[0-9]+\.(jpg|png|webp|heic)$/i;

export async function cleanupExpiredSlips() {
  const db = supabaseAdmin();
  const { data, error } = await db.rpc("expired_payment_slips");
  if (error?.code === "PGRST202") return 0;
  if (error) throw new Error("Unable to list expired payment slips");
  const slips = ((data ?? []) as ExpiredSlip[]).filter((slip) => {
    const match = SLIP_PATH.exec(slip.slip_path);
    return match?.[1].toLowerCase() === slip.shop_id.toLowerCase() && match[2].toLowerCase() === slip.payment_id.toLowerCase();
  });
  if (!slips.length) return 0;
  const { error: storageError } = await db.storage.from("slips").remove(slips.map((slip) => slip.slip_path));
  if (storageError) throw new Error("Unable to remove expired payment slip files");
  let cleared = 0;
  for (const slip of slips) {
    const { data: didClear, error: clearError } = await db.rpc("clear_expired_payment_slip", { p_payment: slip.payment_id, p_slip_path: slip.slip_path });
    if (clearError) throw new Error("Unable to clear expired payment slip metadata");
    if (didClear) cleared += 1;
  }
  return cleared;
}
