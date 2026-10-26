import { describe, expect, it } from "vitest";
import { formatDate } from "@/lib/format";
import { getSlotFeedback } from "./slot-feedback";

describe("booking slot feedback", () => {
  it("names the selected date when it has no available times", () => {
    const result = getSlotFeedback("empty", "2030-01-02", "Asia/Bangkok");
    expect(result.message).toContain(formatDate("2030-01-02", "Asia/Bangkok"));
    expect(result.message).toContain("ไม่มีเวลาว่าง");
    expect(result.message).not.toContain("วันนี้");
    expect(result.canRetry).toBe(false);
  });

  it("offers retry for rate-limited and failed lookups", () => {
    expect(getSlotFeedback("rate_limited", "2030-01-02", "Asia/Bangkok").canRetry).toBe(true);
    expect(getSlotFeedback("error", "2030-01-02", "Asia/Bangkok").canRetry).toBe(true);
  });

  it("does not offer retry while the lookup is loading", () => {
    expect(getSlotFeedback("loading", "2030-01-02", "Asia/Bangkok").canRetry).toBe(false);
  });
});
