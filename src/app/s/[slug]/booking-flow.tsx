"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Image from "next/image";
import { BottomBar, Chip, Choice, ContactFields, emptyContact, PrimaryButton } from "@/components/customer";
import type { SavedContact } from "@/lib/customer";
import type { ShopType } from "@/lib/auth";
import { formatBaht } from "@/lib/money";
import { appointmentLabels, formatDate, formatTime } from "@/lib/format";
import { getSlotFeedback } from "@/lib/booking/slot-feedback";
import { groupServicesByCategory } from "@/lib/service-categories";
import { ForgetDeviceButton } from "./forget-device";
import { Icon } from "@/components/icons";
import { book, fetchSlots, findNextSlot } from "./actions";
import { PaymentPanel } from "./payment-panel";
import { CancelPolicy, cancelRule } from "./cancel-policy";

type Service = { id: string; name: string; category: string | null; description: string | null; duration_min: number; price_satang: number; deposit_satang: number; accepts_reference_photo: boolean; photo_url: string | null };
type Staff = { id: string; name: string; title: string | null; serviceIds: string[] };

const STEPS = ["บริการ", "ช่าง", "วันเวลา", "ยืนยัน"];
const WEEKDAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const MONTH_FORMAT = new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
const PERIODS = [["เช้า", 0], ["บ่าย", 12], ["เย็น", 17]] as const;

async function compressReferencePhoto(file: File) {
  if (!file.type.startsWith("image/") || file.size > 20_971_520) throw new Error("เลือกรูปภาพขนาดไม่เกิน 20 MB");
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 40_000_000) throw new Error("รูปมีความละเอียดสูงเกินไป กรุณาเลือกรูปอื่น");
    const longest = Math.max(bitmap.width, bitmap.height);
    const initialScale = Math.min(1, 1600 / longest);
    for (const dimensionScale of [initialScale, initialScale * 0.8, initialScale * 0.64]) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * dimensionScale);
      canvas.height = Math.round(bitmap.height * dimensionScale);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("เปิดรูปไม่สำเร็จ กรุณาเลือกรูป JPG, PNG หรือ WebP");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.82, 0.72, 0.62]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= 1_850_000) return new File([blob], "hair-reference.jpg", { type: "image/jpeg" });
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error("ลดขนาดรูปไม่สำเร็จ กรุณาเลือกรูปอื่น");
}

