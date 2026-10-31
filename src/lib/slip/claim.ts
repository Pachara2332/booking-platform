export type SlipClaim = { amount: string; reference: string };

function amountText(value: string | undefined) {
  if (!value) return "";
  const cleaned = value.replace(/[^\d.]/g, "");
  const match = cleaned.match(/^\d+(?:\.\d{1,2})?/);
  if (!match) return "";
  const [whole, fraction = ""] = match[0].split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

function normalizeOcrLine(value: string) {
  return value.replace(/([\u0E00-\u0E7F])\s+(?=[\u0E00-\u0E7F])/g, "$1");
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
  const bankSlipFields = entries.filter((entry) => entry.tag === "00").flatMap((entry) => tlvValues(entry.value));
  const reference = nested.find((entry) => entry.tag === "05")?.value ?? bankSlipFields.find((entry) => entry.tag === "02")?.value;
  return { amount: amountText(amount), reference: reference?.trim() ?? "" };
}

function findOcrCandidates(value: string) {
  const lines = value.split(/\r?\n/).map(normalizeOcrLine);
  const text = lines.join("\n");
  const labeledAmount = text.match(/(?:amount|total|paid|ยอด(?:เงิน)?|จำนวนเงิน|จำนวน|thb)\s*[:=]?\s*[฿$]?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const bahtAmount = text.match(/([\d,]+(?:\.\d{1,2})?)\s*บาท/i);
  const referenceLabel = /(?:ref(?:erence)?|transaction(?:\s*(?:id|no|number))?|เลข(?:ที่)?รายการ|เลขอ้างอิง)\s*[:#=-]?\s*/i;
  let reference = "";
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(referenceLabel);
    if (!match) continue;
    for (const line of lines.slice(index, index + 3)) {
      const valueAfterLabel = line === lines[index] ? line.slice(match.index! + match[0].length) : line;
      const candidate = valueAfterLabel.replace(/\s/g, "").replace(/[^A-Z0-9-]/gi, "");
      if (candidate.length >= 8) {
        reference = candidate.slice(0, 64);
        break;
      }
    }
    if (reference) break;
  }
  return { amount: amountText(labeledAmount?.[1] ?? bahtAmount?.[1]), reference };
}

export function parseSlipClaim(qrText: string, ocrText: string): SlipClaim {
  const qr = findQrCandidates(qrText);
  const ocr = findOcrCandidates(ocrText);
  return { amount: qr.amount || ocr.amount, reference: qr.reference || ocr.reference };
}
