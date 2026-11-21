import { describe, expect, it } from "vitest";
import { checkSlip, receiverMatches, receiverStatus } from "./index";

describe("slip receiver matching", () => {
  it("matches full PromptPay phone and national id numbers", () => {
    expect(receiverMatches("081-234-5678", "0812345678")).toBe(true);
    expect(receiverMatches("66812345678", "0812345678")).toBe(true);
    expect(receiverMatches("1234567890123", "1234567890123")).toBe(true);
  });

  it("matches masked values by the digits left visible in place", () => {
    expect(receiverMatches("081xxx5678", "0812345678")).toBe(true);
    expect(receiverMatches("xxx-xxx-5678", "0812345678")).toBe(true);
    expect(receiverMatches("***-***-5678", "0812345678")).toBe(true);
    expect(receiverMatches("x812xx5678", "0812345678")).toBe(true);
    expect(receiverMatches("x-xxxx-xxxx0-12-3", "1234567890123")).toBe(true);
  });

  it("rejects a visible digit that differs from the shop PromptPay id", () => {
    expect(receiverMatches("xxx-xxx-5679", "0812345678")).toBe(false);
    expect(receiverMatches("091xxx5678", "0812345678")).toBe(false);
    expect(receiverMatches("x-xxxx-xxxx0-12-4", "1234567890123")).toBe(false);
  });

  it("rejects masks with too few visible digits or a different length", () => {
    expect(receiverMatches("xxx-xxx-x678", "0812345678")).toBe(false);
    expect(receiverMatches("xxxxxxxxxx", "0812345678")).toBe(false);
    expect(receiverMatches("xxx-5678", "0812345678")).toBe(false);
    expect(receiverMatches("xxxxxxxxx5678", "0812345678")).toBe(false);
    expect(receiverMatches("", "0812345678")).toBe(false);
    expect(receiverMatches("0812345678", "")).toBe(false);
  });

  it("rejects a masked slip to another account in checkSlip", () => {
    const slip = { transRef: "T1", amountSatang: 10_000, receiverAccount: "xxx-xxx-1111", transferredAt: new Date("2026-11-21T03:00:00Z") };
    const expected = { amountSatang: 10_000, receiverAccount: "0812345678", notBefore: new Date("2026-11-21T02:00:00Z") };
    expect(checkSlip(slip, expected)).toEqual({ ok: false, reason: "wrong_receiver", slip });
    expect(checkSlip({ ...slip, receiverAccount: "081xxx5678" }, expected).ok).toBe(true);
  });

  it("sends slips with too few visible receiver digits to shop review instead of auto verifying", () => {
    expect(receiverStatus("081xxx5678", "0812345678")).toBe("match");
    expect(receiverStatus("xxx-xxx-5678", "0812345678")).toBe("unverified");
    expect(receiverStatus("", "0812345678")).toBe("unverified");
    expect(receiverStatus("xxx-xxx-5679", "0812345678")).toBe("mismatch");
    const slip = { transRef: "T1", amountSatang: 10_000, receiverAccount: "xxx-xxx-5678", transferredAt: new Date("2026-11-21T03:00:00Z") };
    const expected = { amountSatang: 10_000, receiverAccount: "0812345678", notBefore: new Date("2026-11-21T02:00:00Z") };
    expect(checkSlip(slip, expected)).toEqual({ ok: false, reason: "receiver_unverified", slip });
  });
});
