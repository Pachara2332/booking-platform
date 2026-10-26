import { describe, expect, it } from "vitest";
import { getShopHoursDisplay } from "./shop-hours-display";

const hours = [
  { weekday: 0, opens: "00:00:00", closes: "00:00:00", is_24_hours: true },
  { weekday: 1, opens: "09:00:00", closes: "18:00:00", is_24_hours: false },
];

describe("shop hours display", () => {
  it("shows today's hours using the shop's local weekday", () => {
    const result = getShopHoursDisplay(hours, new Set(), "2030-01-07");
    expect(result.today).toBe("วันนี้เปิด 09:00–18:00 น.");
  });

  it("labels a special closure even when regular weekly hours exist", () => {
    const result = getShopHoursDisplay(hours, new Set(["2030-01-07"]), "2030-01-07");
    expect(result.today).toBe("ปิดวันนี้ · วันหยุดพิเศษ");
    expect(result.days.find((day) => day.weekday === 1)?.label).toBe("ปิด · วันหยุดพิเศษ");
  });

  it("shows an upcoming special closure on its weekday row", () => {
    const result = getShopHoursDisplay(hours, new Set(["2030-01-08"]), "2030-01-07");
    expect(result.days.find((day) => day.weekday === 2)?.label).toBe("ปิด · วันหยุดพิเศษ");
  });

  it("shows 24-hour opening and closed weekdays", () => {
    const result = getShopHoursDisplay(hours, new Set(), "2030-01-06");
    expect(result.today).toBe("วันนี้เปิด 24 ชั่วโมง");
    expect(result.days.find((day) => day.weekday === 2)?.label).toBe("ปิด");
  });
});
