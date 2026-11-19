import type { ShopType } from "@/lib/auth";

export type ShopCardShop = {
  slug: string;
  name: string;
  type: ShopType;
  address: string | null;
  phone: string | null;
  contact_name: string | null;
  latitude: number | null;
  longitude: number | null;
  logoUrl: string | null;
};
export type ShopCardItem = { name: string; price_satang: number; duration_min?: number; detail?: string };
export type ShopCardHours = { weekday: number; opens: string; closes: string; is_24_hours: boolean };

function text(value: string, options: Record<string, unknown> = {}) {
  return { type: "text", text: value.slice(0, 2000), wrap: true, ...options };
}

export function buildShopCard(kind: "services" | "contact", shop: ShopCardShop, items: ShopCardItem[], hours: ShopCardHours[], shopUrl: string) {
  const contents: Record<string, unknown>[] = [text(shop.name, { weight: "bold", size: "xl" })];
  if (kind === "services") {
    contents.push(text(shop.type === "food" ? "เมนูร้าน" : shop.type === "event" ? "งานที่จะมาถึง" : "บริการของร้าน", { weight: "bold", margin: "lg" }));
    for (const item of items.slice(0, 8)) {
      const price = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 }).format(item.price_satang / 100);
      contents.push(text(item.detail ? `${item.name} · ${item.detail}` : `${item.name} · ฿${price}${item.duration_min ? ` · ${item.duration_min} นาที` : ""}`, { size: "sm", margin: "sm" }));
    }
    if (!items.length) contents.push(text("ยังไม่มีรายการที่เปิดให้บริการ", { size: "sm", margin: "sm" }));
    if (shop.type !== "event") {
      contents.push(text("เวลาเปิดประจำสัปดาห์", { weight: "bold", margin: "lg" }));
      const days = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
      contents.push(text(days.map((day, index) => {
        const hour = hours.find((item) => item.weekday === index);
        return `${day} ${!hour ? "หยุด" : hour.is_24_hours ? "24 ชม." : `${hour.opens.slice(0, 5)}–${hour.closes.slice(0, 5)}`}`;
      }).join("\n"), { size: "sm", margin: "sm" }));
    }
    if (shop.address) contents.push(text(`ที่อยู่: ${shop.address}`, { size: "sm", margin: "md" }));
  } else {
    contents.push(text("ติดต่อร้าน", { weight: "bold", margin: "lg" }));
    if (shop.contact_name) contents.push(text(`ผู้ติดต่อ: ${shop.contact_name}`, { size: "sm", margin: "sm" }));
    if (shop.phone) contents.push(text(`โทร: ${shop.phone}`, { size: "sm", margin: "sm" }));
    if (shop.address) contents.push(text(`ที่อยู่: ${shop.address}`, { size: "sm", margin: "sm" }));
    if (!shop.contact_name && !shop.phone && !shop.address) contents.push(text("ร้านยังไม่ได้ระบุข้อมูลติดต่อ", { size: "sm", margin: "sm" }));
  }
  const buttons: Record<string, unknown>[] = [{ type: "button", action: { type: "uri", label: kind === "services" ? "ดูรายการและจอง" : "ดูหน้าร้าน", uri: shopUrl }, style: "primary" }];
  if (shop.latitude !== null && shop.longitude !== null) {
    const query = encodeURIComponent(`${shop.latitude},${shop.longitude}`);
    buttons.push({ type: "button", action: { type: "uri", label: "เปิด Google Maps", uri: `https://www.google.com/maps/search/?api=1&query=${query}` } });
    buttons.push({ type: "button", action: { type: "uri", label: "เปิด Apple Maps", uri: `https://maps.apple.com/?ll=${query}&q=${encodeURIComponent(shop.name)}` } });
  }
  return {
    type: "flex", altText: `${shop.name} · ${kind === "services" ? "บริการ" : "ติดต่อร้าน"}`.slice(0, 400),
    contents: { type: "bubble", ...(shop.logoUrl ? { hero: { type: "image", url: shop.logoUrl, size: "full", aspectRatio: "2:1", aspectMode: "fit" } } : {}), body: { type: "box", layout: "vertical", contents }, footer: { type: "box", layout: "vertical", spacing: "sm", contents: buttons } },
  };
}
