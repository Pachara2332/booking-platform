export type SlipClaim = { amount: string; reference: string };

function amountText(value: string | undefined) {
  if (!value) return "";
  const cleaned = value.replace(/[^\d.]/g, "");
  const match = cleaned.match(/^\d+(?:\.\d{1,2})?/);
  if (!match) return "";
  const [whole, fraction = ""] = match[0].split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

function tlvValues(value: string) {
  const entries: { tag: string; value: string }[] = [];
  let offset = 0;
  while (offset + 4 <= value.length) {
    const tag = value.slice(offset, offset + 2);
    const lengthText = value.slice(offset + 2, offset + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lengthText)) break;
    const length = Number(lengthText);
    const start = offset + 4;
    const end = start + length;
    if (end > value.length) break;
    entries.push({ tag, value: value.slice(start, end) });
    offset = end;
  }
  return entries;
}

function findQrCandidates(value: string) {
  const entries = tlvValues(value);
  const amount = entries.find((entry) => entry.tag === "54")?.value;
  const nested = entries.filter((entry) => entry.tag === "62" || entry.tag === "64").flatMap((entry) => tlvValues(entry.value));
  const reference = nested.find((entry) => entry.tag === "05")?.value;
  return { amount: amountText(amount), reference: reference?.trim() ?? "" };
}

function findOcrCandidates(value: string) {
  const amountMatch = value.match(/(?:amount|total|paid|ยอด(?:เงิน)?|จำนวนเงิน|บาท|thb)\s*[:=]?\s*[฿$]?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const referenceMatch = value.match(/(?:ref(?:erence)?|transaction(?:\s*(?:id|no|number))?|เลข(?:ที่)?รายการ|เลขอ้างอิง)\s*[:#=-]?\s*([A-Z0-9][A-Z0-9-]{3,63})/i);
  return { amount: amountText(amountMatch?.[1]), reference: referenceMatch?.[1] ?? "" };
}

export function parseSlipClaim(qrText: string, ocrText: string): SlipClaim {
  const qr = findQrCandidates(qrText);
  const ocr = findOcrCandidates(ocrText);
  return { amount: qr.amount || ocr.amount, reference: qr.reference || ocr.reference };
}
