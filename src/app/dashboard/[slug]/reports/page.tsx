import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { addDays, localDate } from "@/lib/shop-public";
import { zonedTime } from "@/lib/booking/availability";
import { formatDate, formatTime } from "@/lib/format";
import { formatBaht } from "@/lib/money";
import { reportRange, type ReportPreset } from "./range";

type Bar = { key: string; label: string; value: number; display: string; note?: string };
type FoodReport = {
  kind: "food";
  days: { day: string; orders: number; revenue_satang: number }[];
  totals: { orders: number; revenue_satang: number; partial_satang: number; partial_orders: number; cancelled: number };
  channels: { channel: "online" | "walkin"; orders: number; revenue_satang: number }[];
  methods: { method: string; revenue_satang: number }[];
  items: { name: string; qty: number; revenue_satang: number }[];
};
type AppointmentReport = {
  kind: "appointment";
  days: { day: string; bookings: number; completed: number; revenue_satang: number }[];
  totals: { bookings: number; completed: number; revenue_satang: number; no_show: number; cancelled: number; new_customers: number; returning_customers: number };
  staff: { name: string; bookings: number; completed: number; revenue_satang: number }[];
  services: { name: string; bookings: number; revenue_satang: number }[];
};
type Ratio = { numerator: number; denominator: number; percent: number | null };
type ClinicKpi = {
  utilization: { staff_id: string; name: string; past: Ratio; future: Ratio }[];
  no_show: Ratio;
  cancellation: Ratio;
  retention: { days: number; numerator: number; denominator: number; pending: number; percent: number | null }[];
  course: { sessions: number; value_satang: number };
};
type EventReport = {
  kind: "event";
  events: { id: string; title: string; starts_at: string; cancelled: boolean; reservations: number; guests: number; arrived_guests: number; no_show: number; cancelled_reservations: number; deposit_satang: number }[];
};

const PRESETS: [ReportPreset, string][] = [["today", "วันนี้"], ["7d", "7 วัน"], ["month", "เดือนนี้"]];
const CHANNEL: Record<string, string> = { online: "สั่งออนไลน์", walkin: "หน้าร้าน" };
const METHOD: Record<string, string> = { slip: "พร้อมเพย์ (แนบสลิป)", cash: "เงินสดหน้าร้าน", promptpay: "พร้อมเพย์หน้าร้าน", shop: "ชำระที่ร้าน" };

function pct(part: number, whole: number) {
  return whole ? Math.round((part * 100) / whole) : 0;
}

