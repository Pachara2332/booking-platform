import type { Metadata } from "next";

export const PLATFORM_LOGO = "/brand/queue-desk-mark.svg";
export const PLATFORM_TOUCH_ICON = "/brand/queue-desk-touch.png";

export function shopBrandMetadata(name: string, logoUrl: string | null): Metadata {
  return { title: `${name} | Queue Desk`, icons: { icon: logoUrl || PLATFORM_LOGO, apple: logoUrl || PLATFORM_TOUCH_ICON } };
}
