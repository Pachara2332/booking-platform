"use client";

import { useActionState, useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, Select, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { addEventWalkIn, cancelEvent, deleteZone, moveReservation, saveDiscountCode, saveEvent, saveZone, setDiscountActive, setReservationStatus, setReservationTable } from "./actions";

export type EventFormValues = { id: string; title: string; description: string | null; date: string; startTime: string; doorsOpen: string; bookingOpens: string; bookingCloses: string; venueName: string | null; venueAddress: string | null; venueMapUrl: string | null; active: boolean; hasPoster: boolean };
export type ZoneKind = "table" | "ticket";
export type ZoneFormValues = { id: string; name: string; kind: ZoneKind; tableCount: number; maxPartySize: number; deposit: number; minSpend: number; booked: number; locked: boolean };

const card = "grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm";

function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-base">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-5 accent-indigo-600" />
      {label}
    </label>
  );
}

function ZoneFields({ state, zone }: { state: ActionState; zone?: ZoneFormValues }) {
  const fid = (name: string) => (zone ? `${name}-${zone.id}` : name);
  const [kind, setKind] = useState<ZoneKind>(zone?.kind ?? "table");
  const ticket = kind === "ticket";
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <Field label="ชื่อโซน" name={fid("zoneName")} error={state.errors?.zoneName}>
        <input id={fid("zoneName")} name="zoneName" maxLength={60} defaultValue={zone?.name ?? "ทั่วไป"} required className={inputClass} />
      </Field>
      <Field label="ประเภท" name={fid("kind")} error={state.errors?.kind} hint={zone?.locked ? "มีการจองแล้ว เปลี่ยนไม่ได้" : undefined}>
        <Select id={fid("kind")} name="kind" value={kind} disabled={zone?.locked} onChange={(e) => setKind(e.target.value as ZoneKind)}>
          <option value="table">จองเป็นโต๊ะ</option>
          <option value="ticket">ที่นั่ง/บัตรต่อคน</option>
        </Select>
      </Field>
      {zone?.locked && <input type="hidden" name="kind" value={kind} />}
      <Field label={ticket ? "จำนวนที่นั่งทั้งหมด" : "จำนวนโต๊ะ"} name={fid("tableCount")} error={state.errors?.tableCount} hint={zone?.booked ? `จองแล้ว ${zone.booked} ${ticket ? "ที่นั่ง" : "โต๊ะ"}` : undefined}>
        <input id={fid("tableCount")} name="tableCount" type="number" min={1} max={ticket ? 5000 : 500} defaultValue={zone?.tableCount ?? 20} required className={inputClass} />
      </Field>
      <Field label={ticket ? "บัตรสูงสุดต่อการจอง" : "นั่งได้สูงสุดต่อโต๊ะ"} name={fid("maxPartySize")} error={state.errors?.maxPartySize}>
        <input id={fid("maxPartySize")} name="maxPartySize" type="number" min={1} max={50} defaultValue={zone?.maxPartySize ?? 6} required className={inputClass} />
      </Field>
      <Field label={ticket ? "ค่าบัตรต่อคน (บาท)" : "มัดจำต่อโต๊ะ (บาท)"} name={fid("deposit")} error={state.errors?.deposit} hint="0 = จองฟรี">
        <input id={fid("deposit")} name="deposit" type="number" min={0} step="0.01" defaultValue={zone ? zone.deposit / 100 : 0} required className={inputClass} />
      </Field>
      {!ticket && (
        <Field label="ขั้นต่ำต่อโต๊ะ (บาท)" name={fid("minSpend")} error={state.errors?.minSpend} hint="มัดจำหักจากบิลได้ · 0 = ไม่มีขั้นต่ำ">
          <input id={fid("minSpend")} name="minSpend" type="number" min={0} step="0.01" defaultValue={zone ? zone.minSpend / 100 : 0} className={inputClass} />
        </Field>
      )}
    </div>
  );
}

