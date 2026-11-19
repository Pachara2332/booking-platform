import type { ShopCardHours, ShopCardItem, ShopCardShop } from "@/lib/line/shop-cards";

export const MESSENGER_PAYLOADS = { start: "GET_STARTED", services: "SERVICES", contact: "CONTACT" } as const;

export function messengerCardKind(payload: string | null, text: string | null): "services" | "contact" | null {
  if (payload === MESSENGER_PAYLOADS.services || payload === MESSENGER_PAYLOADS.start || text === "ดูบริการ") return "services";
  if (payload === MESSENGER_PAYLOADS.contact || text === "ติดต่อร้าน") return "contact";
  return null;
}

export function buildMessengerShopCard(kind: "services" | "contact", shop: ShopCardShop, items: ShopCardItem[], hours: ShopCardHours[], shopUrl: string) {
  const lines = [shop.name, ""];
  if (kind === "services") {
    lines.push(shop.type === "food" ? "เมนูร้าน" : shop.type === "event" ? "งานที่จะมาถึง" : "บริการของร้าน");
    const price = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 });
    for (const item of items.slice(0, 8)) lines.push(item.detail ? `• ${item.name} · ${item.detail}` : `• ${item.name} ฿${price.format(item.price_satang / 100)}${item.duration_min ? ` · ${item.duration_min} นาที` : ""}`);
    if (!items.length) lines.push("ยังไม่มีรายการที่เปิดให้บริการ");
    const days = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
    if (shop.type !== "event") lines.push("", "เวลาเปิด", days.map((day, index) => {
      const hour = hours.find((item) => item.weekday === index);
      return `${day} ${!hour ? "หยุด" : hour.is_24_hours ? "24 ชม." : `${hour.opens.slice(0, 5)}–${hour.closes.slice(0, 5)}`}`;
    }).join(" · "));
  } else {
    lines.push("ติดต่อร้าน");
    if (shop.contact_name) lines.push(`ผู้ติดต่อ: ${shop.contact_name}`);
    if (shop.phone) lines.push(`โทร: ${shop.phone}`);
    if (!shop.contact_name && !shop.phone && !shop.address) lines.push("ร้านยังไม่ได้ระบุข้อมูลติดต่อ");
  }
  if (shop.address) lines.push(`ที่อยู่: ${shop.address}`);
  const text = lines.join("\n");
  const buttons: Record<string, string>[] = [{ type: "web_url", url: shopUrl, title: kind === "services" ? "ดูรายการและจอง" : "ดูหน้าร้าน" }];
  if (shop.latitude !== null && shop.longitude !== null) {
    const query = encodeURIComponent(`${shop.latitude},${shop.longitude}`);
    buttons.push({ type: "web_url", url: `https://www.google.com/maps/search/?api=1&query=${query}`, title: "เปิด Google Maps" });
    buttons.push({ type: "web_url", url: `https://maps.apple.com/?ll=${query}&q=${encodeURIComponent(shop.name)}`, title: "เปิด Apple Maps" });
  }
  return {
    attachment: {
      type: "template",
      payload: { template_type: "button", text: text.length > 640 ? `${text.slice(0, 639)}…` : text, buttons },
    },
  };
}
