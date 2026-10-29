import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { buildShopCard, type ShopCardShop } from "./shop-cards";

type ShopRow = Omit<ShopCardShop, "logoUrl"> & { id: string; logo_path: string | null };

export class LineReplyError extends Error {
  constructor(readonly status: number) { super(`LINE reply failed (${status})`); }
}

export async function replyShopCard(shopId: string, replyToken: string, kind: "services" | "contact") {
  const db = supabaseAdmin();
  const { data: shop, error: shopError } = await db.from("shops")
    .select("id, slug, name, type, address, phone, contact_name, latitude, longitude, logo_path")
    .eq("id", shopId).eq("active", true).maybeSingle<ShopRow>();
  if (shopError || !shop) throw new Error("shop unavailable");
  const [itemsResult, hoursResult, tokenResult] = await Promise.all([
    kind === "services" ? (shop.type === "food"
      ? db.from("menu_items").select("name, price_satang").eq("shop_id", shopId).eq("active", true).eq("sold_out", false).order("sort").limit(8)
      : db.from("services").select("name, price_satang, duration_min").eq("shop_id", shopId).eq("active", true).order("sort").limit(8)) : Promise.resolve({ data: [], error: null }),
    kind === "services" ? db.from("opening_hours").select("weekday, opens, closes, is_24_hours").eq("shop_id", shopId) : Promise.resolve({ data: [], error: null }),
    db.rpc("line_delivery_token", { p_shop: shopId }),
  ]);
  if (itemsResult.error || hoursResult.error || tokenResult.error || typeof tokenResult.data !== "string" || !tokenResult.data) throw new Error("shop card unavailable");
  const base = process.env.APP_BASE_URL;
  if (!base) throw new Error("application URL unavailable");
  const shopUrl = new URL(`/s/${encodeURIComponent(shop.slug)}`, base);
  if (shopUrl.protocol !== "https:") throw new Error("application URL must use HTTPS");
  const logoUrl = shop.logo_path ? new URL(`/api/line/shop-logo/${encodeURIComponent(shop.slug)}`, base).toString() : null;
  const message = buildShopCard(kind, { ...shop, logoUrl }, itemsResult.data ?? [], hoursResult.data ?? [], shopUrl.toString());
  const messages: unknown[] = [message];
  if (kind === "contact" && shop.latitude !== null && shop.longitude !== null) {
    messages.push({ type: "location", title: shop.name.slice(0, 100), address: (shop.address || "ตำแหน่งร้าน").slice(0, 100), latitude: shop.latitude, longitude: shop.longitude });
  }
  const response = await fetch("https://api.line.me/v2/bot/message/reply", {
    method: "POST",
    headers: { Authorization: `Bearer ${tokenResult.data}`, "Content-Type": "application/json" },
    body: JSON.stringify({ replyToken, messages }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new LineReplyError(response.status);
}
