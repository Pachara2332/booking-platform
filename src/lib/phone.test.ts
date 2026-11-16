import { describe, expect, it } from "vitest";
import { maskedPhone, normalizeCustomerPhone, phoneOtpResendSeconds } from "./phone";

describe("normalizeCustomerPhone", () => {
  it("normalizes Thai mobile numbers to E.164", () => {
    expect(normalizeCustomerPhone("081-234-5678")).toBe("+66812345678");
    expect(normalizeCustomerPhone("+66 81 234 5678")).toBe("+66812345678");
  });

  it("accepts valid international numbers and rejects non-mobile local numbers", () => {
    expect(normalizeCustomerPhone("+14155552671")).toBe("+14155552671");
    expect(normalizeCustomerPhone("021234567")).toBeNull();
    expect(normalizeCustomerPhone("081234567")).toBeNull();
    expect(normalizeCustomerPhone("+0123456789")).toBeNull();
  });
});

describe("phoneOtpResendSeconds", () => {
  it("counts down to the resend time without going below zero", () => {
    expect(phoneOtpResendSeconds(61_000, 1_000)).toBe(60);
    expect(phoneOtpResendSeconds(1_500, 1_000)).toBe(1);
    expect(phoneOtpResendSeconds(1_000, 1_000)).toBe(0);
    expect(phoneOtpResendSeconds(500, 1_000)).toBe(0);
  });
});

describe("maskedPhone", () => {
  it("shows only the last four digits", () => {
    expect(maskedPhone("0990094187")).toBe("••• ••• 4187");
    expect(maskedPhone("+66990094187")).toBe("••• ••• 4187");
  });
});
