import "server-only";
import { serverEnv } from "@/lib/env";
import { bahtToSatang } from "@/lib/money";
import type { SlipData, SlipProvider } from "./index";

const ENDPOINT = "https://api.slipok.com/api/line/apikey/";
const TIMEOUT_MS = 15_000;

const ERRORS: Record<number, string> = {
  1000: "unreadable",
  1001: "provider_unavailable",
  1002: "provider_unavailable",
  1003: "provider_unavailable",
  1004: "provider_unavailable",
  1005: "unsupported_image",
  1006: "unreadable",
  1007: "unreadable",
  1008: "unreadable",
  1009: "provider_failed",
  1010: "provider_failed",
  1011: "unreadable",
  1012: "duplicate_slip",
  1013: "unreadable",
  1014: "wrong_receiver",
  1015: "provider_unavailable",
};

type Party = { proxy?: { type?: string | null; value?: string | null } | null };

type SlipOkData = {
  success?: boolean;
  transRef?: string;
  transDate?: string;
  transTime?: string;
  transTimestamp?: string;
  amount?: number;
  receiver?: Party;
};

type SlipOkBody = { success?: boolean; code?: number; data?: SlipOkData };

function imageType(image: Uint8Array) {
  const ascii = (start: number, end: number) => String.fromCharCode(...image.subarray(start, end));
  if (image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff) return "image/jpeg";
  if (ascii(1, 4) === "PNG" && image[0] === 0x89) return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

function transferredAt(data: SlipOkData) {
  if (data.transTimestamp && !Number.isNaN(Date.parse(data.transTimestamp))) return new Date(data.transTimestamp);
  const match = `${data.transDate ?? ""} ${data.transTime ?? ""}`.match(/^(\d{4})(\d{2})(\d{2}) (\d{2}:\d{2}:\d{2})$/);
  return match ? new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}+07:00`) : null;
}

function receiverProxy(receiver: Party | undefined) {
  const type = receiver?.proxy?.type;
  const value = (receiver?.proxy?.value ?? "").replace(/[^0-9xX*]/g, "");
  if (type === "NATID") return value;
  if (type === "MSISDN") return value.length > 10 ? `x${value.slice(-9)}` : value;
  return "";
}

export function parseSlipOk(data: SlipOkData | undefined): SlipData | null {
  const at = data && transferredAt(data);
  if (!data || !at || typeof data.transRef !== "string" || !data.transRef.trim()) return null;
  if (typeof data.amount !== "number" || !Number.isFinite(data.amount) || data.amount <= 0) return null;
  return { transRef: data.transRef.trim(), amountSatang: bahtToSatang(data.amount), receiverAccount: receiverProxy(data.receiver), transferredAt: at };
}

export const slipok: SlipProvider = {
  name: "slipok",
  async read(image) {
    const { SLIPOK_API_KEY, SLIPOK_BRANCH_ID } = serverEnv();
    if (!SLIPOK_API_KEY || !SLIPOK_BRANCH_ID) return { error: "provider_unavailable" };
    const type = imageType(image);
    if (!type) return { error: "unsupported_image" };
    const form = new FormData();
    form.append("files", new Blob([image.slice()], { type }), `slip.${type.slice(6)}`);
    let status: number;
    let body: SlipOkBody | null;
    try {
      const res = await fetch(ENDPOINT + encodeURIComponent(SLIPOK_BRANCH_ID), {
        method: "POST",
        headers: { "x-authorization": SLIPOK_API_KEY },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = res.status;
      body = await res.json();
    } catch {
      return { error: "provider_failed" };
    }
    if (status >= 500 || !body) return { error: "provider_failed" };
    if (body.success !== true || body.data?.success === false) return { error: ERRORS[Number(body.code)] ?? "provider_failed" };
    return parseSlipOk(body.data) ?? { error: "provider_failed" };
  },
};
