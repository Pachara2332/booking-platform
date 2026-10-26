import { describe, expect, it } from "vitest";
import { parseSlipClaim } from "./claim";

describe("slip claim reader", () => {
  it("extracts amount and reference from PromptPay TLV fields", () => {
    expect(parseSlipClaim("0002015406100.0062120508ABC12345", "")).toEqual({ amount: "100.00", reference: "ABC12345" });
  });

  it("extracts editable claim candidates from OCR text", () => {
    expect(parseSlipClaim("", "Amount: ฿1,250.50 Ref: TX-20261026-A123")).toEqual({ amount: "1250.50", reference: "TX-20261026-A123" });
  });

  it("leaves uncertain or unrelated text blank", () => {
    expect(parseSlipClaim("", "Transfer completed at 10:30")).toEqual({ amount: "", reference: "" });
  });
});
