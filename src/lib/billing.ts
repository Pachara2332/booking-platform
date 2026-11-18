import { zonedTime } from "@/lib/booking/availability";

export type BillingPlan = "trial" | "monthly" | "per_booking" | "monthly_plus_booking";

export const BILLING_LABEL: Record<BillingPlan, string> = {
  trial: "ทดลองใช้ (ไม่เก็บเงิน)",
  monthly: "รายเดือน",
  per_booking: "ต่อการจอง",
  monthly_plus_booking: "รายเดือน + ต่อการจอง",
};

export function estimateBill(plan: BillingPlan, monthlySatang: number, bookingSatang: number, bookings: number) {
  const monthly = plan === "monthly" || plan === "monthly_plus_booking" ? monthlySatang : 0;
  const perBooking = plan === "per_booking" || plan === "monthly_plus_booking" ? bookingSatang * bookings : 0;
  return monthly + perBooking;
}

export function monthRange(now: Date, timeZone = "Asia/Bangkok") {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).format(now).split("-").map(Number);
  const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  return { start: zonedTime(`${year}-${String(month).padStart(2, "0")}-01`, "00:00", timeZone), end: zonedTime(`${next}-01`, "00:00", timeZone) };
}
