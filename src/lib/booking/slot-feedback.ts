import { formatDate } from "@/lib/format";

export type SlotFeedbackState = "empty" | "loading" | "rate_limited" | "error";

export function getSlotFeedback(state: SlotFeedbackState, date: string, timeZone: string) {
  if (state === "empty") return { message: `วันที่ ${formatDate(date, timeZone)} ไม่มีเวลาว่าง ลองเลือกวันอื่น`, canRetry: false };
  if (state === "rate_limited") return { message: "โหลดเวลาว่างถี่เกินไป กรุณารอสักครู่ก่อนลองอีกครั้ง", canRetry: true };
  if (state === "error") return { message: "โหลดเวลาว่างไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง", canRetry: true };
  return { message: "กำลังโหลดเวลาว่าง…", canRetry: false };
}
