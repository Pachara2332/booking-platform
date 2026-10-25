"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { BottomBar, Chip, Choice, ContactFields, PrimaryButton } from "@/components/customer";
import { formatBaht } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/format";
import { book, fetchSlots } from "./actions";
import { PaymentPanel } from "./payment-panel";

type Service = { id: string; name: string; description: string | null; duration_min: number; price_satang: number; deposit_satang: number };
type Staff = { id: string; name: string; title: string | null; serviceIds: string[] };

const STEPS = ["บริการ", "ช่าง", "วันเวลา", "ยืนยัน"];
const WEEKDAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const MONTH_FORMAT = new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });

export function BookingFlow({
  slug,
  timeZone,
  services,
  staff,
  dates,
  cancelHours,
  depositsEnabled,
}: {
  slug: string;
  timeZone: string;
  services: Service[];
  staff: Staff[];
  dates: { date: string; open: boolean }[];
  cancelHours: number;
  depositsEnabled: boolean;
}) {
  const [step, setStep] = useState(0);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [date, setDate] = useState(dates.find((d) => d.open)?.date ?? dates[0]?.date);
  const [slotState, setSlotState] = useState<{ key: string; slots: string[] } | null>(null);
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [contact, setContact] = useState({ name: "", phone: "", consent: false });
  const [errors, setErrors] = useState<Record<string, string>>();
  const [message, setMessage] = useState<string>();
  const [booked, setBooked] = useState<{ id: string; code: string; status: string; staffId: string }>();
  const [pending, start] = useTransition();

  const service = services.find((s) => s.id === serviceId);
  const stylist = staff.find((s) => s.id === staffId);
  const bookedStylist = staff.find((s) => s.id === booked?.staffId);
  const eligible = staff.filter((s) => serviceId && s.serviceIds.includes(serviceId));
  const deposit = depositsEnabled && service ? service.deposit_satang : 0;

  const slotKey = `${serviceId}|${staffId}|${date}`;
  const slots = slotState?.key === slotKey ? slotState.slots : null;
  const dateGroups = Array.from(new Set(dates.map((d) => d.date.slice(0, 7))).values()).map((month) => {
    const monthDates = dates.filter((d) => d.date.startsWith(month));
    return {
      month,
      label: MONTH_FORMAT.format(new Date(`${month}-01T00:00:00Z`)),
      offset: new Date(`${monthDates[0].date}T00:00:00Z`).getUTCDay(),
      dates: monthDates,
    };
  });

  useEffect(() => {
    if (step !== 2 || !serviceId || !staffId || !date) return;
    let live = true;
    fetchSlots(slug, serviceId, staffId, date).then((r) => live && setSlotState({ key: `${serviceId}|${staffId}|${date}`, slots: r }));
    return () => {
      live = false;
    };
  }, [step, slug, serviceId, staffId, date]);

  function submit() {
    if (!serviceId || !staffId || !startsAt) return;
    setMessage(undefined);
    start(async () => {
      const r = await book(slug, { serviceId, staffId, startsAt, ...contact });
      if (r.ok) {
        setBooked(r.data);
        return;
      }
      setErrors(r.errors);
      setMessage(r.message);
      if (!r.errors) {
        setStartsAt(null);
        moveToStep(2);
      }
    });
  }

  function moveToStep(nextStep: number) {
    setStep(nextStep);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (booked?.status === "pending_payment" && service) {
    return (
      <section className="grid gap-3">
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">กันคิวไว้ให้แล้ว ชำระมัดจำเพื่อยืนยันการจอง</p>
        {bookedStylist && <p className="text-sm text-zinc-600">ผู้ให้บริการ: {bookedStylist.name}</p>}
        <PaymentPanel
          slug={slug}
          kind="booking"
          refId={booked.id}
          title={`มัดจำ ${service.name}`}
          onPaid={() => setBooked({ ...booked, status: "confirmed" })}
        />
      </section>
    );
  }

  if (booked && service && startsAt) {
    return (
      <section className="grid gap-4 py-4 text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full bg-green-600 text-3xl text-white">✓</div>
        <h2 className="text-xl font-bold">จองสำเร็จ</h2>
        <p className="text-zinc-600">
          {service.name} กับ{bookedStylist?.name ?? stylist?.name ?? "ช่างที่ว่าง"}
          <br />
          {formatDate(startsAt, timeZone)} เวลา {formatTime(startsAt, timeZone)} น.
        </p>
        <p className="mx-auto rounded-lg bg-white px-3 py-1 font-mono text-sm shadow-sm">รหัสการจอง {booked.code}</p>
        {deposit > 0 && <p className="text-sm text-green-700">ได้รับมัดจำ {formatBaht(deposit)} แล้ว</p>}
        <Link href={`/s/${slug}/me`} className="rounded-xl bg-[var(--brand)] px-5 py-3 font-semibold text-white">
          ดูนัดของฉัน / เลื่อน / ยกเลิก
        </Link>
      </section>
    );
  }

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <ol className="flex min-w-0 gap-2 text-xs font-medium text-zinc-500">
        {STEPS.map((s, i) => (
          <li key={s} className={`flex min-w-0 flex-1 flex-col gap-1 ${i === step ? "text-zinc-900" : ""}`}>
            <span className={`h-1 rounded-full ${i <= step ? "bg-[var(--brand)]" : "bg-zinc-200"}`} />
            <button
              type="button"
              disabled={i >= step}
              aria-current={i === step ? "step" : undefined}
              className="text-left disabled:cursor-default"
              onClick={() => moveToStep(i)}
            >
              {s}
            </button>
          </li>
        ))}
      </ol>

      {message && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{message}</p>}

      {step === 0 && (
        <div className="grid gap-3">
          {services.map((s) => (
            <Choice
              key={s.id}
              selected={s.id === serviceId}
              onClick={() => {
                setServiceId(s.id);
                if (staffId && !staff.find((x) => x.id === staffId)?.serviceIds.includes(s.id)) setStaffId(null);
                setStartsAt(null);
              }}
              aside={<span className="font-bold">{formatBaht(s.price_satang)}</span>}
            >
              <div className="font-semibold">{s.name}</div>
              <div className="text-sm text-zinc-500">
                {s.description ? `${s.description} · ` : ""}
                {s.duration_min} นาที
              </div>
            </Choice>
          ))}
          {!services.length && <p className="text-zinc-500">ร้านยังไม่เปิดรับจองออนไลน์</p>}
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-3">
          {!!eligible.length && (
            <Choice selected={staffId === "any"} onClick={() => { setStaffId("any"); setStartsAt(null); }}>
              <div className="font-semibold">ช่างคนไหนก็ได้</div>
              <div className="text-sm text-zinc-500">ระบบเลือกช่างที่รับบริการและยังว่างให้</div>
            </Choice>
          )}
          {eligible.map((s) => (
            <Choice key={s.id} selected={s.id === staffId} onClick={() => { setStaffId(s.id); setStartsAt(null); }}>
              <div className="font-semibold">{s.name}</div>
              {s.title && <div className="text-sm text-zinc-500">{s.title}</div>}
            </Choice>
          ))}
          {!eligible.length && <p className="text-zinc-500">ยังไม่มีช่างที่รับบริการนี้</p>}
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-4">
          <div className="grid gap-4">
            {dateGroups.map((group) => (
              <section key={group.month} className="grid gap-2">
                <h3 className="font-semibold">{group.label}</h3>
                <div className="grid grid-cols-7 gap-1" aria-label={group.label}>
                  {WEEKDAYS.map((weekday) => <span key={weekday} className="py-1 text-center text-xs text-zinc-500">{weekday}</span>)}
                  {Array.from({ length: group.offset }, (_, i) => <span key={`blank-${i}`} aria-hidden="true" />)}
                  {group.dates.map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      aria-label={`${formatDate(d.date, timeZone)}${d.open ? " เปิดให้บริการ" : " ร้านปิด"}`}
                      aria-pressed={d.date === date}
                      disabled={!d.open}
                      onClick={() => { setDate(d.date); setStartsAt(null); }}
                      className={`rounded-xl border-2 px-1.5 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:border-transparent disabled:bg-zinc-100 disabled:text-zinc-400 ${d.date === date ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-zinc-200 bg-white"}`}
                    >
                      {Number(d.date.slice(-2))}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
          {slots === null ? (
            <p className="text-sm text-zinc-500">กำลังโหลดเวลาว่าง…</p>
          ) : slots.length ? (
            <div className="grid grid-cols-4 gap-2">
              {slots.map((s) => (
                <Chip key={s} selected={s === startsAt} onClick={() => setStartsAt(s)}>
                  {formatTime(s, timeZone)}
                </Chip>
              ))}
            </div>
          ) : (
            <p className="text-sm text-zinc-500">วันนี้ไม่มีเวลาว่าง ลองเลือกวันอื่น</p>
          )}
        </div>
      )}

      {step === 3 && service && staffId && startsAt && (
        <div className="grid gap-3">
          <div className="grid min-w-0 gap-1 rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-zinc-500">บริการ</span><b className="min-w-0 break-words text-right">{service.name}</b></div>
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-zinc-500">ช่าง</span><b className="min-w-0 break-words text-right">{stylist?.name ?? "ช่างคนไหนก็ได้"}</b></div>
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-zinc-500">วันเวลา</span><b className="min-w-0 break-words text-right">{formatDate(startsAt, timeZone)} {formatTime(startsAt, timeZone)}</b></div>
            {deposit > 0 && (
              <div className="flex justify-between"><span className="text-zinc-500">มัดจำผ่านพร้อมเพย์</span><b>{formatBaht(deposit)}</b></div>
            )}
            <div className="mt-2 flex justify-between border-t border-dashed border-zinc-200 pt-2"><span>{deposit > 0 ? "คงเหลือจ่ายที่ร้าน" : "ชำระที่ร้าน"}</span><b className="text-[var(--brand)]">{formatBaht(service.price_satang - deposit)}</b></div>
          </div>
          <ContactFields values={contact} errors={errors} onChange={setContact} />
          <p className="text-xs text-zinc-500">
            เลื่อนหรือยกเลิกเองได้ก่อนเวลานัด {cancelHours} ชั่วโมง{deposit > 0 ? " · ยกเลิกทันเวลาคืนมัดจำ ไม่มาตามนัดไม่คืนมัดจำ" : ""}
          </p>
        </div>
      )}

      <BottomBar>
        {step > 0 && (
          <button type="button" className="rounded-xl border border-zinc-300 px-4 py-3 font-medium" onClick={() => moveToStep(step - 1)}>
            ย้อนกลับ
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-zinc-600">
            {[service?.name, stylist?.name ?? (staffId === "any" ? "ช่างคนไหนก็ได้" : ""), startsAt && formatTime(startsAt, timeZone)].filter(Boolean).join(" · ") || "เลือกบริการ"}
          </p>
          {service && (
            <p className="text-[11px] leading-4 font-medium text-zinc-800">
              {deposit > 0
                ? `รวม ${formatBaht(service.price_satang)} · มัดจำ ${formatBaht(deposit)} · เหลือ ${formatBaht(service.price_satang - deposit)}`
                : `ชำระที่ร้าน ${formatBaht(service.price_satang)}`}
            </p>
          )}
        </div>
        {step < 3 ? (
          <PrimaryButton
            disabled={(step === 0 && !serviceId) || (step === 1 && !staffId) || (step === 2 && !startsAt)}
            onClick={() => { setMessage(undefined); moveToStep(step + 1); }}
          >
            ถัดไป
          </PrimaryButton>
        ) : (
          <PrimaryButton disabled={pending} onClick={submit}>
            {pending ? "กำลังจอง…" : deposit > 0 ? "จองและชำระมัดจำ" : "ยืนยันการจอง"}
          </PrimaryButton>
        )}
      </BottomBar>
    </section>
  );
}
