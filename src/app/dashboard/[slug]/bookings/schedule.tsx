"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { ConfirmButton, modalClass } from "@/components/confirm-dialog";
import { Select } from "@/components/form";
import { formatBaht } from "@/lib/money";
import { appointmentLabels, formatDate, formatTime } from "@/lib/format";
import type { ShopType } from "@/lib/auth";
import { zonedTime } from "@/lib/booking/availability";
import { addWalkin, fetchShopRescheduleSlots, getBookingReferencePhoto, recordBookingBalance, rescheduleBookingByShop, setBookingStatus } from "../ops-actions";
import { payBookingWithPrepaid } from "../prepaid/actions";

type Booking = {
  id: string;
  code: string;
  starts_at: string;
  ends_at: string;
  status: string;
  source: string;
  walkin_name: string | null;
  price_satang: number;
  deposit_satang: number;
  paid_satang: number;
  balance_satang: number;
  hasBalancePayment: boolean;
  prepaidCredit: number;
  prepaidSessions: number;
  staff_id: string;
  service_id: string;
  services: { name: string };
  customers: { display_name: string | null; phone: string | null; visit_count: number; note: string | null } | null;
  customer_request: string;
  hasReferencePhoto: boolean;
};

type UpcomingBooking = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  staff_id: string;
  walkin_name: string | null;
  services: { name: string }[];
  customers: { display_name: string | null }[];
};

const STATUS_LABEL: Record<string, string> = {
  pending_payment: "รอมัดจำ",
  confirmed: "ยืนยันแล้ว",
  arrived: "มาถึงแล้ว",
  completed: "เสร็จ",
  no_show: "ไม่มา",
};

const ACTIONS: Record<string, [string, string, string][]> = {
  confirmed: [["arrived", "ลูกค้ามาถึงแล้ว", "primary"], ["no_show", "ไม่มาตามนัด", "danger"], ["cancelled", "ยกเลิกนัด", "ghost"]],
  arrived: [["completed", "บริการเสร็จ", "ok"], ["confirmed", "ย้อนสถานะ", "ghost"]],
  completed: [["arrived", "ย้อนสถานะ", "ghost"]],
  no_show: [["confirmed", "ย้อนสถานะ", "ghost"]],
  pending_payment: [["cancelled", "ยกเลิกนัด", "ghost"]],
};

const BTN: Record<string, string> = {
  primary: "bg-zinc-900 text-white",
  ok: "bg-green-600 text-white",
  danger: "border border-red-300 text-red-600",
  ghost: "border border-zinc-300 text-zinc-700",
};