export function EventForm({ slug, event, posterUrl }: { slug: string; event?: EventFormValues; posterUrl?: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(saveEvent, {});
  return (
    <form action={action} className={card}>
      <input type="hidden" name="slug" value={slug} />
      {event && <input type="hidden" name="id" value={event.id} />}
      <Field label="ชื่องาน" name="title" error={state.errors?.title}>
        <input id="title" name="title" maxLength={120} defaultValue={event?.title} required className={inputClass} />
      </Field>
      <Field label="รายละเอียด" name="description" error={state.errors?.description} hint="แขกรับเชิญ เงื่อนไข เช่น ห้ามนำอาหารและเครื่องดื่มจากภายนอก">
        <textarea id="description" name="description" rows={4} maxLength={2000} defaultValue={event?.description ?? ""} className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="วันที่" name="date" error={state.errors?.date} hint={event ? "เปลี่ยนวันหรือเวลาเริ่ม ระบบจะแจ้งลูกค้าที่จองไว้ทาง LINE/Messenger ให้เอง" : undefined}>
          <input id="date" name="date" type="date" defaultValue={event?.date} required className={inputClass} />
        </Field>
        <Field label="เวลาเริ่มงาน" name="startTime" error={state.errors?.startTime}>
          <input id="startTime" name="startTime" type="time" defaultValue={event?.startTime} required className={inputClass} />
        </Field>
        <Field label="ประตูเปิด (ไม่บังคับ)" name="doorsOpen" error={state.errors?.doorsOpen}>
          <input id="doorsOpen" name="doorsOpen" type="time" defaultValue={event?.doorsOpen ?? ""} className={inputClass} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="เปิดให้จองตั้งแต่ (ไม่บังคับ)" name="bookingOpens" error={state.errors?.bookingOpens} hint="ว่างไว้ = เปิดจองทันทีที่บันทึก ก่อนถึงเวลาลูกค้าจะเห็นงานแต่ยังจองไม่ได้">
          <input id="bookingOpens" name="bookingOpens" type="datetime-local" defaultValue={event?.bookingOpens ?? ""} className={inputClass} />
        </Field>
        <Field label="ปิดรับจอง (ไม่บังคับ)" name="bookingCloses" error={state.errors?.bookingCloses} hint="ว่างไว้ = รับจองจนถึงเวลาเริ่มงาน">
          <input id="bookingCloses" name="bookingCloses" type="datetime-local" defaultValue={event?.bookingCloses ?? ""} className={inputClass} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="สถานที่จัดงาน" name="venueName" error={state.errors?.venueName} hint="เช่น NINETY 9 GARDEN นครปฐม หรือ หอประชุมโรงเรียน">
          <input id="venueName" name="venueName" maxLength={120} defaultValue={event?.venueName ?? ""} className={inputClass} />
        </Field>
        <Field label="ลิงก์แผนที่ (ไม่บังคับ)" name="venueMapUrl" error={state.errors?.venueMapUrl} hint="เช่น ลิงก์ Google Maps">
          <input id="venueMapUrl" name="venueMapUrl" type="url" maxLength={500} placeholder="https://maps.app.goo.gl/..." defaultValue={event?.venueMapUrl ?? ""} className={inputClass} />
        </Field>
      </div>
      <Field label="ที่อยู่สถานที่ (ไม่บังคับ)" name="venueAddress" error={state.errors?.venueAddress}>
        <textarea id="venueAddress" name="venueAddress" rows={2} maxLength={300} defaultValue={event?.venueAddress ?? ""} className={inputClass} />
      </Field>
      <Field label="โปสเตอร์งาน (ไม่บังคับ)" name="poster" error={state.errors?.poster} hint="JPG, PNG หรือ WebP ไม่เกิน 2 MB">
        <input id="poster" name="poster" type="file" accept="image/jpeg,image/png,image/webp" className={`${inputClass} py-2`} />
      </Field>
      {posterUrl && <Image src={posterUrl} alt={`โปสเตอร์ ${event?.title ?? ""}`} width={480} height={600} unoptimized className="max-h-64 w-auto rounded-xl border border-zinc-200 object-contain" />}
      {event?.hasPoster && <Check name="removePoster" label="ลบโปสเตอร์" defaultChecked={false} />}
      {!event && (
        <div className="grid gap-2 rounded-xl bg-zinc-50 p-3">
          <p className="text-base font-medium">โซนแรก (เพิ่มโซนอื่นได้หลังสร้างงาน)</p>
          <ZoneFields state={state} />
        </div>
      )}
      <Check name="active" label="เปิดให้ลูกค้าเห็นและจอง" defaultChecked={event?.active ?? true} />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>{event ? "บันทึก" : "เพิ่มงาน"}</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function ZoneForm({ slug, eventId, zone }: { slug: string; eventId: string; zone?: ZoneFormValues }) {
  const [state, action] = useActionState<ActionState, FormData>(saveZone, {});
  const [deleteState, deleteAction] = useActionState<ActionState, FormData>(deleteZone, {});
  return (
    <div className={card}>
      <form action={action} className="grid gap-4">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="eventId" value={eventId} />
        {zone && <input type="hidden" name="id" value={zone.id} />}
        <ZoneFields state={state} zone={zone} />
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>{zone ? "บันทึกโซน" : "เพิ่มโซน"}</SubmitButton>
          <FormMessage state={state} />
        </div>
      </form>
      {zone && (
        <form action={deleteAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="id" value={zone.id} />
          <ConfirmButton
            title={`ลบโซน “${zone.name}”?`}
            description="ลบได้เฉพาะโซนที่ยังไม่มีการจอง ลบแล้วย้อนกลับไม่ได้"
            confirmLabel="ลบโซน"
            className="min-h-11 rounded-xl border border-red-300 px-3 text-base font-medium text-red-600 disabled:opacity-50"
          >
            ลบโซน
          </ConfirmButton>
          <FormMessage state={deleteState} />
        </form>
      )}
    </div>
  );
}

const NEXT: Record<string, [string, string][]> = {
  pending_payment: [["confirmed", "ยืนยัน (รับเงินแล้ว)"], ["cancelled", "ยกเลิก"]],
  confirmed: [["arrived", "เข้างานแล้ว"], ["no_show", "ไม่มา"], ["cancelled", "ยกเลิก"]],
  arrived: [["confirmed", "ย้อนกลับ"]],
  no_show: [["confirmed", "ย้อนกลับ"]],
  cancelled: [],
};

export type MoveZone = { id: string; name: string; maxPartySize: number };

export function ReservationActions({ slug, id, status, tableLabel, tables, zoneId, partySize, zones }: { slug: string; id: string; status: string; tableLabel: string | null; tables: boolean; zoneId: string; partySize: number; zones: MoveZone[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  const [table, setTable] = useState(tableLabel ?? "");
  const [moveZone, setMoveZone] = useState(zoneId);
  const [moveParty, setMoveParty] = useState(partySize);
  const moveMax = zones.find((z) => z.id === moveZone)?.maxPartySize ?? partySize;
  const apply = async (task: () => Promise<{ ok: true } | { ok: false; message: string }>) => {
    const r = await task();
    setMessage(r.ok ? undefined : r.message);
    router.refresh();
  };
  const run = (task: () => Promise<{ ok: true } | { ok: false; message: string }>) => start(() => apply(task));
  return (
    <div className="grid gap-2">
      {tables && status !== "cancelled" && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`table-${id}`} className="text-base">เลขโต๊ะ</label>
          <input id={`table-${id}`} value={table} maxLength={20} onChange={(e) => setTable(e.target.value)} className="h-11 w-28 rounded-xl border border-zinc-300 px-3 text-base" />
          <button type="button" disabled={pending || table === (tableLabel ?? "")} className="min-h-11 rounded-xl border border-zinc-300 px-3 text-base font-medium disabled:opacity-50" onClick={() => run(() => setReservationTable(slug, id, table))}>
            บันทึกโต๊ะ
          </button>
        </div>
      )}
      {(status === "pending_payment" || status === "confirmed") && (
        <details className="text-base">
          <summary className="min-h-11 w-fit cursor-pointer content-center font-medium text-brand">ย้ายโซน / แก้จำนวนคน</summary>
          <div className="flex flex-wrap items-end gap-2 pt-2">
            <label className="grid gap-1 text-sm">
              โซน
              <Select value={moveZone} onChange={(e) => setMoveZone(e.target.value)} className="w-44">
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            </label>
            <label className="grid gap-1 text-sm">
              จำนวนคน
              <input type="number" inputMode="numeric" min={1} max={moveMax} value={moveParty} onChange={(e) => setMoveParty(Math.max(1, Number(e.target.value) || 1))} className="h-11 w-24 rounded-xl border border-zinc-300 px-3 text-base" />
            </label>
            <button type="button" disabled={pending || (moveZone === zoneId && moveParty === partySize)} className="min-h-11 rounded-xl border border-zinc-300 px-3 text-base font-medium disabled:opacity-50" onClick={() => run(() => moveReservation(slug, id, moveZone, moveParty))}>
              บันทึกการเปลี่ยน
            </button>
          </div>
          <p className="pt-1 text-sm text-zinc-500">ย้ายได้เฉพาะโซนที่ราคารวมเท่าเดิม ถ้าย้ายโซน เลขโต๊ะเดิมจะถูกล้าง</p>
        </details>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(NEXT[status] ?? []).map(([next, label]) => next === "cancelled" ? (
          <ConfirmButton
            key={next}
            title="ยกเลิกการจองนี้?"
            description="ที่นั่งจะว่างให้คิวรอถัดไป ย้อนกลับไม่ได้"
            confirmLabel="ยกเลิกการจอง"
            disabled={pending}
            className="min-h-11 rounded-xl border border-red-300 px-3 text-base font-medium text-red-600 disabled:opacity-50"
            onConfirm={() => apply(() => setReservationStatus(slug, id, next))}
          >
            {label}
          </ConfirmButton>
        ) : (
          <button
            key={next}
            type="button"
            disabled={pending}
            className="min-h-11 rounded-xl border border-zinc-300 px-3 text-base font-medium disabled:opacity-50"
            onClick={() => run(() => setReservationStatus(slug, id, next))}
          >
            {label}
          </button>
        ))}
        {message && <span className="text-base text-red-600">{message}</span>}
      </div>
    </div>
  );
}

export function CancelEventForm({ slug, eventId, summary }: { slug: string; eventId: string; summary: string[] }) {
  const [state, action] = useActionState<ActionState, FormData>(cancelEvent, {});
  return (
    <form action={action} className="grid gap-3 rounded-2xl border border-red-200 bg-red-50 p-5">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={eventId} />
      <ul className="grid gap-1 text-base text-red-900">
        {summary.map((line) => <li key={line}>{line}</li>)}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        <ConfirmButton
          title="ยกเลิกงานนี้?"
          description={<ul className="grid gap-1">{summary.map((line) => <li key={line}>{line}</li>)}<li className="font-semibold text-red-700">ย้อนกลับไม่ได้</li></ul>}
          confirmLabel="ยกเลิกงาน"
          name="confirm"
          value="on"
          className="min-h-11 rounded-xl bg-red-600 px-4 text-base font-semibold text-white disabled:opacity-50"
        >
          ยกเลิกงาน
        </ConfirmButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export type WalkInZone = { id: string; name: string; kind: ZoneKind; maxPartySize: number; left: number };

export function WalkInForm({ slug, eventId, zones }: { slug: string; eventId: string; zones: WalkInZone[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const open = zones.filter((z) => z.left > 0);
  const [zoneId, setZoneId] = useState(open[0]?.id ?? "");
  const [partySize, setPartySize] = useState(2);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const zone = open.find((z) => z.id === zoneId);
  const max = zone ? (zone.kind === "ticket" ? Math.min(zone.maxPartySize, zone.left) : zone.maxPartySize) : 1;
  if (!open.length) return <p className="text-base text-zinc-500">ทุกโซนเต็มแล้ว รับ walk-in ไม่ได้</p>;
  return (
    <form
      className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addEventWalkIn(slug, { eventId, zoneId, partySize: Math.min(partySize, max), name, phone });
          setMessage(r.ok ? { ok: true, text: `เพิ่ม ${name} ${Math.min(partySize, max)} คน และเช็คอินแล้ว` } : { ok: false, text: r.message });
          if (r.ok) {
            setName("");
            setPhone("");
          }
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="ชื่อ" name={`walkin-name-${eventId}`}>
          <input id={`walkin-name-${eventId}`} value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="เบอร์โทร (ไม่บังคับ)" name={`walkin-phone-${eventId}`}>
          <input id={`walkin-phone-${eventId}`} value={phone} type="tel" inputMode="tel" maxLength={20} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
        </Field>
        <Field label="โซน" name={`walkin-zone-${eventId}`}>
          <Select id={`walkin-zone-${eventId}`} value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            {open.map((z) => <option key={z.id} value={z.id}>{z.name} · เหลือ {z.left} {z.kind === "ticket" ? "ที่นั่ง" : "โต๊ะ"}</option>)}
          </Select>
        </Field>
        <Field label="จำนวนคน" name={`walkin-party-${eventId}`} hint={`สูงสุด ${max} คน`}>
          <input id={`walkin-party-${eventId}`} type="number" inputMode="numeric" min={1} max={max} value={Math.min(partySize, max)} onChange={(e) => setPartySize(Math.max(1, Number(e.target.value) || 1))} className={inputClass} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || !name.trim()} className="min-h-12 rounded-xl bg-brand px-5 font-semibold text-white disabled:opacity-50">{pending ? "กำลังเพิ่ม…" : "เพิ่มและเช็คอิน"}</button>
        {message && <p role={message.ok ? "status" : "alert"} className={`text-base ${message.ok ? "text-green-700" : "text-red-700"}`}>{message.text}</p>}
      </div>
    </form>
  );
}

export function DiscountCodeForm({ slug, eventId }: { slug: string; eventId: string }) {
  const [state, action] = useActionState<ActionState, FormData>(saveDiscountCode, {});
  const [kind, setKind] = useState("percent");
  return (
    <form action={action} className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="eventId" value={eventId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="โค้ด" name="code" error={state.errors?.code} hint="A-Z 0-9 และ - เช่น EARLY20">
          <input id="code" name="code" required maxLength={20} autoCapitalize="characters" autoComplete="off" className={`${inputClass} uppercase`} />
        </Field>
        <Field label="ลดแบบ" name="kind">
          <Select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="percent">เปอร์เซ็นต์</option>
            <option value="amount">จำนวนเงิน (บาท)</option>
          </Select>
        </Field>
        <Field label={kind === "percent" ? "ลดกี่ %" : "ลดกี่บาท"} name="value" error={state.errors?.value}>
          <input id="value" name="value" required inputMode="decimal" className={inputClass} />
        </Field>
        <Field label="ใช้ได้กี่ครั้ง (ไม่บังคับ)" name="maxUses" error={state.errors?.maxUses} hint="ว่างไว้ = ไม่จำกัด">
          <input id="maxUses" name="maxUses" type="number" min={1} inputMode="numeric" className={inputClass} />
        </Field>
        <Field label="หมดอายุ (ไม่บังคับ)" name="expires" error={state.errors?.expires}>
          <input id="expires" name="expires" type="datetime-local" className={inputClass} />
        </Field>
      </div>
      <p className="text-sm text-zinc-500">ส่วนลดใช้กับมัดจำหรือค่าบัตรที่ลูกค้าจ่ายผ่านระบบเท่านั้น โซนฟรีไม่มีผล</p>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>เพิ่มโค้ด</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DiscountToggle({ slug, id, active }: { slug: string; id: string; active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();
  return (
    <span className="flex items-center gap-2">
      <button type="button" disabled={pending} className={`min-h-11 rounded-xl border px-3 text-base font-medium disabled:opacity-50 ${active ? "border-red-300 text-red-600" : "border-zinc-300"}`} onClick={() => start(async () => {
        const r = await setDiscountActive(slug, id, !active);
        setMessage(r.ok ? undefined : r.message);
        router.refresh();
      })}>
        {active ? "ปิดโค้ด" : "เปิดโค้ด"}
      </button>
      {message && <span className="text-sm text-red-600">{message}</span>}
    </span>
  );
}
