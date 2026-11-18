import "server-only";
import QRCode from "qrcode";

export const TICKET_CODE = /^[0-9A-F]{10}$/;

export function ticketCheckInUrl(slug: string, code: string) {
  const base = process.env.APP_BASE_URL;
  if (!base) return code;
  const url = new URL(`/dashboard/${encodeURIComponent(slug)}/check-in`, base);
  url.searchParams.set("code", code);
  return url.toString();
}

export function ticketQrDataUrl(slug: string, code: string) {
  return QRCode.toDataURL(ticketCheckInUrl(slug, code), { margin: 1, width: 360, errorCorrectionLevel: "M" });
}
