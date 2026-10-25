import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";

const LIMITS = {
  book: [10, 600],
  order: [10, 600],
  change: [20, 600],
  slots: [300, 600],
  "login-ip": [30, 900],
  "login-verify": [10, 900],
  "phone-otp-send-ip": [5, 900],
  "phone-otp-send-phone": [3, 900],
  "phone-otp-verify-ip": [10, 900],
  "phone-otp-verify-phone": [10, 900],
  "customer-export-ip": [3, 900],
} as const;

export type LimitedAction = keyof typeof LIMITS;

export function hashed(value: string) {
  return createHash("sha256").update(`${serverEnv().CUSTOMER_SESSION_SECRET}:${value}`).digest("base64url").slice(0, 24);
}

export async function ipHash() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  return hashed(ip);
}

export async function allow(action: LimitedAction, subject?: string) {
  const [max, windowSec] = LIMITS[action];
  const key = `${action}:${subject ?? (await ipHash())}`;
  const { data, error } = await supabaseAdmin().rpc("hit_rate_limit", { p_key: key, p_window_sec: windowSec, p_max: max });
  if (error) {
    console.error("rate limit check failed", error.message);
    return false;
  }
  return data === true;
}

export const RATE_LIMITED = "ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่";