export function BookingFlow({
  slug,
  shopType,
  timeZone,
  services,
  staff,
  dates,
  cancelHours,
  cancelPolicy,
  depositsEnabled,
  saved,
}: {
  slug: string;
  shopType: ShopType;
  timeZone: string;
  services: Service[];
  staff: Staff[];
  dates: { date: string; open: boolean }[];
  cancelHours: number;
  cancelPolicy: string | null;
  depositsEnabled: boolean;
  saved: SavedContact | null;
}) {
  const labels = appointmentLabels(shopType);
  const steps = [labels.service, labels.staff, "วันเวลา", "ยืนยัน"];
  const [step, setStep] = useState(0);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [date, setDate] = useState(dates.find((d) => d.open)?.date ?? dates[0]?.date);
  const autoDate = useRef(true);
  const [slotState, setSlotState] = useState<{ key: string; status: "loading" | "ready" | "rate_limited" | "error"; slots: string[] } | null>(null);
  const [slotAttempt, setSlotAttempt] = useState(0);
  const [nextSlotState, setNextSlotState] = useState<"idle" | "loading" | "unavailable" | "rate_limited" | "error">("idle");
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [contact, setContact] = useState(() => emptyContact(saved));
  const [customerRequest, setCustomerRequest] = useState("");
  const [referencePhoto, setReferencePhoto] = useState<File | null>(null);
  const [referencePhotoUrl, setReferencePhotoUrl] = useState<string>();
  const referencePhotoUrlRef = useRef<string | undefined>(undefined);
  const referencePhotoInputRef = useRef<HTMLInputElement>(null);
  const [photoError, setPhotoError] = useState<string>();
  const [photoPending, setPhotoPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>();
  const [message, setMessage] = useState<string>();
  const [booked, setBooked] = useState<{ id: string; code: string; status: string; staffId: string }>();
  const [shareMessage, setShareMessage] = useState("");
  const [pending, start] = useTransition();

  const service = services.find((s) => s.id === serviceId);
  const serviceGroups = groupServicesByCategory(services);
  const stylist = staff.find((s) => s.id === staffId);
  const bookedStylist = staff.find((s) => s.id === booked?.staffId);
  const eligible = staff.filter((s) => serviceId && s.serviceIds.includes(serviceId));
  const visibleStepIndexes = serviceId && eligible.length === 1 ? [0, 2, 3] : [0, 1, 2, 3];
  const visibleStep = Math.max(visibleStepIndexes.indexOf(step), 0);
  const deposit = depositsEnabled && service ? service.deposit_satang : 0;

  const slotKey = `${serviceId}|${staffId}|${date}|${slotAttempt}`;
  const slotView = slotState?.key === slotKey ? slotState : null;
  const slots = slotView?.status === "ready" ? slotView.slots : null;
  const slotFeedbackState = slotView?.status === "rate_limited" ? "rate_limited" : slotView?.status === "error" ? "error" : "loading";
  const slotFeedback = date ? getSlotFeedback(slotFeedbackState, date, timeZone) : { message: "ร้านยังไม่มีวันที่เปิดรับจองในช่วงนี้", canRetry: false };
  const dateStripRef = useRef<HTMLDivElement>(null);
  const flowRef = useRef<HTMLElement>(null);
  const slotPeriods = PERIODS.map(([label, from], i) => ({
    label,
    slots: (slots ?? []).filter((at) => {
      const hour = Number(formatTime(at, timeZone).slice(0, 2));
      return hour >= from && hour < (PERIODS[i + 1]?.[1] ?? 24);
    }),
  })).filter((period) => period.slots.length);

  useEffect(() => {
    dateStripRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [date, step]);

  useEffect(() => {
    if (step !== 2 || !serviceId || !staffId || !date) return;
    let live = true;
    fetchSlots(slug, serviceId, staffId, date).then((result) => {
      if (!live) return;
      const later = autoDate.current && result.status === "ready" && !result.slots.length ? dates.find((d) => d.open && d.date > date)?.date : undefined;
      if (later) {
        setDate(later);
        return;
      }
      autoDate.current = false;
      setSlotState({
        key: slotKey,
        status: result.status,
        slots: result.status === "ready" ? result.slots : [],
      });
    }).catch(() => {
      if (live) setSlotState({ key: slotKey, status: "error", slots: [] });
    });
    return () => {
      live = false;
    };
  }, [step, slug, serviceId, staffId, date, slotKey, dates]);

  useEffect(() => () => {
    if (referencePhotoUrlRef.current) URL.revokeObjectURL(referencePhotoUrlRef.current);
  }, []);

  function setReferencePhotoPreview(file: File | null) {
    if (referencePhotoUrlRef.current) URL.revokeObjectURL(referencePhotoUrlRef.current);
    if (!file && referencePhotoInputRef.current) referencePhotoInputRef.current.value = "";
    const url = file ? URL.createObjectURL(file) : undefined;
    referencePhotoUrlRef.current = url;
    setReferencePhotoUrl(url);
    setReferencePhoto(file);
  }

  function submit() {
    if (!serviceId || !staffId || !startsAt) return;
    setMessage(undefined);
    start(async () => {
      const input = new FormData();
      input.set("serviceId", serviceId);
      input.set("staffId", staffId);
      input.set("startsAt", startsAt);
      input.set("name", contact.name);
      input.set("phone", contact.useSaved ? "" : contact.phone);
      input.set("useSavedPhone", contact.useSaved ? "true" : "false");
      input.set("rememberContact", contact.remember ? "true" : "false");
      input.set("consent", contact.consent ? "true" : "false");
      if (shopType !== "clinic") {
        input.set("customerRequest", customerRequest);
        if (referencePhoto) input.set("referencePhoto", referencePhoto);
      }
      const r = await book(slug, input);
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
    if (nextStep === 0) window.scrollTo({ top: 0, behavior: "smooth" });
    else flowRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function shareBooking() {
    if (!booked || !service || !startsAt) return;
    setShareMessage("");
    const summary = [
      `นัดหมาย: ${service.name}`,
      `${labels.staff}: ${bookedStylist?.name ?? stylist?.name ?? `${labels.staff}ที่ว่าง`}`,
      `${formatDate(startsAt, timeZone)} เวลา ${formatTime(startsAt, timeZone)} น.`,
      `รหัสการจอง ${booked.code}`,
      `หน้าร้าน: ${window.location.origin}/s/${encodeURIComponent(slug)}`,
    ].join("\n");
    try {
      if (navigator.share) {
        try {
          await navigator.share({ title: "รายละเอียดการจอง", text: summary });
          setShareMessage("แชร์รายละเอียดนัดแล้ว");
          return;
        } catch (error) {
          if (error && typeof error === "object" && "name" in error && error.name === "AbortError") return;
        }
      }
      await navigator.clipboard.writeText(summary);
      setShareMessage("คัดลอกรายละเอียดนัดแล้ว");
    } catch {
      setShareMessage("แชร์ไม่สำเร็จ กรุณาลองอีกครั้ง");
    }
  }

  function findNextAvailableSlot() {
    if (!serviceId || !staffId || !date) return;
    setNextSlotState("loading");
    findNextSlot(slug, serviceId, staffId, date).then((result) => {
      if (result.status === "found") {
        setDate(result.date);
        setStartsAt(result.startsAt);
        setNextSlotState("idle");
        moveToStep(3);
        return;
      }
      setNextSlotState(result.status);
    }).catch(() => setNextSlotState("error"));
  }

  if (booked?.status === "pending_payment" && service) {
    return (
      <section className="grid gap-3">
        <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">กันคิวไว้ให้แล้ว ชำระมัดจำเพื่อยืนยันการจอง</p>
        {bookedStylist && <p className="text-base text-stone">{labels.staff} {bookedStylist.name}</p>}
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
      <section className="grid gap-5 py-8 text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full bg-[var(--brand)] text-white"><Icon name="check" className="size-8" /></div>
        <div className="grid gap-1">
          <h2 className="text-2xl font-bold">จองแล้ว</h2>
          <p className="text-stone">{formatDate(startsAt, timeZone)} · {formatTime(startsAt, timeZone)} น.</p>
        </div>
        <dl className="grid gap-2 rounded-2xl border border-hairline bg-white p-4 text-left">
          <div className="flex justify-between gap-3"><dt className="text-stone">{labels.service}</dt><dd className="text-right font-semibold">{service.name}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-stone">{labels.staff}</dt><dd className="text-right">{bookedStylist?.name ?? stylist?.name ?? `${labels.staff}ที่ว่าง`}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-stone">รหัสการจอง</dt><dd className="font-mono font-semibold">{booked.code}</dd></div>
          {deposit > 0 && <div className="flex justify-between gap-3"><dt className="text-stone">มัดจำ</dt><dd className="text-right text-green-700">ได้รับ {formatBaht(deposit)} แล้ว</dd></div>}
        </dl>
        <Link href={`/s/${slug}/me`} className="flex min-h-12 items-center justify-center rounded-full bg-night px-5 font-semibold text-white">
          ดูนัดของฉัน / เลื่อน / ยกเลิก
        </Link>
        <button type="button" onClick={shareBooking} className="min-h-12 rounded-full border border-zinc-300 bg-white px-5 font-semibold">
          แชร์รายละเอียดนัด
        </button>
        <p aria-live="polite" className="text-sm text-stone">{shareMessage}</p>
      </section>
    );
  }

  return (
    <section ref={flowRef} className={`grid min-w-0 scroll-mt-4 grid-cols-[minmax(0,1fr)] content-start gap-4 ${step > 0 ? "min-h-dvh" : ""}`}>
      <p aria-live="polite" className="sr-only">
        {visibleStep < visibleStepIndexes.length - 1
          ? `ขั้นตอนที่ ${visibleStep + 1} จาก ${visibleStepIndexes.length} · เหลืออีก ${visibleStepIndexes.length - visibleStep - 1} ขั้นตอน`
          : "ขั้นตอนสุดท้าย · ตรวจสอบข้อมูลก่อนยืนยัน"}
      </p>
      <ol className="flex min-w-0 gap-2 text-sm font-medium text-stone">
        {visibleStepIndexes.map((stepIndex, i) => (
          <li key={STEPS[stepIndex]} className={`flex min-w-0 flex-1 flex-col gap-1 ${i === visibleStep ? "text-night" : ""}`}>
            <span className={`h-1 rounded-full ${i <= visibleStep ? "bg-[var(--brand)]" : "bg-hairline"}`} />
            <button
              type="button"
              disabled={i >= visibleStep}
              aria-current={stepIndex === step ? "step" : undefined}
              className="text-left disabled:cursor-default"
              onClick={() => moveToStep(stepIndex)}
            >
              {steps[stepIndex]}
            </button>
          </li>
        ))}
      </ol>

      {message && <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">{message}</p>}

      {step === 0 && (
        <div className="grid gap-5">
          {serviceGroups.map((group) => (
            <section key={group.category} className="grid" aria-label={group.category}>
              <h2 className="border-b border-hairline pb-2 text-lg font-bold">{group.category}</h2>
              {group.services.map((s) => (
                <Choice
                  key={s.id}
                  selected={s.id === serviceId}
                  onClick={() => {
                    if (serviceId !== s.id) {
                      setCustomerRequest("");
                      setReferencePhotoPreview(null);
                      setPhotoError(undefined);
                      setNextSlotState("idle");
                    }
                    setServiceId(s.id);
                    const eligibleStaff = staff.filter((x) => x.serviceIds.includes(s.id));
                    if (eligibleStaff.length === 1) setStaffId(eligibleStaff[0].id);
                    else setStaffId(null);
                    setStartsAt(null);
                  }}
                  aside={<span className="font-semibold">{formatBaht(s.price_satang)}</span>}
                  media={s.photo_url && <Image unoptimized src={s.photo_url} alt="" width={64} height={64} className="size-16 shrink-0 rounded-xl object-cover" />}
                >
                  <div className="font-semibold">{s.name}</div>
                  <div className="text-sm text-stone">{s.duration_min} นาที</div>
                  {s.description && <div className="line-clamp-2 text-sm text-stone">{s.description}</div>}
                </Choice>
              ))}
            </section>
          ))}
          {!services.length && <p className="text-stone">ร้านยังไม่เปิดรับจองออนไลน์</p>}
          {service && shopType !== "clinic" && (
            <section className="grid gap-3 rounded-2xl border border-hairline bg-white p-4">
              <label htmlFor="customer-request" className="grid gap-1 text-base font-semibold">
                {service.accepts_reference_photo ? "บอกช่างว่าต้องการทรงไหน" : "รายละเอียดเพิ่มเติมถึงช่าง"}
                <textarea
                  id="customer-request"
                  value={customerRequest}
                  onChange={(event) => setCustomerRequest(event.target.value.slice(0, 500))}
                  maxLength={500}
                  rows={3}
                  placeholder={service.accepts_reference_photo ? "เช่น รองทรงต่ำ ด้านข้างเปิดเบอร์ 1 ด้านบนขอเก็บความยาว" : "รายละเอียดที่อยากให้ช่างทราบ (ไม่บังคับ)"}
                  className="min-h-24 rounded-xl border border-zinc-300 px-3 py-3 text-base font-normal focus:border-[var(--brand)] focus:outline-none"
                />
              </label>
              {customerRequest.length > 400 && <p className="text-sm text-stone">{customerRequest.length}/500 ตัวอักษร</p>}
              {service.accepts_reference_photo && (
                <div className="grid gap-2">
                  <label htmlFor="reference-photo" className="text-base font-semibold">แนบรูปทรงผมที่ชอบ (ไม่บังคับ)</label>
                  <input
                    id="reference-photo"
                    ref={referencePhotoInputRef}
                    type="file"
                    accept="image/*"
                    disabled={photoPending}
                    onChange={async (event) => {
                      const input = event.currentTarget;
                      const file = input.files?.[0];
                      if (!file) return;
                      setErrors((current) => {
                        if (!current?.referencePhoto) return current;
                        const next = { ...current };
                        delete next.referencePhoto;
                        return Object.keys(next).length ? next : undefined;
                      });
                      setPhotoPending(true);
                      setPhotoError(undefined);
                      try {
                        setReferencePhotoPreview(await compressReferencePhoto(file));
                      } catch (error) {
                        setReferencePhotoPreview(null);
                        setPhotoError(error instanceof Error ? error.message : "เตรียมรูปไม่สำเร็จ กรุณาลองอีกครั้ง");
                        input.value = "";
                      } finally {
                        setPhotoPending(false);
                      }
                    }}
                    className="min-h-12 w-full rounded-xl border border-zinc-300 bg-white p-2 text-base file:mr-3 file:min-h-9 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:font-medium"
                  />
                  {photoPending && <p role="status" className="text-base text-zinc-600">กำลังเตรียมรูป…</p>}
                  {photoError && <p role="alert" className="text-base text-red-700">{photoError}</p>}
                  {errors?.referencePhoto && <p role="alert" className="text-base text-red-700">{errors.referencePhoto}</p>}
                  {referencePhoto && referencePhotoUrl && (
                    <div className="flex items-center gap-3">
                      <Image unoptimized src={referencePhotoUrl} alt="ตัวอย่างทรงผมที่แนบ" width={80} height={80} className="size-20 rounded-xl border border-zinc-200 object-cover" />
                      <div className="grid gap-1 text-base text-zinc-700">
                        <span>แนบรูปแล้ว · {(referencePhoto.size / 1024).toFixed(0)} KB</span>
                        <button type="button" className="min-h-11 text-left font-medium text-red-700 underline" onClick={() => { setReferencePhotoPreview(null); setPhotoError(undefined); }}>
                          เอารูปออก
                        </button>
                      </div>
                    </div>
                  )}
                  <p className="text-sm text-stone">รูปนี้จะเห็นเฉพาะร้าน และลบอัตโนมัติเมื่อยกเลิกนัดหรือ 30 วันหลังวันนัด</p>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-3">
          <h2 className="text-lg font-bold">เลือก{labels.staff}</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {!!eligible.length && (
              <StaffButton name="ใครก็ได้" title={`${labels.staff}ที่ว่าง`} selected={staffId === "any"} onClick={() => { setStaffId("any"); setStartsAt(null); setNextSlotState("idle"); }}>
                <Icon name="users" className="size-7" />
              </StaffButton>
            )}
            {eligible.map((s) => (
              <StaffButton key={s.id} name={s.name} title={s.title === "เจ้าของร้าน · ช่าง" ? `เจ้าของร้าน · ${labels.staff}` : s.title} selected={s.id === staffId} onClick={() => { setStaffId(s.id); setStartsAt(null); setNextSlotState("idle"); }}>
                {s.name.replace(/^ช่าง\s*/, "").replace(/^[เแโใไ]/, "").slice(0, 1) || s.name.slice(0, 1)}
              </StaffButton>
            ))}
          </div>
          {!eligible.length && <p className="text-stone">ยังไม่มี{labels.staff}ที่รับ{labels.service}นี้</p>}
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-5">
          <div className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-bold">เลือกวัน</h2>
                {date && <p className="text-sm text-stone">{MONTH_FORMAT.format(new Date(`${date}T00:00:00Z`))}</p>}
              </div>
              <button type="button" disabled={nextSlotState === "loading"} onClick={findNextAvailableSlot} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-zinc-300 bg-white px-4 text-base font-medium disabled:opacity-60">
                <Icon name="clock" className="size-4" />{nextSlotState === "loading" ? "กำลังหา…" : "คิวว่างเร็วสุด"}
              </button>
            </div>
            {nextSlotState === "unavailable" && <p role="status" className="text-base text-stone">ไม่พบคิวว่างตั้งแต่วันที่เลือก ลองเลือกวันอื่นหรือโทรหาร้าน</p>}
            {nextSlotState === "rate_limited" && <p role="alert" className="text-base text-amber-800">ค้นหาถี่เกินไป รอสักครู่แล้วลองใหม่</p>}
            {nextSlotState === "error" && <p role="alert" className="text-base text-red-700">ค้นหาไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่</p>}
            <div ref={dateStripRef} className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
              {dates.map((d) => {
                const day = new Date(`${d.date}T00:00:00Z`);
                const selected = d.date === date;
                return (
                  <button
                    key={d.date}
                    type="button"
                    aria-label={`${formatDate(d.date, timeZone)}${d.open ? " เปิดให้บริการ" : " ร้านปิด"}`}
                    aria-pressed={selected}
                    disabled={!d.open || nextSlotState === "loading"}
                    onClick={() => { autoDate.current = false; setDate(d.date); setStartsAt(null); setNextSlotState("idle"); }}
                    className={`grid min-w-14 shrink-0 snap-start justify-items-center rounded-2xl border py-2 disabled:cursor-not-allowed disabled:border-transparent disabled:text-zinc-400 ${selected ? "border-night bg-night text-white" : "border-hairline bg-white"}`}
                  >
                    <span className={`text-xs ${selected ? "text-white/70" : "text-stone"}`}>{WEEKDAYS[day.getUTCDay()]}</span>
                    <span className="text-lg leading-6 font-semibold">{d.open ? day.getUTCDate() : "ปิด"}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-3">
            <h2 className="text-lg font-bold">เวลาว่าง</h2>
            {slots === null ? (
              <div className="grid gap-2" aria-live="polite">
                <p role={slotFeedbackState === "error" ? "alert" : "status"} className="text-base text-stone">{slotFeedback.message}</p>
                {slotFeedback.canRetry && <button type="button" className="min-h-11 justify-self-start rounded-full border border-zinc-300 bg-white px-4 font-semibold" onClick={() => setSlotAttempt((attempt) => attempt + 1)}>ลองโหลดอีกครั้ง</button>}
              </div>
            ) : slots.length ? (
              slotPeriods.map((period) => (
                <section key={period.label} className="grid gap-2" aria-label={period.label}>
                  <h3 className="text-sm text-stone">{period.label}</h3>
                  <div className="flex flex-wrap gap-2">
                    {period.slots.map((s) => (
                      <Chip key={s} selected={s === startsAt} onClick={() => setStartsAt(s)}>
                        {formatTime(s, timeZone)}
                      </Chip>
                    ))}
                  </div>
                </section>
              ))
            ) : (
              <p role="status" className="text-base text-stone">{date ? getSlotFeedback("empty", date, timeZone).message : "ร้านยังไม่มีวันที่เปิดรับจองในช่วงนี้"}</p>
            )}
          </div>
        </div>
      )}

      {step === 3 && service && staffId && startsAt && (
        <div className="grid gap-3">
          <h2 className="text-lg font-bold">ตรวจสอบและยืนยัน</h2>
          <div className="grid min-w-0 gap-2 rounded-2xl border border-hairline bg-white p-4">
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-stone">{labels.service}</span><b className="min-w-0 break-words text-right">{service.name}</b></div>
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-stone">{labels.staff}</span><b className="min-w-0 break-words text-right">{stylist?.name ?? `${labels.staff}คนไหนก็ได้`}</b></div>
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-stone">วันเวลา</span><b className="min-w-0 break-words text-right">{formatDate(startsAt, timeZone)} {formatTime(startsAt, timeZone)}</b></div>
            <div className="flex justify-between"><span className="text-stone">ราคาบริการ</span><b>{formatBaht(service.price_satang)}</b></div>
            {deposit > 0 && (
              <div className="flex justify-between"><span className="text-stone">มัดจำชำระออนไลน์</span><b>{formatBaht(deposit)}</b></div>
            )}
            <div className="mt-2 flex justify-between border-t border-dashed border-hairline pt-3"><span>{deposit > 0 ? "ยอดคงเหลือหลังมัดจำ" : "ชำระหลังรับบริการ"}</span><b className="text-[var(--brand)]">{formatBaht(service.price_satang - deposit)}</b></div>
          </div>
          {shopType !== "clinic" && (customerRequest || (service.accepts_reference_photo && referencePhoto)) && (
            <div className="grid gap-1 rounded-2xl border border-hairline bg-white p-4 text-base">
              {customerRequest && <p><b>คำขอถึงช่าง:</b> {customerRequest}</p>}
              {referencePhoto && <p>แนบรูปทรงผมแล้ว</p>}
            </div>
          )}
          <ContactFields slug={slug} saved={saved} values={contact} errors={errors} onChange={setContact} forget={saved?.canForget && <ForgetDeviceButton slug={slug} onForgotten={() => setContact({ ...emptyContact(null), consent: contact.consent })} />} />
          <CancelPolicy rule={cancelRule(shopType, cancelHours, deposit > 0)} policy={cancelPolicy} />
        </div>
      )}

      <BottomBar>
        {step > 0 && (
          <button type="button" aria-label="ย้อนกลับ" disabled={nextSlotState === "loading"} className="grid size-11 shrink-0 place-items-center rounded-full border border-white/25 disabled:opacity-60" onClick={() => moveToStep(visibleStepIndexes[visibleStep - 1] ?? 0)}>
            <Icon name="arrowLeft" className="size-5" />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-white/70">
            {[service?.name, stylist?.name ?? (staffId === "any" ? `${labels.staff}คนไหนก็ได้` : ""), startsAt && formatTime(startsAt, timeZone)].filter(Boolean).join(" · ") || `เลือก${labels.service}`}
          </p>
          {service && (
            <p className="truncate text-base font-semibold">
              {deposit > 0 ? `${formatBaht(service.price_satang)} · มัดจำ ${formatBaht(deposit)}` : formatBaht(service.price_satang)}
            </p>
          )}
        </div>
        {step < 3 ? (
          <PrimaryButton
            disabled={(step === 0 && !serviceId) || (step === 1 && !staffId) || (step === 2 && !startsAt)}
            onClick={() => { setMessage(undefined); if (step === 2) setNextSlotState("idle"); moveToStep(visibleStepIndexes[visibleStep + 1] ?? step + 1); }}
          >
            ถัดไป
          </PrimaryButton>
        ) : (
          <PrimaryButton disabled={pending || photoPending} onClick={submit}>
            {pending ? "กำลังจอง…" : photoPending ? "กำลังเตรียมรูป…" : deposit > 0 ? "จองและชำระมัดจำ" : "ยืนยันการจอง"}
          </PrimaryButton>
        )}
      </BottomBar>
    </section>
  );
}

function StaffButton({ name, title, selected, onClick, children }: { name: string; title: string | null; selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className="grid min-w-0 justify-items-center gap-1.5 rounded-2xl py-2 text-center">
      <span className={`grid size-16 place-items-center rounded-full text-xl font-semibold ${selected ? "bg-[var(--brand)] text-white ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-paper" : "bg-[color-mix(in_srgb,var(--brand)_12%,white)] text-[var(--brand)]"}`}>{children}</span>
      <span className="w-full truncate text-base font-medium">{name}</span>
      {title && <span className="-mt-1 w-full truncate text-xs text-stone">{title}</span>}
    </button>
  );
}