const SLOT = 15;
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function Schedule({
  slug,
  shopType,
  timeZone,
  date,
  today,
  bookingDaysAhead,
  initialWalkin,
  opens,
  closes,
  staff,
  staffServices,
  services,
  upcomingBookings,
  bookings,
}: {
  slug: string;
  shopType: ShopType;
  timeZone: string;
  date: string;
  today: string;
  bookingDaysAhead: number;
  initialWalkin: boolean;
  opens: string;
  closes: string;
  staff: { id: string; name: string }[];
  staffServices: { staff_id: string; service_id: string }[];
  services: { id: string; name: string; duration_min: number }[];
  upcomingBookings: UpcomingBooking[];
  bookings: Booking[];
}) {
  const labels = appointmentLabels(shopType);
  const router = useRouter();
  const overviewDialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [scheduleStaffId, setScheduleStaffId] = useState("");
  const [overviewStaffId, setOverviewStaffId] = useState<string | null>(null);
  const [moveStaffId, setMoveStaffId] = useState("");
  const [moveDate, setMoveDate] = useState(date);
  const [moveSlot, setMoveSlot] = useState("");
  const [moveSlotState, setMoveSlotState] = useState<{ key: string; slots: string[] } | null>(null);
  const [walkin, setWalkin] = useState(initialWalkin);
  const [message, setMessage] = useState<string>();
  const [referencePhotoUrl, setReferencePhotoUrl] = useState<{ bookingId: string; url: string }>();
  const [referencePhotoMessage, setReferencePhotoMessage] = useState<{ bookingId: string; message: string }>();
  const [referencePhotoPending, setReferencePhotoPending] = useState(false);
  const [pending, start] = useTransition();
  const startMin = Math.floor(minutes(opens) / 60) * 60;
  const endMin = Math.ceil(minutes(closes) / 60) * 60;
  const rows = (endMin - startMin) / SLOT;
  const localMin = (iso: string) => minutes(formatTime(iso, timeZone));
  const current = bookings.find((b) => b.id === selected);
  const currentId = current?.id;
  const currentStatus = current?.status;
  const overviewStaff = staff.find((member) => member.id === overviewStaffId);
  const staffUpcomingBookings = upcomingBookings.filter((booking) => booking.staff_id === overviewStaffId);
  const moveKey = `${current?.id}|${moveStaffId}|${moveDate}`;
  const moveSlots = moveSlotState?.key === moveKey ? moveSlotState.slots : null;
  const eligibleStaff = current ? staff.filter((s) => staffServices.some((link) => link.staff_id === s.id && link.service_id === current.service_id)) : [];
  const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  const maxBookingDate = (() => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + bookingDaysAhead);
    return d.toISOString().slice(0, 10);
  })();
  const shift = (n: number) => {
    const d = new Date(`${date}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  async function apply(fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) {
    setMessage(undefined);
    const r = await fn();
    if (!r.ok) setMessage(r.message);
    else after?.();
    router.refresh();
  }

  function act(fn: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) {
    start(() => apply(fn, after));
  }

  useEffect(() => {
    if (!currentId || !moveStaffId || !moveDate || !["pending_payment", "confirmed"].includes(currentStatus ?? "")) return;
    let live = true;
    fetchShopRescheduleSlots(slug, currentId, moveStaffId, moveDate).then((slots) => live && setMoveSlotState({ key: moveKey, slots }));
    return () => {
      live = false;
    };
  }, [slug, currentId, currentStatus, moveStaffId, moveDate, moveKey]);

  useEffect(() => {
    const dialog = overviewDialog.current;
    if (!dialog) return;
    if (overviewStaffId && !dialog.open) dialog.showModal();
    else if (!overviewStaffId && dialog.open) dialog.close();
  }, [overviewStaffId]);

  const walkinForm = (
    <WalkinForm
      shopType={shopType}
      staff={staff}
      services={services}
      date={date}
      timeZone={timeZone}
      pending={pending}
      onCancel={() => setWalkin(false)}
      onSubmit={(input) => act(() => addWalkin(slug, input), () => setWalkin(false))}
    />
  );
  const bookingDetails = current ? (
    <div className="grid gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-bold">{current.customers?.display_name ?? current.walkin_name ?? "ลูกค้า walk-in"}</h3>
          {current.customers && (
            <p className="text-sm text-zinc-500">
              มาแล้ว {current.customers.visit_count} ครั้ง
              {current.customers.phone && (
                <>
                  {" · "}
                  <a className="underline" href={`tel:${current.customers.phone}`}>{current.customers.phone}</a>
                </>
              )}
            </p>
          )}
        </div>
        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-semibold">{current.status === "completed" && current.balance_satang > 0 ? `ค้างชำระ ${formatBaht(current.balance_satang)}` : STATUS_LABEL[current.status]}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-zinc-500">{labels.service}</dt><dd className="text-right font-medium">{current.services.name}</dd>
        <dt className="text-zinc-500">{labels.staff}</dt><dd className="text-right font-medium">{staff.find((s) => s.id === current.staff_id)?.name}</dd>
        <dt className="text-zinc-500">เวลา</dt><dd className="text-right font-medium">{formatTime(current.starts_at, timeZone)}–{formatTime(current.ends_at, timeZone)}</dd>
        <dt className="text-zinc-500">ราคา</dt><dd className="text-right font-medium">{formatBaht(current.price_satang)}</dd>
        {(current.status === "completed" || current.paid_satang > 0) && <><dt className="text-zinc-500">ชำระแล้ว</dt><dd className="text-right font-medium">{formatBaht(current.paid_satang)}</dd><dt className="font-semibold">คงเหลือ</dt><dd className="text-right font-bold">{formatBaht(current.balance_satang)}</dd></>}
        <dt className="text-zinc-500">รหัส</dt><dd className="text-right font-mono">{current.code}</dd>
        <dt className="text-zinc-500">ช่องทาง</dt><dd className="text-right">{current.source === "walkin" ? "walk-in" : "จองออนไลน์"}</dd>
      </dl>
      {current.customers?.note && <p className="rounded-xl bg-amber-50 p-3 text-sm">{current.customers.note}</p>}
      {shopType !== "clinic" && current.customer_request && <p className="rounded-xl bg-blue-50 p-3 text-sm"><b>คำขอถึงช่าง:</b> {current.customer_request}</p>}
      {shopType !== "clinic" && current.hasReferencePhoto && (
        <div className="grid gap-2">
          <button
            type="button"
            disabled={referencePhotoPending}
            className="min-h-11 justify-self-start rounded-xl border border-zinc-300 px-3 py-2 text-sm font-semibold disabled:opacity-50"
            onClick={async () => {
              setReferencePhotoPending(true);
              setReferencePhotoMessage(undefined);
              const photo = await getBookingReferencePhoto(slug, current.id);
              if ("url" in photo) setReferencePhotoUrl({ bookingId: current.id, url: photo.url });
              else if ("message" in photo) setReferencePhotoMessage({ bookingId: current.id, message: photo.message });
              setReferencePhotoPending(false);
            }}
          >
            {referencePhotoPending ? "กำลังเปิดรูป…" : referencePhotoUrl?.bookingId === current.id ? "โหลดรูปใหม่" : "ดูรูปอ้างอิง"}
          </button>
          {referencePhotoMessage?.bookingId === current.id && <p role="alert" className="text-sm text-red-700">{referencePhotoMessage.message}</p>}
          {referencePhotoUrl?.bookingId === current.id && <Image unoptimized src={referencePhotoUrl.url} alt="รูปทรงผมอ้างอิงของลูกค้า" width={800} height={600} className="max-h-72 w-full rounded-xl border border-zinc-200 object-contain" referrerPolicy="no-referrer" />}
          {referencePhotoUrl?.bookingId === current.id && <p className="text-xs text-zinc-500">ลิงก์รูปหมดอายุใน 1 นาที</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(ACTIONS[current.status] ?? []).filter(([next]) => !(current.status === "completed" && next === "arrived" && current.hasBalancePayment)).map(([s, label, kind]) => s === "cancelled" ? (
          <ConfirmButton
            key={s}
            title="ยกเลิกนัดนี้?"
            description={`นัดของ ${current.customers?.display_name ?? current.walkin_name ?? "ลูกค้า walk-in"} จะถูกยกเลิกและเปิดเวลานี้ให้คนอื่นจอง ย้อนกลับไม่ได้`}
            confirmLabel="ยกเลิกนัด"
            disabled={pending}
            className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50 ${BTN[kind]}`}
            onConfirm={() => apply(() => setBookingStatus(slug, current.id, s), () => setSelected(null))}
          >
            {label}
          </ConfirmButton>
        ) : (
          <button
            key={s}
            type="button"
            disabled={pending}
            className={`min-h-11 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50 ${BTN[kind]}`}
            onClick={() => act(() => setBookingStatus(slug, current.id, s))}
          >
            {label}
          </button>
        ))}
      </div>
      {current.status === "completed" && current.balance_satang > 0 && (
        <div className="grid gap-2 border-t border-zinc-200 pt-3">
          <h4 className="font-semibold">รับเงินที่ร้าน {formatBaht(current.balance_satang)}</h4>
          {(current.prepaidSessions > 0 || current.prepaidCredit > 0) && (
            <div className="flex flex-wrap gap-2">
              {current.prepaidSessions > 0 && (
                <ConfirmButton
                  title="ใช้คอร์ส 1 ครั้ง?"
                  description={`หักคอร์ส ${current.services.name} 1 ครั้ง (เหลือ ${current.prepaidSessions - 1} ครั้ง) แทนยอดคงเหลือ ${formatBaht(current.balance_satang)}`}
                  confirmLabel="ใช้คอร์ส"
                  tone="brand"
                  disabled={pending}
                  className="min-h-11 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  onConfirm={() => apply(() => payBookingWithPrepaid(slug, current.id, "course"))}
                >
                  ใช้คอร์ส (เหลือ {current.prepaidSessions} ครั้ง)
                </ConfirmButton>
              )}
              {current.prepaidCredit > 0 && (
                <ConfirmButton
                  title={`หักเครดิต ${formatBaht(Math.min(current.prepaidCredit, current.balance_satang))}?`}
                  description={`เครดิตคงเหลือ ${formatBaht(current.prepaidCredit)}${current.prepaidCredit < current.balance_satang ? ` ยังค้างอีก ${formatBaht(current.balance_satang - current.prepaidCredit)} รับเงินส่วนที่เหลือต่อได้` : ""}`}
                  confirmLabel="หักเครดิต"
                  tone="brand"
                  disabled={pending}
                  className="min-h-11 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  onConfirm={() => apply(() => payBookingWithPrepaid(slug, current.id, "credit"))}
                >
                  ใช้เครดิต (มี {formatBaht(current.prepaidCredit)})
                </ConfirmButton>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {([["cash", "รับเงินสด"], ["promptpay", "รับพร้อมเพย์/โอน"]] as const).map(([method, label]) => (
              <ConfirmButton
                key={method}
                title={`${label} ${formatBaht(current.balance_satang)}?`}
                description={`บันทึกว่า ${current.customers?.display_name ?? current.walkin_name ?? "ลูกค้า"} ชำระยอดคงเหลือที่ร้านแล้ว ลูกค้าจะไม่ต้องจ่ายออนไลน์อีก`}
                confirmLabel="บันทึกว่าได้รับเงินแล้ว"
                tone="brand"
                disabled={pending}
                className="min-h-11 rounded-xl border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-50"
                onConfirm={() => apply(() => recordBookingBalance(slug, current.id, method, current.balance_satang))}
              >
                {label}
              </ConfirmButton>
            ))}
          </div>
        </div>
      )}
      {["pending_payment", "confirmed"].includes(current.status) && (
        <div className="grid gap-3 border-t border-zinc-200 pt-3">
          <h4 className="font-semibold">เลื่อนนัด</h4>
          <label className="grid gap-1 text-sm">{labels.staff}
            <Select value={moveStaffId} onChange={(e) => { setMoveStaffId(e.target.value); setMoveSlot(""); }}>
              <option value="">เลือก{labels.staff}</option>
              {eligibleStaff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </label>
          <label className="grid gap-1 text-sm">วันที่ใหม่
            <input type="date" min={today} max={maxBookingDate} className="min-h-11 w-full rounded-xl border border-zinc-300 px-3 text-base" value={moveDate} onChange={(e) => { setMoveDate(e.target.value); setMoveSlot(""); }} />
          </label>
          {moveSlots === null ? (
            <p className="text-sm text-zinc-500">เลือก{labels.staff}และวันที่เพื่อดูเวลาว่าง</p>
          ) : moveSlots.length ? (
            <label className="grid gap-1 text-sm">เวลาใหม่
              <Select value={moveSlot} onChange={(e) => setMoveSlot(e.target.value)}>
                <option value="">เลือกเวลา</option>
                {moveSlots.map((slot) => <option key={slot} value={slot}>{formatTime(slot, timeZone)}</option>)}
              </Select>
            </label>
          ) : (
            <p className="text-sm text-zinc-500">ไม่มีเวลาว่างในวันที่เลือก</p>
          )}
          <button
            type="button"
            disabled={pending || !moveStaffId || !moveSlot}
            className="min-h-11 rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            onClick={() => act(() => rescheduleBookingByShop(slug, current.id, moveStaffId, moveSlot), () => setMoveSlot(""))}
          >
            บันทึกการเลื่อนนัด
          </button>
        </div>
      )}
    </div>
  ) : <p className="text-sm text-zinc-500">แตะนัดในตารางเพื่อดูรายละเอียดและเปลี่ยนสถานะ</p>;
  const panel = walkin ? walkinForm : bookingDetails;
  const visibleStaff = scheduleStaffId ? staff.filter((member) => member.id === scheduleStaffId) : staff;
  const visibleBookings = scheduleStaffId ? bookings.filter((booking) => booking.staff_id === scheduleStaffId) : bookings;
  const orderedBookings = [...visibleBookings].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`?date=${shift(-1)}`} aria-label="วันก่อนหน้า" className="grid size-11 place-items-center rounded-full bg-white text-lg shadow-sm">‹</Link>
        <span className="font-semibold">{date === today ? "วันนี้ · " : ""}{formatDate(date, timeZone)}</span>
        <Link href={`?date=${shift(1)}`} aria-label="วันถัดไป" className="grid size-11 place-items-center rounded-full bg-white text-lg shadow-sm">›</Link>
        <label className="flex min-h-11 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium">
          เลือกวัน
          <input type="date" aria-label="เลือกวันที่ดูตารางนัด" value={date} onChange={(event) => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) router.push(`?date=${encodeURIComponent(event.target.value)}`); }} className="min-h-11 min-w-0 bg-transparent" />
        </label>
        {staff.length > 1 && (
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium">
            {labels.staff}
            <Select variant="inline" aria-label={`กรองตารางนัดตาม${labels.staff}`} value={scheduleStaffId} onChange={(event) => { setScheduleStaffId(event.target.value); setSelected(null); }}>
              <option value="">ทุกคน</option>
              {staff.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
            </Select>
          </label>
        )}
        {date !== today && <Link href="?" className="inline-flex min-h-11 items-center px-2 text-sm underline">กลับวันนี้</Link>}
        <span className="flex-1" />
        <span className="text-sm text-zinc-500">{visibleBookings.length} นัด</span>
        <button type="button" className="min-h-11 rounded-xl bg-zinc-900 px-4 text-sm font-semibold text-white" onClick={() => { setWalkin(true); setSelected(null); }}>
          + walk-in
        </button>
      </div>

      {message && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{message}</p>}

      <details className="rounded-2xl border border-zinc-200 bg-white p-4">
        <summary className="min-h-11 cursor-pointer font-semibold">ดูนัดล่วงหน้าแยกตาม{labels.staff}</summary>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {staff.map((member) => {
            const count = upcomingBookings.filter((booking) => booking.staff_id === member.id).length;
            return (
              <button key={member.id} type="button" onClick={() => setOverviewStaffId(member.id)} className="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-zinc-200 px-4 py-3 text-left">
                <span className="min-w-0"><span className="block truncate font-semibold">{member.name}</span><span className="block text-sm text-zinc-500">{count} นัดที่กำลังจะมาถึง</span></span>
                <span className="shrink-0 text-sm font-semibold underline">ดูภาพรวม</span>
              </button>
            );
          })}
          {!staff.length && <p className="text-sm text-zinc-500">ยังไม่มี{labels.staff} กรุณาติดต่อเจ้าของร้านเพื่อตั้งค่า{labels.staff}</p>}
        </div>
      </details>

      <dialog
        ref={overviewDialog}
        aria-labelledby="staff-booking-overview-title"
        onClose={() => setOverviewStaffId(null)}
        className={`${modalClass} max-w-xl`}
      >
        <div className="grid gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="staff-booking-overview-title" className="text-lg font-bold">นัดล่วงหน้า · {overviewStaff?.name}</h2>
              <p className="text-sm text-zinc-500">{staffUpcomingBookings.length} นัดที่กำลังจะมาถึง</p>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => setOverviewStaffId(null)}
              className="min-h-11 shrink-0 rounded-xl border border-zinc-300 px-3 text-sm font-semibold"
            >
              ปิด
            </button>
          </div>
          {staffUpcomingBookings.length ? (
            <ol className="grid gap-2">
              {staffUpcomingBookings.map((booking) => (
                <li key={booking.id} className="rounded-xl border border-zinc-200 p-3">
                  <p className="font-semibold">{formatDate(booking.starts_at, timeZone)} · {formatTime(booking.starts_at, timeZone)}–{formatTime(booking.ends_at, timeZone)}</p>
                  <p className="text-sm">{booking.customers[0]?.display_name ?? booking.walkin_name ?? "ลูกค้า walk-in"}</p>
                  <p className="text-sm text-zinc-500">{booking.services[0]?.name ?? "ไม่ระบุบริการ"} · {STATUS_LABEL[booking.status] ?? booking.status}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="rounded-xl bg-zinc-50 p-4 text-sm text-zinc-500">ยังไม่มีนัดล่วงหน้าของ{labels.staff}คนนี้</p>
          )}
        </div>
      </dialog>

      <section className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px] xl:hidden" aria-label="นัดตามเวลา">
        <div className="grid content-start gap-2">
          {walkin && <aside className="rounded-2xl bg-white p-4 shadow-sm md:hidden">{walkinForm}</aside>}
          {!visibleBookings.length && !walkin && (
            <p className="rounded-2xl bg-white p-4 text-sm text-zinc-500">{scheduleStaffId ? `ไม่มีนัดของ${labels.staff}ที่เลือกในวันที่เลือก` : date === today ? "วันนี้ยังไม่มีนัด" : "วันที่เลือกยังไม่มีนัด"}</p>
          )}
          {!staff.length && <p className="rounded-2xl bg-white p-4 text-sm text-zinc-500">ยังไม่มี{labels.staff} เพิ่มที่หน้า{labels.staff}</p>}
          {orderedBookings.map((b) => {
            const name = b.customers?.display_name ?? b.walkin_name ?? "ลูกค้า walk-in";
            const selectedBooking = selected === b.id && !walkin;
            return (
              <div key={b.id}>
                <button
                  type="button"
                  onClick={() => { setSelected(b.id); setMoveStaffId(b.staff_id); setMoveDate(localDay(b.starts_at)); setMoveSlot(""); setWalkin(false); }}
                  aria-expanded={selectedBooking}
                  className={`flex w-full items-center gap-3 rounded-2xl border-l-4 bg-white p-4 text-left shadow-sm ${selectedBooking ? "ring-2 ring-zinc-900" : ""} ${b.status === "completed" ? "border-green-600" : b.status === "no_show" ? "border-red-400" : b.status === "arrived" ? "border-blue-600" : "border-zinc-900"}`}
                >
                  <span className="w-12 shrink-0 text-sm font-semibold">{formatTime(b.starts_at, timeZone)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{name}</span>
                    <span className="block truncate text-sm text-zinc-500">{b.services.name} · {staff.find((s) => s.id === b.staff_id)?.name}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-1 text-xs font-medium">{b.status === "completed" && b.balance_satang > 0 ? `ค้างชำระ ${formatBaht(b.balance_satang)}` : STATUS_LABEL[b.status] ?? b.status}</span>
                </button>
                {selectedBooking && <aside className="mt-2 rounded-2xl bg-white p-4 shadow-sm md:hidden">{bookingDetails}</aside>}
              </div>
            );
          })}
        </div>
        <aside className="hidden rounded-2xl bg-white p-4 shadow-sm md:block">{panel}</aside>
      </section>

      <div className="hidden gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start">
        <div className="overflow-x-auto rounded-2xl bg-white p-3 shadow-sm">
          <div
            className="grid min-w-[480px] gap-x-1"
            style={{ gridTemplateColumns: `44px repeat(${Math.max(visibleStaff.length, 1)}, minmax(0,1fr))`, gridTemplateRows: `auto repeat(${rows}, 14px)` }}
          >
            <div />
            {visibleStaff.map((s) => (
              <div key={s.id} className="pb-2 text-center text-sm font-semibold">{s.name}</div>
            ))}
            {Array.from({ length: rows / 4 }, (_, i) => (
              <div key={i} className="-translate-y-2 text-xs text-zinc-400" style={{ gridColumn: 1, gridRow: `${i * 4 + 2} / span 4` }}>
                {hhmm(startMin + i * 60)}
              </div>
            ))}
            {Array.from({ length: rows / 4 }, (_, i) =>
              visibleStaff.map((s, c) => (
                <div key={`${i}-${s.id}`} className="border-t border-zinc-100" style={{ gridColumn: c + 2, gridRow: `${i * 4 + 2} / span 4` }} />
              )),
            )}
            {visibleBookings.map((b) => {
              const col = visibleStaff.findIndex((s) => s.id === b.staff_id);
              if (col < 0) return null;
              const from = Math.max(localMin(b.starts_at), startMin);
              const to = Math.min(localMin(b.ends_at) || 24 * 60, endMin);
              const r0 = Math.floor((from - startMin) / SLOT) + 2;
              const span = Math.max(1, Math.ceil((to - from) / SLOT));
              const name = b.customers?.display_name ?? b.walkin_name ?? "walk-in";
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => { setSelected(b.id); setMoveStaffId(b.staff_id); setMoveDate(localDay(b.starts_at)); setMoveSlot(""); setWalkin(false); }}
                  aria-pressed={selected === b.id}
                  className={`z-10 my-px overflow-hidden rounded-lg border-l-4 px-2 py-1 text-left text-xs ${
                    b.status === "completed" ? "border-green-600 bg-green-50" : b.status === "no_show" ? "border-red-400 bg-red-50 opacity-60" : b.status === "arrived" ? "border-blue-600 bg-blue-50" : "border-zinc-900 bg-zinc-100"
                  } ${selected === b.id ? "ring-2 ring-zinc-900" : ""}`}
                  style={{ gridColumn: col + 2, gridRow: `${r0} / span ${span}` }}
                >
                  <b className="block truncate">{name}</b>
                  <span className="block truncate text-zinc-600">{b.services.name}</span>
                </button>
              );
            })}
          </div>
          {!staff.length && <p className="p-4 text-sm text-zinc-500">ยังไม่มี{labels.staff} เพิ่มที่หน้า{labels.staff}</p>}
        </div>
        <aside className="rounded-2xl bg-white p-4 shadow-sm">{panel}</aside>
      </div>
    </div>
  );
}

