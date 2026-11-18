import Link from "next/link";
import { formatBaht } from "@/lib/money";

const PERIODS = [
  ["day", "วันนี้"],
  ["week", "สัปดาห์นี้"],
  ["month", "เดือนนี้"],
  ["year", "ปีนี้"],
] as const;

export function ShopMetrics({
  slug,
  basePath,
  period,
  confirmedSatang,
  pendingSatang,
  pendingCount,
  customerCount,
}: {
  slug: string;
  basePath: string;
  period: (typeof PERIODS)[number][0];
  confirmedSatang: number;
  pendingSatang: number;
  pendingCount: number;
  customerCount: number;
}) {
  return (
    <section className="grid gap-3" aria-label="สรุปยอดและลูกค้า">
      <div className="flex flex-wrap gap-2" aria-label="เลือกช่วงเวลา">
        {PERIODS.map(([value, label]) => (
          <Link key={value} href={`${basePath}?period=${value}`} aria-current={period === value ? "page" : undefined} className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold ${period === value ? "bg-brand text-white" : "bg-white text-zinc-700"}`}>
            {label}
          </Link>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="grid content-start gap-1 rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="text-sm font-medium text-zinc-600">ยอดชำระผ่านระบบที่ยืนยันแล้ว</h2>
          <p className="text-2xl font-bold">{formatBaht(confirmedSatang)}</p>
          <p className="text-xs text-zinc-500">นับตามวันที่ยืนยันสลิป · ไม่รวมเงินสดและรายการนอกระบบ</p>
        </article>
        <article className="grid content-start gap-1 rounded-2xl bg-amber-50 p-4">
          <h2 className="text-sm font-medium text-amber-900">ยอดแจ้งโอนรอตรวจ</h2>
          <p className="text-2xl font-bold text-amber-950">{formatBaht(pendingSatang)}</p>
          <p className="text-xs text-amber-900">{pendingCount} รายการ · ยังไม่นับเป็นยอดยืนยัน</p>
        </article>
        <article className="grid content-start gap-1 rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="text-sm font-medium text-zinc-600">ลูกค้าที่มีนัด ออเดอร์ หรือจองงาน</h2>
          <p className="text-2xl font-bold">{customerCount.toLocaleString("th-TH")} คน</p>
          <p className="text-xs text-zinc-500">นับลูกค้าไม่ซ้ำในช่วงเวลานี้</p>
        </article>
        <Link href={`/dashboard/${slug}/payments`} className="flex min-h-24 items-center justify-between rounded-2xl bg-white p-4 font-semibold text-brand shadow-sm">
          <span>ตรวจสลิปและการชำระเงิน</span>
          <span aria-hidden="true">→</span>
        </Link>
      </div>
    </section>
  );
}
