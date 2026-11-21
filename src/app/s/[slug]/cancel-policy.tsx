import type { ShopType } from "@/lib/auth";
import { Icon } from "@/components/icons";

export function cancelRule(type: ShopType, hours: number, paid: boolean) {
  if (type === "food") return `ยกเลิกเองได้ก่อนร้านเริ่มทำอาหาร${paid ? " · ถ้าชำระแล้ว ร้านจะคืนเงินให้" : ""}`;
  if (type === "event") return `${hours ? `ยกเลิกเองได้ก่อนเริ่มงาน ${hours} ชม.` : "ยกเลิกเองได้จนถึงเวลาเริ่มงาน"}${paid ? " · ยกเลิกทันเวลาร้านคืนเงินที่ชำระ ไม่มาตามที่จองไม่คืนเงิน" : ""}`;
  return `${hours ? `เลื่อนหรือยกเลิกเองได้ก่อนเวลานัด ${hours} ชั่วโมง` : "เลื่อนหรือยกเลิกเองได้จนถึงเวลานัด"}${paid ? " · ยกเลิกทันเวลาคืนมัดจำ ไม่มาตามนัดไม่คืนมัดจำ" : ""}`;
}

export function CancelPolicy({ rule, policy }: { rule: string; policy: string | null }) {
  return (
    <div className="grid min-w-0 gap-1 text-sm text-stone">
      <p className="break-words">{rule}</p>
      {policy && <details className="group min-w-0">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-medium text-[var(--brand)]">
          นโยบายการยกเลิกและคืนเงินของร้าน<Icon name="chevronDown" className="size-4 shrink-0 transition group-open:rotate-180" />
        </summary>
        <p className="whitespace-pre-line break-words rounded-xl border border-hairline bg-white p-3 text-night">{policy}</p>
      </details>}
    </div>
  );
}