function WalkinForm({
  shopType,
  staff,
  services,
  date,
  timeZone,
  pending,
  onCancel,
  onSubmit,
}: {
  shopType: ShopType;
  staff: { id: string; name: string }[];
  services: { id: string; name: string; duration_min: number }[];
  date: string;
  timeZone: string;
  pending: boolean;
  onCancel: () => void;
  onSubmit: (input: { staffId: string; serviceId: string; startsAt: string; name: string }) => void;
}) {
  const labels = appointmentLabels(shopType);
  const now = new Date();
  const [staffId, setStaffId] = useState(staff[0]?.id ?? "");
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  const [time, setTime] = useState(formatTime(new Date(Math.ceil(now.getTime() / 900000) * 900000).toISOString(), timeZone));
  const [name, setName] = useState("");
  const input = "min-h-11 w-full rounded-xl border border-zinc-300 px-3 text-base";
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ staffId, serviceId, startsAt: zonedTime(date, time, timeZone).toISOString(), name });
      }}
    >
      <h3 className="font-bold">เพิ่มลูกค้า walk-in</h3>
      <label className="grid gap-1 text-sm">{labels.staff}
        <Select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </label>
      <label className="grid gap-1 text-sm">{labels.service}
        <Select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.duration_min} นาที</option>)}
        </Select>
      </label>
      <label className="grid gap-1 text-sm">เวลาเริ่ม
        <input type="time" step={900} className={input} value={time} onChange={(e) => setTime(e.target.value)} required />
      </label>
      <label className="grid gap-1 text-sm">ชื่อลูกค้า (ไม่บังคับ)
        <input className={input} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="flex gap-2">
        <button disabled={pending || !staffId || !serviceId} className="min-h-11 rounded-xl bg-zinc-900 px-4 font-semibold text-white disabled:opacity-50">เพิ่มลงตาราง</button>
        <button type="button" className="min-h-11 rounded-xl border border-zinc-300 px-4" onClick={onCancel}>ยกเลิก</button>
      </div>
    </form>
  );
}
