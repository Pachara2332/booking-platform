import { describe, expect, it } from "vitest";
import { parseSlipClaim } from "./claim";

describe("slip claim reader", () => {
  it("extracts amount and reference from PromptPay TLV fields", () => {
    expect(parseSlipClaim("0002015406100.0062120508ABC12345", "")).toEqual({ amount: "100.00", reference: "ABC12345" });
  });

  it("extracts the transaction reference from a bank slip QR payload", () => {
    expect(parseSlipClaim("00410006ABCDEF0103FOO0220123456789012BPP543215102TH9104ABCD", "")).toEqual({ amount: "", reference: "123456789012BPP54321" });
  });

  it("extracts editable claim candidates from OCR text", () => {
    expect(parseSlipClaim("", "Amount: ฿1,250.50 Ref: TX-20261026-A123")).toEqual({ amount: "1250.50", reference: "TX-20261026-A123" });
  });

  it("extracts amount and reference when Thai slip labels are spaced by OCR", () => {
    expect(parseSlipClaim("", "จำนวน: 125.00 บาท\nเลข ที่ รายการ: 123456789012 BPP54321")).toEqual({ amount: "125.00", reference: "123456789012BPP54321" });
  });

  it("leaves uncertain or unrelated text blank", () => {
    expect(parseSlipClaim("", "Transfer completed at 10:30")).toEqual({ amount: "", reference: "" });
  });
});
