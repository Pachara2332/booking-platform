import { describe, expect, it } from "vitest";
import { cancelPolicySchema } from "@/lib/validation";
import { cancelRule } from "./cancel-policy";

describe("cancel policy", () => {
  it("describes the rule the database enforces for each shop type", () => {
    expect(cancelRule("salon", 2, false)).toBe("เลื่อนหรือยกเลิกเองได้ก่อนเวลานัด 2 ชั่วโมง");
    expect(cancelRule("barber", 0, true)).toBe("เลื่อนหรือยกเลิกเองได้จนถึงเวลานัด · ยกเลิกทันเวลาคืนมัดจำ ไม่มาตามนัดไม่คืนมัดจำ");
    expect(cancelRule("event", 24, true)).toBe("ยกเลิกเองได้ก่อนเริ่มงาน 24 ชม. · ยกเลิกทันเวลาร้านคืนเงินที่ชำระ ไม่มาตามที่จองไม่คืนเงิน");
    expect(cancelRule("food", 2, true)).toBe("ยกเลิกเองได้ก่อนร้านเริ่มทำอาหาร · ถ้าชำระแล้ว ร้านจะคืนเงินให้");
  });

  it("accepts plain text up to 500 characters and clears blank text", () => {
    expect(cancelPolicySchema.parse({ cancelPolicy: "  ยกเลิกก่อน 24 ชม.\r\nคืนเต็มจำนวน  " }).cancelPolicy).toBe("ยกเลิกก่อน 24 ชม.\nคืนเต็มจำนวน");
    expect(cancelPolicySchema.parse({ cancelPolicy: "   " }).cancelPolicy).toBeNull();
    expect(cancelPolicySchema.parse({ cancelPolicy: "ก".repeat(500) }).cancelPolicy).toHaveLength(500);
    expect(cancelPolicySchema.safeParse({ cancelPolicy: "ก".repeat(501) }).success).toBe(false);
    expect(cancelPolicySchema.safeParse({ cancelPolicy: "a\u0000b" }).success).toBe(false);
  });
});
