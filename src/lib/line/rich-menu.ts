import { z } from "zod";

const buttonSchema = z.object({
  label: z.string().trim().min(1).max(20),
  action: z.discriminatedUnion("type", [
    z.object({ type: z.literal("booking") }),
    z.object({ type: z.literal("appointments") }),
    z.object({
      type: z.literal("url"),
      url: z.string().url().max(2048).refine((value) => {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password;
      }),
    }),
  ]),
});

const configSchema = z.object({ buttons: z.array(buttonSchema).length(6) });

export type RichMenuConfig = z.infer<typeof configSchema>;

export function validateRichMenuConfig(input: unknown, slug: string, appBaseUrl: string, operationId?: string) {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) throw new Error("Invalid shop slug");
  if (operationId && !/^[0-9a-f-]{36}$/i.test(operationId)) throw new Error("Invalid operation ID");
  const base = new URL(appBaseUrl);
  const localBase = base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname);
  if ((base.protocol !== "https:" && !localBase) || base.username || base.password || base.pathname !== "/" || base.search || base.hash) {
    throw new Error("Invalid application base URL");
  }
  const config = configSchema.parse(input);
  const areas = config.buttons.map((button, index) => {
    const row = Math.floor(index / 2);
    const col = index % 2;
    const uri = button.action.type === "booking"
      ? new URL(`/s/${slug}`, base).toString()
      : button.action.type === "appointments"
        ? new URL(`/s/${slug}/me`, base).toString()
        : button.action.url;
    return {
      bounds: { x: col * 1250, y: 132 + row * 518, width: 1250, height: 518 },
      action: { type: "uri" as const, label: button.label, uri },
    };
  });
  return {
    size: { width: 2500, height: 1686 },
    selected: true,
    name: operationId ? `booking-${slug}-${operationId}` : `booking-${slug}`,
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
  if (view.getUint32(16) !== 2500 || view.getUint32(20) !== 1686) throw new Error("Rich Menu image must be 2500 by 1686 pixels");
  return true;
}
