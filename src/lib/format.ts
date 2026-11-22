import type { ShopType } from "./auth";

export function formatTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("th-TH", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

export function formatDate(isoOrDate: string, timeZone: string) {
  const d = isoOrDate.length === 10 ? new Date(`${isoOrDate}T12:00:00Z`) : new Date(isoOrDate);
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: isoOrDate.length === 10 ? "UTC" : timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(d);
}

export const BRAND = { salon: "#db2777", barber: "#1e3a8a", clinic: "#0f766e", food: "#ea580c", event: "#047857" } as const;

export function appointmentLabels(type: ShopType) {
  return type === "clinic" ? { staff: "แพทย์/พนักงาน", service: "หัตถการ/บริการ" } : { staff: "ช่าง", service: "บริการ" };
}

export function brandColor(shop: { type: keyof typeof BRAND; theme?: { brand?: string } | null }) {
  return shop.theme?.brand || BRAND[shop.type];
}

export function contrastWithWhite(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}
