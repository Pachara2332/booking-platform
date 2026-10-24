import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { decodeGuest, encodeGuest } from "@/lib/guest-token";

const COOKIE = "guest";
export const CONSENT_VERSION = "2026-10-24";

export async function currentGuestId() {
  const store = await cookies();
  return decodeGuest(store.get(COOKIE)?.value, serverEnv().CUSTOMER_SESSION_SECRET);
}

export async function ensureGuestId() {
  const existing = await currentGuestId();
  if (existing) return existing;
  const id = randomUUID();
  const store = await cookies();
  store.set(COOKIE, encodeGuest(id, serverEnv().CUSTOMER_SESSION_SECRET), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return id;
}

export function lineUserIdFor(guestId: string) {
  return `guest:${guestId}`;
}

export async function findCustomer(shopId: string) {
  const guest = await currentGuestId();
  if (!guest) return null;
  const { data } = await supabaseAdmin()
    .from("customers")
    .select("id, display_name, phone")
    .eq("shop_id", shopId)
    .eq("line_user_id", lineUserIdFor(guest))
    .maybeSingle<{ id: string; display_name: string | null; phone: string | null }>();
  return data;
}

export async function upsertCustomer(shopId: string, name: string, phone: string) {
  const guest = await ensureGuestId();
  const { data, error } = await supabaseAdmin().rpc("upsert_customer", {
    p_shop: shopId,
    p_line_user_id: lineUserIdFor(guest),
    p_name: name,
    p_phone: phone,
    p_consent_version: CONSENT_VERSION,
  });
  if (error) throw error;
  return data as string;
}
