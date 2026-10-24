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

export type SlipReason = "unreadable" | "amount_mismatch" | "wrong_receiver" | "too_old" | "duplicate_slip";

export type SlipCheck = { ok: true; slip: SlipData } | { ok: false; reason: SlipReason; slip?: SlipData; detail?: string };

function digits(s: string) {
  return s.replace(/\D/g, "");
}

function receiverMatches(slipAccount: string, expected: string) {
  const a = digits(slipAccount);
  const b = digits(expected);
  if (!a || !b) return false;
  const local = b.length === 10 && b.startsWith("0") ? b.slice(1) : b;
  return a === b || (b.length === 10 && b.startsWith("0") && a === "66" + local);
}

export function checkSlip(result: SlipData | { error: string }, expected: SlipExpectation): SlipCheck {
  if ("error" in result) return { ok: false, reason: result.error === "wrong_receiver" || result.error === "duplicate_slip" ? result.error : "unreadable", detail: result.error };
  if (result.amountSatang < expected.amountSatang) return { ok: false, reason: "amount_mismatch", slip: result };
  if (!receiverMatches(result.receiverAccount, expected.receiverAccount)) return { ok: false, reason: "wrong_receiver", slip: result };
  if (result.transferredAt < expected.notBefore) return { ok: false, reason: "too_old", slip: result };
  return { ok: true, slip: result };
}

export const SLIP_REASON_TEXT: Record<SlipReason, string> = {
  unreadable: "อ่านสลิปไม่ได้ ลองถ่ายให้ชัดหรือใช้ภาพสลิปจากแอปธนาคาร",
  amount_mismatch: "ยอดในสลิปไม่ตรงกับยอดที่ต้องโอน",
  wrong_receiver: "บัญชีผู้รับไม่ใช่บัญชีของร้าน",
  too_old: "สลิปนี้โอนก่อนเริ่มชำระรายการนี้",
  duplicate_slip: "สลิปนี้ถูกใช้ไปแล้ว",
};
