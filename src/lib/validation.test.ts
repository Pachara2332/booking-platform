import { describe, expect, it } from "vitest";
import { contactSchema, createShopSchema, fieldErrors, liffSettingsSchema, loginSchema, openingHoursSchema, serviceSchema, shopInfoSchema } from "./validation";

describe("validation", () => {
  it("requires exactly ten numeric digits for customer phone numbers", () => {
    const base = { name: "ลูกค้า", consent: true };
    expect(contactSchema.safeParse({ ...base, phone: "0990094187" }).success).toBe(true);
    expect(contactSchema.safeParse({ ...base, phone: "099009418" }).success).toBe(false);
    expect(contactSchema.safeParse({ ...base, phone: "09900941870" }).success).toBe(false);
    expect(contactSchema.safeParse({ ...base, phone: "09900a4187" }).success).toBe(false);
  });

  it("normalizes shop slug and owner email", () => {
    const r = createShopSchema.parse({ slug: " Mali-Hair ", type: "salon", name: "Mali", ownerEmail: " Owner@Example.com " });
    expect(r).toMatchObject({ slug: "mali-hair", ownerEmail: "owner@example.com" });
    expect(createShopSchema.safeParse({ slug: "-bad", type: "salon", name: "x", ownerEmail: "a@b.co" }).success).toBe(false);
    expect(createShopSchema.safeParse({ slug: "ok-slug", type: "spa", name: "x", ownerEmail: "a@b.co" }).success).toBe(false);
  });

  it("converts service prices to satang and keeps deposit within price", () => {
    const ok = serviceSchema.parse({ name: "ทำสี", description: "", durationMin: "120", price: "1800.50", deposit: "200", active: "on" });
    expect(ok).toMatchObject({ price: 180050, deposit: 20000, active: true, description: null, staffIds: [] });
    const bad = serviceSchema.safeParse({ name: "ทำสี", description: "", durationMin: "120", price: "100", deposit: "200" });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(fieldErrors(bad.error)).toHaveProperty("deposit");
    expect(serviceSchema.safeParse({ name: "", durationMin: "1", price: "-1", deposit: "0" }).success).toBe(false);
  });

  it("normalizes optional service categories and limits their length", () => {
    const base = { name: "ตัดผม", description: "", durationMin: "60", price: "250", deposit: "0" };
    expect(serviceSchema.parse({ ...base, category: " ตัดผมชาย " }).category).toBe("ตัดผมชาย");
    expect(serviceSchema.parse(base).category).toBeNull();
    expect(serviceSchema.safeParse({ ...base, category: "x".repeat(61) }).success).toBe(false);
  });

  it("validates promptpay ids", () => {
    const base = { name: "ร้าน", address: "", phone: "", cancelBeforeHours: "2", holdMinutes: "15", slotStepMin: "30", bookingLeadMin: "30", bookingDaysAhead: "30", maxActivePerCustomer: "3" };
    expect(shopInfoSchema.parse({ ...base, promptpayId: "081-234-5678" }).promptpayId).toBe("0812345678");
    expect(shopInfoSchema.parse({ ...base, promptpayId: "" }).promptpayId).toBeNull();
    expect(shopInfoSchema.safeParse({ ...base, promptpayId: "12345" }).success).toBe(false);
    expect(shopInfoSchema.safeParse({ ...base, promptpayId: "", slotStepMin: "25" }).success).toBe(false);
    expect(shopInfoSchema.parse({ ...base, promptpayId: "", depositsEnabled: "on" }).depositsEnabled).toBe(true);
    expect(shopInfoSchema.parse({ ...base, promptpayId: "0812345678", depositsEnabled: "on" }).depositsEnabled).toBe(true);
  });

  it("normalizes optional public shop contact details", () => {
    const base = { name: "ร้าน", promptpayId: "", cancelBeforeHours: "2", holdMinutes: "15", slotStepMin: "30", bookingLeadMin: "30", bookingDaysAhead: "30", maxActivePerCustomer: "3", address: "  12 ถนนสุขุมวิท  ", phone: "+66 81 234 5678" };
    expect(shopInfoSchema.parse(base)).toMatchObject({ address: "12 ถนนสุขุมวิท", phone: "+66 81 234 5678" });
    expect(shopInfoSchema.parse({ ...base, address: "", phone: "" })).toMatchObject({ address: null, phone: null });
    expect(shopInfoSchema.safeParse({ ...base, phone: "hello" }).success).toBe(false);
    expect(shopInfoSchema.safeParse({ ...base, address: "x".repeat(301) }).success).toBe(false);
  });

  it("requires closing after opening only for open days", () => {
    const day = (weekday: number, open: boolean, opens = "10:00", closes = "19:00", allDay = false) => ({ weekday, open, opens, closes, allDay });
    const week = [0, 1, 2, 3, 4, 5, 6].map((d) => day(d, true));
    expect(openingHoursSchema.safeParse(week).success).toBe(true);
    expect(openingHoursSchema.safeParse([...week.slice(0, 6), day(6, true, "19:00", "19:00")]).success).toBe(false);
    expect(openingHoursSchema.safeParse([...week.slice(0, 6), day(6, true, "18:00", "02:00")]).success).toBe(true);
    expect(openingHoursSchema.safeParse([...week.slice(0, 6), day(6, true, "00:00", "00:00", true)]).success).toBe(true);
    expect(openingHoursSchema.safeParse([...week.slice(0, 6), day(6, true, "10:00", "10:00")]).success).toBe(false);
    expect(openingHoursSchema.safeParse([...week.slice(0, 6), day(6, false, "19:00", "10:00")]).success).toBe(true);
  });

  it("normalizes login email and requires a password", () => {
    expect(loginSchema.parse({ email: " A@B.co ", password: "x" }).email).toBe("a@b.co");
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
  });

  it("requires a LINE Login channel and LIFF ID together", () => {
    expect(liffSettingsSchema.safeParse({ liffId: "1234567890-AbCdEfGh", liffChannelId: "1234567890" }).success).toBe(true);
    expect(liffSettingsSchema.safeParse({ liffId: "1234567890-AbCdEfGh", liffChannelId: "" }).success).toBe(false);
    expect(liffSettingsSchema.safeParse({ liffId: "", liffChannelId: "1234567890" }).success).toBe(false);
    expect(liffSettingsSchema.safeParse({ liffId: "", liffChannelId: "" }).success).toBe(false);
  });
});
