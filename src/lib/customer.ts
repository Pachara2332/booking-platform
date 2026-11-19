import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { serverEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { decodeGuest, encodeGuest } from "@/lib/guest-token";
import { lineCookieName, verifyLineIdToken } from "@/lib/line/id-token";
import { maskedPhone } from "@/lib/phone";

export const GUEST_COOKIE = "guest";
export const CONSENT_VERSION = "2026-11-17";

export async function currentGuestId() {
  const store = await cookies();
  return decodeGuest(store.get(GUEST_COOKIE)?.value, serverEnv().CUSTOMER_SESSION_SECRET);
}

export async function ensureGuestId() {
  const existing = await currentGuestId();
  if (existing) return existing;
  const id = randomUUID();
  const store = await cookies();
  store.set(GUEST_COOKIE, encodeGuest(id, serverEnv().CUSTOMER_SESSION_SECRET), {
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

export async function verifiedLineUserId(shopId: string, channelId: string) {
  const token = (await cookies()).get(lineCookieName(shopId))?.value;
  if (!token) return null;
  try {
    return (await verifyLineIdToken(token, channelId))?.userId ?? null;
  } catch {
    return null;
  }
}

export async function customerIdentity(shopId: string, createGuest: boolean) {
  const { data: shop } = await supabaseAdmin().from("shops").select("liff_channel_id").eq("id", shopId).maybeSingle<{ liff_channel_id: string | null }>();
  if (!shop) return null;
  if (shop.liff_channel_id) {
    const lineUserId = await verifiedLineUserId(shopId, shop.liff_channel_id);
    if (lineUserId) return lineUserId;
  }
  const guest = createGuest ? await ensureGuestId() : await currentGuestId();
  return guest ? lineUserIdFor(guest) : null;
}

export async function findCustomer(shopId: string) {
  const identity = await customerIdentity(shopId, false);
  if (!identity) return null;
  const db = supabaseAdmin();
  const { data: alias } = await db.from("customer_identities").select("customer_id")
    .eq("shop_id", shopId).eq("identity_id", identity).maybeSingle<{ customer_id: string }>();
  let query = db.from("customers").select("id, display_name, phone, phone_verified_at").eq("shop_id", shopId);
  query = alias ? query.eq("id", alias.customer_id) : query.eq("line_user_id", identity);
  const { data } = await query.maybeSingle<{ id: string; display_name: string | null; phone: string | null; phone_verified_at: string | null }>();
  return data;
}

export function rememberContactCookie(shopId: string) {
  return `remember_contact_${shopId}`;
}

export type SavedContact = { name: string; phoneMasked: string; phoneVerified: boolean; canForget: boolean };

export async function savedContactFor(shopId: string): Promise<SavedContact | null> {
  if ((await cookies()).get(rememberContactCookie(shopId))?.value !== "1") return null;
  const [identity, customer] = await Promise.all([customerIdentity(shopId, false), findCustomer(shopId)]);
  if (!identity || !customer?.phone) return null;
  return {
    name: customer.display_name ?? "",
    phoneMasked: maskedPhone(customer.phone),
    phoneVerified: Boolean(customer.phone_verified_at),
    canForget: identity.startsWith("guest:"),
  };
}

export type CustomerDataExport = {
  version: number;
  reference_photos: { object_path: string; uploaded_at: string; booking_code: string | null }[];
  [key: string]: unknown;
};

export async function exportCustomerData(shopId: string) {
  const identity = await customerIdentity(shopId, false);
  if (!identity) return null;
  const { data, error } = await supabaseAdmin().rpc("export_customer_data", { p_shop: shopId, p_identity: identity });
  if (error) throw error;
  return data as CustomerDataExport | null;
}

export async function upsertCustomer(shopId: string, name: string, phone: string) {
  const identity = await customerIdentity(shopId, true);
  if (!identity) return null;
  const { data, error } = await supabaseAdmin().rpc("upsert_customer", {
    p_shop: shopId,
    p_line_user_id: identity,
    p_name: name,
    p_phone: phone,
    p_consent_version: CONSENT_VERSION,
  });
  if (error) throw error;
  return data as string;
}
