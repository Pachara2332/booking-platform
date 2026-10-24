import "server-only";
import { z } from "zod";

const verification = z.object({
  success: z.literal(true),
  data: z.object({
    isDuplicate: z.boolean(),
    matchedAccount: z.object({ bankNumber: z.string() }).nullable(),
    amountInSlip: z.number().finite().nonnegative(),
    rawSlip: z.object({ transRef: z.string().min(1), date: z.string().min(1) }),
  }),
});

const mime: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export async function verifyEasySlipSettings(token: string, bankNumber: string, fetcher: typeof fetch = fetch) {
  try {
    const response = await fetcher("https://api.easyslip.com/v2/bank-accounts?limit=100", {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return false;
    const parsed = z.object({ success: z.literal(true), data: z.object({ total: z.number(), items: z.array(z.object({ bankNumber: z.string() })) }) }).safeParse(await response.json());
    return parsed.success && parsed.data.data.total === 1 && parsed.data.data.items.length === 1
      && parsed.data.data.items[0].bankNumber.replace(/\D/g, "") === bankNumber;
  } catch {
    return false;
  }
}

export async function readEasySlip(image: Uint8Array, fileName: string, token: string, bankNumber: string, promptpayId: string, fetcher: typeof fetch = fetch) {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  const contentType = mime[extension];
  if (!contentType) return { error: "unsupported_image" };
  const form = new FormData();
  form.set("image", new Blob([new Uint8Array(image)], { type: contentType }), fileName);
  form.set("matchAccount", "true");
  form.set("checkDuplicate", "true");
  try {
    const response = await fetcher("https://api.easyslip.com/v2/verify/bank", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return { error: response.status === 404 ? "unreadable" : "provider_unavailable" };
    const parsed = verification.safeParse(await response.json());
    if (!parsed.success) return { error: "provider_unavailable" };
    const data = parsed.data.data;
    if (data.isDuplicate) return { error: "duplicate_slip" };
    if (!data.matchedAccount || data.matchedAccount.bankNumber.replace(/\D/g, "") !== bankNumber.replace(/\D/g, "")) return { error: "wrong_receiver" };
    const exactSatang = data.amountInSlip * 100;
    const amountSatang = Math.round(exactSatang);
    const transferredAt = new Date(data.rawSlip.date);
    if (!Number.isSafeInteger(amountSatang) || Math.abs(exactSatang - amountSatang) > 0.000001 || Number.isNaN(transferredAt.getTime())) {
      return { error: "provider_unavailable" };
    }
    return { transRef: data.rawSlip.transRef, amountSatang, receiverAccount: promptpayId, transferredAt };
  } catch {
    return { error: "provider_unavailable" };
  }
}