function count(n: number) {
  return n.toLocaleString("th-TH");
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <article className="grid content-start gap-1 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-sm font-medium text-zinc-600">{label}</h2>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      {note && <p className="text-sm text-zinc-500">{note}</p>}
    </article>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 content-start gap-3 rounded-2xl bg-white p-4 shadow-sm sm:p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Bars({ rows, empty }: { rows: Bar[]; empty: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (!rows.length || max === 0) return <p className="rounded-xl bg-zinc-50 p-4 text-zinc-600">{empty}</p>;
  return (
    <ul className="grid gap-2">
      {rows.map((r) => (
        <li key={r.key} className="grid gap-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium">{r.label}</span>
            <span className="shrink-0 tabular-nums">{r.display}{r.note && <span className="text-zinc-500"> · {r.note}</span>}</span>
          </div>
          <span className="h-2 w-full rounded-full bg-zinc-100"><span className="block h-full rounded-full bg-brand" style={{ width: `${pct(r.value, max)}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: (string | number)[][]; empty: string }) {
  if (!rows.length) return <p className="rounded-xl bg-zinc-50 p-4 text-zinc-600">{empty}</p>;
  return (
    <table className="w-full border-collapse text-sm">
      <thead className="text-left text-zinc-500">
        <tr>{head.map((h, i) => <th key={h} scope="col" className={`py-2 font-medium ${i ? "pl-2 text-right" : ""}`}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r} className="border-t border-zinc-100">
            {row.map((cell, i) => i
              ? <td key={i} className="py-2 pl-2 text-right tabular-nums">{cell}</td>
              : <th key={i} scope="row" className="py-2 text-left font-semibold break-words">{cell}</th>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FoodView({ report, timeZone }: { report: FoodReport; timeZone: string }) {
  const t = report.totals;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile label="ยอดขาย" value={formatBaht(t.revenue_satang)} note={t.partial_satang ? `รวมเงินที่รับแล้ว ${formatBaht(t.partial_satang)} จาก ${count(t.partial_orders)} ออเดอร์หน้าร้านที่ยังจ่ายไม่ครบ` : "ออนไลน์ที่ชำระแล้ว + หน้าร้าน"} />
        <Tile label="ออเดอร์" value={count(t.orders)} />
        <Tile label="เฉลี่ยต่อบิล" value={formatBaht(t.orders ? Math.round((t.revenue_satang - t.partial_satang) / t.orders) : 0)} />
        <Tile label="ยกเลิก" value={count(t.cancelled)} note="ไม่นับออเดอร์ที่หมดเวลาชำระ" />
      </div>
      <Section title="ยอดขายรายวัน">
        <Bars empty="ยังไม่มียอดขายในช่วงนี้" rows={report.days.map((d) => ({ key: d.day, label: formatDate(d.day, timeZone), value: d.revenue_satang, display: formatBaht(d.revenue_satang), note: `${count(d.orders)} ออเดอร์` }))} />
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="ช่องทางขาย">
          <Bars empty="ยังไม่มียอดขาย" rows={report.channels.map((c) => ({ key: c.channel, label: CHANNEL[c.channel] ?? c.channel, value: c.revenue_satang, display: formatBaht(c.revenue_satang), note: `${count(c.orders)} ออเดอร์` }))} />
        </Section>
        <Section title="วิธีชำระเงิน">
          <Bars empty="ยังไม่มียอดขาย" rows={report.methods.map((m) => ({ key: m.method, label: METHOD[m.method] ?? m.method, value: m.revenue_satang, display: formatBaht(m.revenue_satang) }))} />
        </Section>
      </div>
      <Section title="เมนูขายดี">
        <Table head={["เมนู", "จำนวน", "ยอดขาย"]} empty="ยังไม่มีเมนูที่ขายได้" rows={report.items.map((i) => [i.name, count(i.qty), formatBaht(i.revenue_satang)])} />
      </Section>
    </>
  );
}

function AppointmentView({ report, timeZone, clinic }: { report: AppointmentReport; timeZone: string; clinic: boolean }) {
  const t = report.totals;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile label="รายได้จากนัดที่เสร็จแล้ว" value={formatBaht(t.revenue_satang)} note={`เสร็จแล้ว ${count(t.completed)} นัด`} />
        <Tile label="นัดทั้งหมด" value={count(t.bookings)} note="ไม่รวมนัดที่ยกเลิก" />
        {!clinic && <Tile label="ไม่มาตามนัด" value={`${pct(t.no_show, t.bookings)}%`} note={`${count(t.no_show)} นัด`} />}
        {!clinic && <Tile label="ยกเลิก" value={`${pct(t.cancelled, t.bookings + t.cancelled)}%`} note={`${count(t.cancelled)} นัด`} />}
        <Tile label="ลูกค้าใหม่" value={count(t.new_customers)} note="จองครั้งแรกในช่วงนี้" />
        <Tile label="ลูกค้าเก่า" value={count(t.returning_customers)} note="เคยมีนัดก่อนช่วงนี้" />
      </div>
      <Section title="นัดรายวัน">
        <Bars empty="ยังไม่มีนัดในช่วงนี้" rows={report.days.map((d) => ({ key: d.day, label: formatDate(d.day, timeZone), value: d.bookings, display: `${count(d.bookings)} นัด`, note: formatBaht(d.revenue_satang) }))} />
      </Section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={`แยกตาม${clinic ? "แพทย์/พนักงาน" : "ช่าง"}`}>
          <Table head={[clinic ? "แพทย์/พนักงาน" : "ช่าง", "นัด", "เสร็จ", "รายได้"]} empty="ยังไม่มีนัดในช่วงนี้" rows={report.staff.map((s) => [s.name, count(s.bookings), count(s.completed), formatBaht(s.revenue_satang)])} />
        </Section>
        <Section title={clinic ? "หัตถการ/บริการยอดนิยม" : "บริการยอดนิยม"}>
          <Table head={[clinic ? "หัตถการ/บริการ" : "บริการ", "นัด", "รายได้"]} empty="ยังไม่มีนัดในช่วงนี้" rows={report.services.map((s) => [s.name, count(s.bookings), formatBaht(s.revenue_satang)])} />
        </Section>
      </div>
    </>
  );
}

function RatioTile({ label, ratio, unit, note }: { label: string; ratio: Ratio; unit: string; note?: string }) {
  return <Tile label={label} value={ratio.percent === null ? "—" : `${ratio.percent}%`} note={`${count(ratio.numerator)} จาก ${count(ratio.denominator)} ${unit}${note ? ` · ${note}` : ""}`} />;
}

function ClinicKpiView({ kpi }: { kpi: ClinicKpi }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <RatioTile label="ไม่มาตามนัด" ratio={kpi.no_show} unit="นัด" note="นัดที่ถึงเวลาแล้ว" />
        <RatioTile label="ยกเลิก" ratio={kpi.cancellation} unit="นัด" note="ไม่รวมมัดจำหมดเวลา" />
        <Tile label="คอร์สค้างให้บริการ" value={`${count(kpi.course.sessions)} ครั้ง`} note={`มูลค่าประมาณ ${formatBaht(kpi.course.value_satang)}`} />
      </div>
      <Section title="การใช้เวลาของแพทย์/พนักงาน">
        {kpi.utilization.length ? <div className="grid gap-3 sm:grid-cols-2">
          {kpi.utilization.map((staff) => <div key={staff.staff_id} className="rounded-xl bg-zinc-50 p-3">
            <h3 className="mb-2 font-semibold">{staff.name}</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><p className="text-zinc-600">ผ่านมาแล้ว</p><p className="text-lg font-bold">{staff.past.percent === null ? "—" : `${staff.past.percent}%`}</p><p className="text-zinc-600">{count(staff.past.numerator)} จาก {count(staff.past.denominator)} นาที</p></div>
              <div><p className="text-zinc-600">จองล่วงหน้า</p><p className="text-lg font-bold">{staff.future.percent === null ? "—" : `${staff.future.percent}%`}</p><p className="text-zinc-600">{count(staff.future.numerator)} จาก {count(staff.future.denominator)} นาที</p></div>
            </div>
          </div>)}
        </div> : <p className="rounded-xl bg-zinc-50 p-4 text-zinc-600">ยังไม่มีแพทย์/พนักงาน</p>}
      </Section>
      <Section title="ลูกค้ากลับมาใช้บริการ">
        <div className="grid gap-3 sm:grid-cols-3">
          {kpi.retention.map((row) => <div key={row.days} className="rounded-xl bg-zinc-50 p-3">
            <h3 className="text-sm font-medium text-zinc-600">ภายใน {row.days} วัน</h3>
            <p className="text-xl font-bold">{row.percent === null ? "—" : `${row.percent}%`}</p>
            <p className="text-sm text-zinc-600">{count(row.numerator)} จาก {count(row.denominator)} คน</p>
            <p className="text-sm text-zinc-600">ยังรอข้อมูล {count(row.pending)} คน</p>
          </div>)}
        </div>
      </Section>
    </>
  );
}

function EventView({ report, timeZone, today }: { report: EventReport; timeZone: string; today: string }) {
  const sum = (key: "reservations" | "guests" | "deposit_satang") => report.events.reduce((total, e) => total + e[key], 0);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile label="งาน" value={count(report.events.length)} />
        <Tile label="การจอง" value={count(sum("reservations"))} note={`${count(sum("guests"))} คน`} />
        <Tile label="มัดจำ/ค่าบัตรที่ได้รับ" value={formatBaht(sum("deposit_satang"))} note="สลิปที่ยืนยันแล้ว ไม่รวมรายการรอคืนเงิน" />
      </div>
      {report.events.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {report.events.map((e) => {
            const upcoming = localDate(new Date(e.starts_at), timeZone) > today;
            return (
              <Section key={e.id} title={e.title}>
                <p className="-mt-2 text-sm text-zinc-600">{formatDate(e.starts_at, timeZone)} {formatTime(e.starts_at, timeZone)}{e.cancelled && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-700">ยกเลิกแล้ว</span>}</p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm sm:grid-cols-3">
                  <div><dt className="text-zinc-500">การจอง</dt><dd className="text-lg font-bold tabular-nums">{count(e.reservations)}</dd></div>
                  <div><dt className="text-zinc-500">คนที่จอง</dt><dd className="text-lg font-bold tabular-nums">{count(e.guests)}</dd></div>
                  <div><dt className="text-zinc-500">เช็คอิน</dt><dd className="text-lg font-bold tabular-nums">{upcoming ? "ยังไม่ถึงวันงาน" : `${pct(e.arrived_guests, e.guests)}%`}</dd>{!upcoming && <dd className="text-zinc-500">{count(e.arrived_guests)} คน</dd>}</div>
                  <div><dt className="text-zinc-500">ไม่มา</dt><dd className="text-lg font-bold tabular-nums">{count(e.no_show)}</dd></div>
                  <div><dt className="text-zinc-500">ยกเลิก</dt><dd className="text-lg font-bold tabular-nums">{count(e.cancelled_reservations)}</dd></div>
                  <div><dt className="text-zinc-500">มัดจำที่ได้รับ</dt><dd className="text-lg font-bold tabular-nums">{formatBaht(e.deposit_satang)}</dd></div>
                </dl>
              </Section>
            );
          })}
        </div>
      ) : <p className="rounded-2xl bg-white p-5 text-zinc-600 shadow-sm">ไม่มีงานที่จัดในช่วงนี้</p>}
    </>
  );
}

export default async function ReportsPage(props: PageProps<"/dashboard/[slug]/reports">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (!canManageShop(role)) notFound();
  const today = localDate(new Date(), shop.timezone);
  const range = reportRange(today, search);
  const { data, error } = await supabase.rpc("shop_report", { p_shop: shop.id, p_from: range.from, p_to: range.to });
  const report = data as FoodReport | AppointmentReport | EventReport | null;
  const clinicResult = shop.type === "clinic" ? await supabase.rpc("clinic_kpi", {
    p_shop: shop.id,
    p_from: zonedTime(range.from, "00:00", shop.timezone).toISOString(),
    p_to: zonedTime(addDays(range.to, 1), "00:00", shop.timezone).toISOString(),
  }) : null;
  const clinicKpi = clinicResult?.data as ClinicKpi | null | undefined;
  const base = `/dashboard/${slug}/reports`;

  return (
    <div className="grid min-w-0 gap-4">
      <header className="grid gap-1">
        <h1 className="text-xl font-bold">รายงาน</h1>
        <p className="text-base text-zinc-600">
          {range.from === range.to ? formatDate(range.from, shop.timezone) : `${formatDate(range.from, shop.timezone)} – ${formatDate(range.to, shop.timezone)}`}
        </p>
      </header>
      <div className="grid gap-3">
        <nav className="flex flex-wrap gap-2" aria-label="เลือกช่วงเวลา">
          {PRESETS.map(([value, label]) => (
            <Link key={value} href={`${base}?range=${value}`} aria-current={range.preset === value ? "page" : undefined} className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold ${range.preset === value ? "bg-brand text-white" : "bg-white text-zinc-700"}`}>
              {label}
            </Link>
          ))}
        </nav>
        <form action={base} className="grid grid-cols-2 items-end gap-2 rounded-2xl bg-white p-3 shadow-sm sm:grid-cols-[1fr_1fr_auto]">
          <input type="hidden" name="range" value="custom" />
          <label className="grid min-w-0 gap-1 text-sm font-medium text-zinc-600">
            ตั้งแต่
            <input type="date" name="from" required defaultValue={range.from} className="min-h-11 w-full min-w-0 rounded-xl border border-zinc-300 px-2 text-base text-zinc-900" />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-medium text-zinc-600">
            ถึง
            <input type="date" name="to" required defaultValue={range.to} className="min-h-11 w-full min-w-0 rounded-xl border border-zinc-300 px-2 text-base text-zinc-900" />
          </label>
          <button type="submit" className={`col-span-2 min-h-11 rounded-xl px-4 font-semibold sm:col-span-1 ${range.preset === "custom" ? "bg-brand text-white" : "border border-zinc-300 text-zinc-800"}`}>ดูช่วงนี้</button>
        </form>
        {range.error && <p role="alert" className="rounded-2xl bg-amber-50 p-4 text-amber-900">{range.error}</p>}
      </div>
      {error || !report ? (
        <p role="alert" className="rounded-2xl bg-amber-50 p-4 text-amber-900">โหลดรายงานไม่สำเร็จ กรุณาลองโหลดหน้าอีกครั้ง</p>
      ) : report.kind === "food" ? (
        <FoodView report={report} timeZone={shop.timezone} />
      ) : report.kind === "event" ? (
        <EventView report={report} timeZone={shop.timezone} today={today} />
      ) : (
        <>
          <AppointmentView report={report} timeZone={shop.timezone} clinic={shop.type === "clinic"} />
          {shop.type === "clinic" && (clinicResult?.error || !clinicKpi
            ? <p role="alert" className="rounded-2xl bg-amber-50 p-4 text-amber-900">โหลด KPI คลินิกไม่สำเร็จ กรุณาลองโหลดหน้าอีกครั้ง</p>
            : <ClinicKpiView kpi={clinicKpi} />)}
        </>
      )}
    </div>
  );
}

export const instant = false;
