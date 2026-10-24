import type { FieldErrors } from "@/lib/validation";

export type ActionState = { ok?: boolean; message?: string; errors?: FieldErrors; secret?: { email: string; password: string } };

export function dbErrorMessage(error: { code?: string } | null | undefined): string {
  switch (error?.code) {
    case "23505":
      return "ข้อมูลนี้มีอยู่แล้ว";
    case "42501":
      return "ไม่มีสิทธิ์ทำรายการนี้";
    case "23514":
    case "22P02":
      return "ข้อมูลไม่ถูกต้อง";
    case "23503":
      return "ข้อมูลที่อ้างอิงไม่ถูกต้อง";
    default:
      return "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง";
  }
}
