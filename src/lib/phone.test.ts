import { describe, expect, it } from "vitest";
import { normalizeCustomerPhone } from "./phone";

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
