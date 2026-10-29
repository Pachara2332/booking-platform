import type { Metadata } from "next";

export const PLATFORM_LOGO = "/brand/queue-desk.png";

export function shopBrandMetadata(name: string, logoUrl: string | null): Metadata {
  const icon = logoUrl || PLATFORM_LOGO;
  return { title: `${name} | Queue Desk`, icons: { icon, apple: icon } };
}
