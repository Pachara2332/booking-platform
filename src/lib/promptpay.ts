import QRCode from "qrcode";

function tlv(id: string, value: string) {
  return id + String(value.length).padStart(2, "0") + value;
}

export function crc16(input: string) {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

export function promptPayPayload(target: string, amountSatang: number) {
  const digits = target.replace(/\D/g, "");
  let account: string;
  if (digits.length === 10 && digits.startsWith("0")) account = tlv("01", "0066" + digits.slice(1));
  else if (digits.length === 13) account = tlv("02", digits);
  else throw new RangeError("promptpay id must be a 10-digit phone or 13-digit id");
  if (!Number.isInteger(amountSatang) || amountSatang <= 0) throw new RangeError("amount must be positive satang");
  const body =
    tlv("00", "01") +
    tlv("01", "12") +
    tlv("29", tlv("00", "A000000677010111") + account) +
    tlv("53", "764") +
    tlv("54", (amountSatang / 100).toFixed(2)) +
    tlv("58", "TH") +
    "6304";
  return body + crc16(body).toString(16).toUpperCase().padStart(4, "0");
}

export function promptPayQrSvg(target: string, amountSatang: number) {
  return QRCode.toString(promptPayPayload(target, amountSatang), { type: "svg", margin: 1, errorCorrectionLevel: "H" });
}
