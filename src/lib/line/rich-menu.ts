import { z } from "zod";
import type { ShopType } from "@/lib/auth";

const buttonSchema = z.object({
  label: z.string().trim().min(1).max(20),
  action: z.discriminatedUnion("type", [
    z.object({ type: z.literal("booking") }),
    z.object({ type: z.literal("browse") }),
    z.object({ type: z.literal("contact") }),
  ]),
});

const configSchema = z.object({ buttons: z.array(buttonSchema).length(3) });

export type RichMenuConfig = z.infer<typeof configSchema>;

const LABELS: Record<ShopType, [string, string, string]> = {
  salon: ["จองบริการ", "ดูบริการ", "ติดต่อร้าน"],
  barber: ["จองบริการ", "ดูบริการ", "ติดต่อร้าน"],
  clinic: ["จองบริการ", "ดูบริการ", "ติดต่อร้าน"],
  food: ["เมนูร้าน", "จองบริการ", "ติดต่อร้าน"],
  event: ["งานที่จะมาถึง", "จองโต๊ะ", "ติดต่อร้าน"],
};

export const RICH_MENU_WIDTH = 2500;
export const RICH_MENU_HEIGHT = 843;

export function richMenuConfig(type: ShopType): RichMenuConfig {
  const [first, second, contact] = LABELS[type];
  const secondAction = type === "food" || type === "event" ? "booking" : "browse";
  return {
    buttons: [
      { label: first, action: { type: "booking" } },
      { label: second, action: { type: secondAction } },
      { label: contact, action: { type: "contact" } },
    ],
  };
}

export function validateRichMenuConfig(input: unknown, shop: { slug: string; phone: string | null }, appBaseUrl: string, operationId?: string) {
  if (!/^[a-z0-9-]{1,80}$/.test(shop.slug)) throw new Error("Invalid shop slug");
  if (operationId && !/^[0-9a-f-]{36}$/i.test(operationId)) throw new Error("Invalid operation ID");
  const base = new URL(appBaseUrl);
  const localBase = base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname);
  if ((base.protocol !== "https:" && !localBase) || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
    throw new Error("Invalid application base URL");
  }
  const config = configSchema.parse(input);
  const shopUrl = new URL(`/s/${shop.slug}`, base).toString();
  const areas = config.buttons.map((button, index) => {
    const x = Math.round(index * RICH_MENU_WIDTH / 3);
    const width = Math.round((index + 1) * RICH_MENU_WIDTH / 3) - x;
    return {
      bounds: { x, y: 0, width, height: RICH_MENU_HEIGHT },
      action: button.action.type === "booking"
        ? { type: "uri" as const, label: button.label, uri: shopUrl }
        : { type: "message" as const, label: button.label, text: button.action.type === "contact" ? "ติดต่อร้าน" : "ดูบริการ" },
    };
  });
  return {
    size: { width: RICH_MENU_WIDTH, height: RICH_MENU_HEIGHT },
    selected: true,
    name: operationId ? `booking-${shop.slug}-${operationId}` : `booking-${shop.slug}`,
    chatBarText: "เมนูร้าน",
    areas,
  };
}

export function validateRichMenuPng(bytes: Uint8Array) {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  const isPng = signature.every((value, index) => bytes[index] === value);
  if (bytes.byteLength > 1_048_576 || bytes.byteLength < 24 || !isPng || String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") {
    throw new Error("Rich Menu image must be a PNG smaller than 1 MiB");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(16) !== RICH_MENU_WIDTH || view.getUint32(20) !== RICH_MENU_HEIGHT) throw new Error("Rich Menu image must be 2500 by 843 pixels");
  return true;
}
