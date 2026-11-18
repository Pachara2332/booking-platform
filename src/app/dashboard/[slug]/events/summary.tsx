import { formatBaht } from "@/lib/money";
import type { EventSummary } from "@/lib/event-summary";

const STATUS: [keyof EventSummary["count"], string, string][] = [
  ["confirmed", "จองแล้ว", "bg-green-50 text-green-800"],
  ["arrived", "เข้างานแล้ว", "bg-blue-50 text-blue-800"],
  ["pending_payment", "รอชำระ", "bg-amber-50 text-amber-900"],
  ["no_show", "ไม่มา", "bg-zinc-100 text-zinc-700"],
  ["cancelled", "ยกเลิก", "bg-red-50 text-red-700"],
];

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="grid content-start gap-1 rounded-xl border border-zinc-200 p-3">
      <span className="text-sm text-zinc-500">{label}</span>
      <span className="text-2xl font-bold tabular-nums">{value}</span>
      {note && <span className="text-sm text-zinc-600">{note}</span>}
    </div>
  );
}

export function EventSummaryPanel({ summary, zonePrices, showMoney }: { summary: EventSummary; zonePrices: Record<string, string>; showMoney: boolean }) {
  const fill = [summary.tables && `โต๊ะ ${summary.tables.used}/${summary.tables.capacity} (${summary.tables.fill}%)`, summary.tickets && `ที่นั่ง ${summary.tickets.used}/${summary.tickets.capacity} (${summary.tickets.fill}%)`].filter(Boolean).join(" · ");
  const m = summary.money;
  return (
    <section className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm" aria-labelledby="summary-title">
      <h2 id="summary-title" className="text-lg font-semibold">สรุปงาน</h2>
      <div className={`grid grid-cols-2 gap-3 ${showMoney ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <Tile label="การจอง" value={`${summary.bookings - summary.count.cancelled}`} note={`ยกเลิก ${summary.count.cancelled} (${summary.cancelRate}%)`} />
        <Tile label="คนที่จองมา" value={`${summary.peopleBooked}`} note={fill || undefined} />
        <Tile label="เข้างานแล้ว" value={`${summary.peopleArrived} คน`} note={`${summary.groupsArrived} กลุ่ม · ${summary.attendance}% ของที่ยืนยัน`} />
        {showMoney && <Tile label="รับเงินแล้ว" value={formatBaht(m.received)} note={m.awaitingReviewCount ? `รอตรวจสลิป ${m.awaitingReviewCount} · ${formatBaht(m.awaitingReview)}` : "ไม่มีสลิปค้างตรวจ"} />}
      </div>
      <div className="flex flex-wrap gap-2" aria-label="การจองแยกตามสถานะ">
        {STATUS.map(([key, label, tone]) => <span key={key} className={`rounded-full px-3 py-1 text-sm font-semibold tabular-nums ${tone}`}>{label} {summary.count[key]}</span>)}
      </div>
      <div className="overflow-x-auto rounded-xl border border-zinc-200">
        <table className="w-full min-w-[560px] border-collapse text-base">
          <thead className="bg-zinc-50 text-left text-sm text-zinc-500">
            <tr><th scope="col" className="px-3 py-2 font-medium">โซน</th><th scope="col" className="px-3 py-2 font-medium">ขายได้</th><th scope="col" className="px-3 py-2 font-medium">คน</th><th scope="col" className="px-3 py-2 font-medium">เข้างาน</th><th scope="col" className="px-3 py-2 font-medium">ราคา</th></tr>
          </thead>
          <tbody>
            {summary.zones.map((z) => (
              <tr key={z.id} className="border-t border-zinc-100">
                <th scope="row" className="px-3 py-2 text-left font-semibold">{z.name}</th>
                <td className="px-3 py-2">
                  <span className="grid gap-1">
                    <span className="tabular-nums">{z.used}/{z.capacity} {z.kind === "ticket" ? "ที่นั่ง" : "โต๊ะ"} · {z.fill}%</span>
                    <span className="h-1.5 w-full rounded-full bg-zinc-100"><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(z.fill, 100)}%` }} /></span>
                  </span>
                </td>
                <td className="px-3 py-2 tabular-nums">{z.people}</td>
                <td className="px-3 py-2 tabular-nums">{z.arrived}</td>
                <td className="px-3 py-2 text-zinc-600">{zonePrices[z.id]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {showMoney && (m.refundPending > 0 || m.refunded > 0) && (
        <p className="text-base text-zinc-700">รอคืนเงิน {formatBaht(m.refundPending)} · คืนแล้ว {formatBaht(m.refunded)} ดูรายการที่หน้าการชำระเงิน</p>
      )}
    </section>
  );
}
