"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import Image from "next/image";
import { BottomBar, Chip, Choice, ContactFields, emptyContact, PrimaryButton } from "@/components/customer";
import type { SavedContact } from "@/lib/customer";
import { formatBaht } from "@/lib/money";
import { formatDate, formatTime } from "@/lib/format";
import { getSlotFeedback } from "@/lib/booking/slot-feedback";
import { groupServicesByCategory } from "@/lib/service-categories";
import { ForgetDeviceButton } from "./forget-device";
import { book, fetchSlots, findNextSlot } from "./actions";
import { PaymentPanel } from "./payment-panel";

type Service = { id: string; name: string; category: string | null; description: string | null; duration_min: number; price_satang: number; deposit_satang: number; accepts_reference_photo: boolean };
type Staff = { id: string; name: string; title: string | null; serviceIds: string[] };

const STEPS = ["บริการ", "ช่าง", "วันเวลา", "ยืนยัน"];
const WEEKDAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const MONTH_FORMAT = new Intl.DateTimeFormat("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });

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
  timeZone,
  services,
  staff,
  dates,
  cancelHours,
  depositsEnabled,
  saved,
}: {
  slug: string;
  timeZone: string;
  services: Service[];
  staff: Staff[];
  dates: { date: string; open: boolean }[];
  cancelHours: number;
  depositsEnabled: boolean;
  saved: SavedContact | null;
}) {
  const [step, setStep] = useState(0);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [date, setDate] = useState(dates.find((d) => d.open)?.date ?? dates[0]?.date);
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
    fetchSlots(slug, serviceId, staffId, date).then((result) => {
      if (!live) return;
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
  }, [step, slug, serviceId, staffId, date, slotKey]);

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
      input.set("customerRequest", customerRequest);
      if (referencePhoto) input.set("referencePhoto", referencePhoto);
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function shareBooking() {
    if (!booked || !service || !startsAt) return;
    setShareMessage("");
    const summary = [
      `นัดหมาย: ${service.name}`,
      `ช่าง: ${bookedStylist?.name ?? stylist?.name ?? "ช่างที่ว่าง"}`,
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
        <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">กันคิวไว้ให้แล้ว ชำระมัดจำเพื่อยืนยันการจอง</p>
        {bookedStylist && <p className="text-base text-zinc-600">ผู้ให้บริการ: {bookedStylist.name}</p>}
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
        <p className="mx-auto rounded-lg bg-white px-3 py-1 font-mono text-base shadow-sm">รหัสการจอง {booked.code}</p>
        {deposit > 0 && <p className="text-base text-green-700">ได้รับมัดจำ {formatBaht(deposit)} แล้ว</p>}
        <button type="button" onClick={shareBooking} className="min-h-12 rounded-xl border border-[var(--brand)] px-5 py-3 font-semibold text-[var(--brand)]">
          แชร์หรือคัดลอกรายละเอียดนัด
        </button>
        <p aria-live="polite" className="text-sm text-zinc-600">{shareMessage}</p>
        <Link href={`/s/${slug}/me`} className="rounded-xl bg-[var(--brand)] px-5 py-3 font-semibold text-white">
          ดูนัดของฉัน / เลื่อน / ยกเลิก
        </Link>
      </section>
    );
  }

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <p aria-live="polite" className="text-base font-medium text-zinc-700">
        {visibleStep < visibleStepIndexes.length - 1
          ? `ขั้นตอนที่ ${visibleStep + 1} จาก ${visibleStepIndexes.length} · เหลืออีก ${visibleStepIndexes.length - visibleStep - 1} ขั้นตอน`
          : "ขั้นตอนสุดท้าย · ตรวจสอบข้อมูลก่อนยืนยัน"}
      </p>
      <ol className="flex min-w-0 gap-2 text-sm font-medium text-zinc-500">
        {visibleStepIndexes.map((stepIndex, i) => (
          <li key={STEPS[stepIndex]} className={`flex min-w-0 flex-1 flex-col gap-1 ${i === visibleStep ? "text-zinc-900" : ""}`}>
            <span className={`h-1 rounded-full ${i <= visibleStep ? "bg-[var(--brand)]" : "bg-zinc-200"}`} />
            <button
              type="button"
              disabled={i >= visibleStep}
              aria-current={stepIndex === step ? "step" : undefined}
              className="text-left disabled:cursor-default"
              onClick={() => moveToStep(stepIndex)}
            >
              {STEPS[stepIndex]}
            </button>
          </li>
        ))}
      </ol>

      {message && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{message}</p>}

      {step === 0 && (
        <div className="grid gap-3">
          {serviceGroups.map((group) => (
            <section key={group.category} className="grid gap-2" aria-label={group.category}>
              <h2 className="text-lg font-semibold">{group.category}</h2>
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
                  aside={<span className="font-bold">{formatBaht(s.price_satang)}</span>}
                >
                  <div className="font-semibold">{s.name}</div>
                  <div className="text-base text-zinc-500">
                    {s.description ? `${s.description} · ` : ""}
                    {s.duration_min} นาที
                  </div>
                </Choice>
              ))}
            </section>
          ))}
          {!services.length && <p className="text-zinc-500">ร้านยังไม่เปิดรับจองออนไลน์</p>}
          {service && (
            <section className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
              <label htmlFor="customer-request" className="grid gap-1 text-base font-semibold">
                {service.accepts_reference_photo ? "บอกช่างว่าต้องการทรงไหน" : "รายละเอียดเพิ่มเติมถึงช่าง"}
                <textarea
                  id="customer-request"
                  value={customerRequest}
                  onChange={(event) => setCustomerRequest(event.target.value.slice(0, 500))}
                  maxLength={500}
                  rows={3}
                  placeholder={service.accepts_reference_photo ? "เช่น รองทรงต่ำ ด้านข้างเปิดเบอร์ 1 ด้านบนขอเก็บความยาว" : "รายละเอียดที่อยากให้ช่างทราบ (ไม่บังคับ)"}
                  className="min-h-24 rounded-xl border border-zinc-300 px-3 py-3 text-base font-normal"
                />
              </label>
              <p className="text-base text-zinc-500">{customerRequest.length}/500 ตัวอักษร</p>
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
                  <p className="text-base text-zinc-500">รูปนี้จะเห็นเฉพาะร้าน และลบอัตโนมัติเมื่อยกเลิกนัดหรือ 30 วันหลังวันนัด</p>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-3">
          {!!eligible.length && (
            <Choice selected={staffId === "any"} onClick={() => { setStaffId("any"); setStartsAt(null); setNextSlotState("idle"); }}>
              <div className="font-semibold">ช่างคนไหนก็ได้</div>
              <div className="text-base text-zinc-500">ระบบเลือกช่างที่รับบริการและยังว่างให้</div>
            </Choice>
          )}
          {eligible.map((s) => (
            <Choice key={s.id} selected={s.id === staffId} onClick={() => { setStaffId(s.id); setStartsAt(null); setNextSlotState("idle"); }}>
              <div className="font-semibold">{s.name}</div>
              {s.title && <div className="text-base text-zinc-500">{s.title}</div>}
            </Choice>
          ))}
          {!eligible.length && <p className="text-zinc-500">ยังไม่มีช่างที่รับบริการนี้</p>}
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-4">
          <div className="grid gap-2 rounded-2xl border border-[var(--brand)]/20 bg-white p-3">
            <p className="text-base font-medium">ไม่อยากไล่เลือกวัน? ค้นหารอบว่างที่ใกล้ที่สุดตั้งแต่วันที่เลือก</p>
            <button type="button" disabled={nextSlotState === "loading"} onClick={findNextAvailableSlot} className="min-h-11 rounded-xl bg-[var(--brand)] px-4 font-semibold text-white disabled:opacity-60">
              {nextSlotState === "loading" ? "กำลังค้นหารอบว่าง…" : "หารอบว่างถัดไป"}
            </button>
            {nextSlotState === "unavailable" && <p role="status" className="text-base text-zinc-600">ไม่พบรอบว่างตั้งแต่วันที่เลือก ลองเลือกวันเริ่มต้นอื่นหรือติดต่อร้าน</p>}
            {nextSlotState === "rate_limited" && <p role="alert" className="text-base text-amber-800">ค้นหาถี่เกินไป กรุณารอสักครู่แล้วลองอีกครั้ง</p>}
            {nextSlotState === "error" && <p role="alert" className="text-base text-red-700">ค้นหารอบว่างไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง</p>}
          </div>
          <div className="grid gap-4">
            {dateGroups.map((group) => (
              <section key={group.month} className="grid gap-2">
                <h3 className="font-semibold">{group.label}</h3>
                <div className="grid grid-cols-7 gap-1" aria-label={group.label}>
                  {WEEKDAYS.map((weekday) => <span key={weekday} className="py-1 text-center text-sm text-zinc-500">{weekday}</span>)}
                  {Array.from({ length: group.offset }, (_, i) => <span key={`blank-${i}`} aria-hidden="true" />)}
                  {group.dates.map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      aria-label={`${formatDate(d.date, timeZone)}${d.open ? " เปิดให้บริการ" : " ร้านปิด"}`}
                      aria-pressed={d.date === date}
                      disabled={!d.open || nextSlotState === "loading"}
                      onClick={() => { setDate(d.date); setStartsAt(null); setNextSlotState("idle"); }}
                      className={`rounded-xl border-2 px-1.5 py-2 text-base font-semibold disabled:cursor-not-allowed disabled:border-transparent disabled:bg-zinc-100 disabled:text-zinc-400 ${d.date === date ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-zinc-200 bg-white"}`}
                    >
                      {Number(d.date.slice(-2))}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
          {slots === null ? (
            <div className="grid gap-2" aria-live="polite">
              <p role={slotFeedbackState === "error" ? "alert" : "status"} className="text-base text-zinc-600">{slotFeedback.message}</p>
              {slotFeedback.canRetry && <button type="button" className="min-h-11 justify-self-start rounded-xl border border-zinc-300 px-4 font-semibold" onClick={() => setSlotAttempt((attempt) => attempt + 1)}>ลองโหลดอีกครั้ง</button>}
            </div>
          ) : slots.length ? (
            <div className="grid grid-cols-4 gap-2">
              {slots.map((s) => (
                <Chip key={s} selected={s === startsAt} onClick={() => setStartsAt(s)}>
                  {formatTime(s, timeZone)}
                </Chip>
              ))}
            </div>
          ) : (
            <p role="status" className="text-base text-zinc-500">{date ? getSlotFeedback("empty", date, timeZone).message : "ร้านยังไม่มีวันที่เปิดรับจองในช่วงนี้"}</p>
          )}
        </div>
      )}

      {step === 3 && service && staffId && startsAt && (
        <div className="grid gap-3">
          <div className="grid min-w-0 gap-1 rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-zinc-500">บริการ</span><b className="min-w-0 break-words text-right">{service.name}</b></div>
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-zinc-500">ช่าง</span><b className="min-w-0 break-words text-right">{stylist?.name ?? "ช่างคนไหนก็ได้"}</b></div>
            <div className="flex min-w-0 justify-between gap-3"><span className="shrink-0 text-zinc-500">วันเวลา</span><b className="min-w-0 break-words text-right">{formatDate(startsAt, timeZone)} {formatTime(startsAt, timeZone)}</b></div>
            <div className="flex justify-between"><span className="text-zinc-500">ราคาบริการ</span><b>{formatBaht(service.price_satang)}</b></div>
            {deposit > 0 && (
              <div className="flex justify-between"><span className="text-zinc-500">มัดจำชำระออนไลน์</span><b>{formatBaht(deposit)}</b></div>
            )}
            <div className="mt-2 flex justify-between border-t border-dashed border-zinc-200 pt-2"><span>{deposit > 0 ? "ยอดคงเหลือหลังมัดจำ" : "ชำระหลังรับบริการ"}</span><b className="text-[var(--brand)]">{formatBaht(service.price_satang - deposit)}</b></div>
          </div>
          {(customerRequest || (service.accepts_reference_photo && referencePhoto)) && (
            <div className="grid gap-1 rounded-xl bg-zinc-50 p-3 text-base">
              {customerRequest && <p><b>คำขอถึงช่าง:</b> {customerRequest}</p>}
              {referencePhoto && <p>แนบรูปทรงผมแล้ว</p>}
            </div>
          )}
          <ContactFields slug={slug} saved={saved} values={contact} errors={errors} onChange={setContact} forget={saved?.canForget && <ForgetDeviceButton slug={slug} onForgotten={() => setContact({ ...emptyContact(null), consent: contact.consent })} />} />
          <p className="text-sm text-zinc-500">
            เลื่อนหรือยกเลิกเองได้ก่อนเวลานัด {cancelHours} ชั่วโมง{deposit > 0 ? " · ยกเลิกทันเวลาคืนมัดจำ ไม่มาตามนัดไม่คืนมัดจำ" : ""}
          </p>
        </div>
      )}

      <BottomBar>
        {step > 0 && (
          <button type="button" disabled={nextSlotState === "loading"} className="rounded-xl border border-zinc-300 px-4 py-3 font-medium disabled:opacity-60" onClick={() => moveToStep(visibleStepIndexes[visibleStep - 1] ?? 0)}>
            ย้อนกลับ
          </button>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-base text-zinc-600">
            {[service?.name, stylist?.name ?? (staffId === "any" ? "ช่างคนไหนก็ได้" : ""), startsAt && formatTime(startsAt, timeZone)].filter(Boolean).join(" · ") || "เลือกบริการ"}
          </p>
          {service && (
            <p className="text-[11px] leading-4 font-medium text-zinc-800">
              {deposit > 0
                ? `รวม ${formatBaht(service.price_satang)} · มัดจำ ${formatBaht(deposit)} · เหลือ ${formatBaht(service.price_satang - deposit)}`
                : `ชำระหลังรับบริการ ${formatBaht(service.price_satang)}`}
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
