export type SlipData = {
  transRef: string;
  amountSatang: number;
  receiverAccount: string;
  transferredAt: Date;
};

export type SlipContext = { shopId: string; expectedSatang: number; receiverAccount: string; fileName: string };

export type SlipProvider = {
  name: string;
  read(image: Uint8Array, ctx: SlipContext): Promise<SlipData | { error: string }>;
};

export type SlipExpectation = {
  amountSatang: number;
  receiverAccount: string;
  notBefore: Date;
};

export type SlipReason = "unreadable" | "amount_mismatch" | "wrong_receiver" | "receiver_unverified" | "too_old" | "duplicate_slip";

export type SlipCheck = { ok: true; slip: SlipData } | { ok: false; reason: SlipReason; slip?: SlipData; detail?: string };

function digits(s: string) {
  return s.replace(/\D/g, "");
}

const MIN_VISIBLE_DIGITS = 4;
const MIN_AUTO_VERIFY_DIGITS = 7;

export function receiverMatches(slipAccount: string, expected: string) {
  const want = digits(expected);
  const shown = slipAccount.toLowerCase().replace(/\*/g, "x").replace(/[^0-9x]/g, "");
  if (!want || digits(shown).length < MIN_VISIBLE_DIGITS) return false;
  const candidates = want.length === 10 && want.startsWith("0") ? [want, "66" + want.slice(1)] : [want];
  return candidates.some((candidate) => candidate.length === shown.length && [...shown].every((char, index) => char === "x" || char === candidate[index]));
}

export function receiverStatus(slipAccount: string, expected: string): "match" | "mismatch" | "unverified" {
  const visible = digits(slipAccount).length;
  if (visible < MIN_VISIBLE_DIGITS) return "unverified";
  if (!receiverMatches(slipAccount, expected)) return "mismatch";
  return visible >= MIN_AUTO_VERIFY_DIGITS ? "match" : "unverified";
}

export function checkSlip(result: SlipData | { error: string }, expected: SlipExpectation): SlipCheck {
  if ("error" in result) return { ok: false, reason: result.error === "wrong_receiver" || result.error === "duplicate_slip" ? result.error : "unreadable", detail: result.error };
  if (result.amountSatang < expected.amountSatang) return { ok: false, reason: "amount_mismatch", slip: result };
  if (result.transferredAt < expected.notBefore) return { ok: false, reason: "too_old", slip: result };
  const receiver = receiverStatus(result.receiverAccount, expected.receiverAccount);
  if (receiver === "mismatch") return { ok: false, reason: "wrong_receiver", slip: result };
  if (receiver === "unverified") return { ok: false, reason: "receiver_unverified", slip: result };
  return { ok: true, slip: result };
}

export const SLIP_REASON_TEXT: Record<SlipReason, string> = {
  unreadable: "อ่านสลิปไม่ได้ ลองถ่ายให้ชัดหรือใช้ภาพสลิปจากแอปธนาคาร",
  amount_mismatch: "ยอดในสลิปไม่ตรงกับยอดที่ต้องโอน",
  wrong_receiver: "บัญชีผู้รับไม่ใช่บัญชีของร้าน",
  receiver_unverified: "ส่งสลิปให้ร้านตรวจบัญชีผู้รับแล้ว",
  too_old: "สลิปนี้โอนก่อนเริ่มชำระรายการนี้",
  duplicate_slip: "สลิปนี้ถูกใช้ไปแล้ว",
};
