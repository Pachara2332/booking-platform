"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { BottomBar, ContactFields, emptyContact, PrimaryButton } from "@/components/customer";
import type { SavedContact } from "@/lib/customer";
import type { PublicEvent, PublicTable, PublicZone } from "@/lib/shop-public";
import { maxParty, payWord, unit, Venue, when, type BookingWindow } from "./event-shared";
import { formatBaht } from "@/lib/money";
import { joinWaitlist, previewDiscount, reserveTable } from "./actions";
import { ForgetDeviceButton } from "./forget-device";
import { PaymentPanel } from "./payment-panel";
import { EventTicket } from "./event-ticket";
import { CancelPolicy, cancelRule } from "./cancel-policy";
import { Icon } from "@/components/icons";

type Step = "zone" | "party" | "contact";
const STEPS: [Step, string][] = [["zone", "เลือกโซน"], ["party", "จำนวนคน"], ["contact", "ข้อมูลติดต่อ"]];

export function EventFlow({ slug, timeZone, event: selected, booking: bookingWindow, cancelHours, cancelPolicy, saved }: { slug: string; timeZone: string; event: PublicEvent; booking: BookingWindow; cancelHours: number; cancelPolicy: string | null; saved: SavedContact | null }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("zone");
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [tableId, setTableId] = useState<string | null>(null);
  const [partySize, setPartySize] = useState(2);
  const [contact, setContact] = useState(() => emptyContact(saved));
  const [errors, setErrors] = useState<Record<string, string>>();
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();
  const [reserved, setReserved] = useState<{ id: string; status: string; ticketCode: string; qr: string | null; event: PublicEvent; zone: PublicZone; tableLabel: string | null }>();
  const [waitlisted, setWaitlisted] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [discount, setDiscount] = useState<{ code: string; amount: number; key: string }>();
  const [codeMessage, setCodeMessage] = useState<string>();
  const zone = selected.zones.find((z) => z.id === zoneId);
  const table = selected.tables.find((t) => t.id === tableId && t.zone_id === zoneId);
  const waiting = zone?.left === 0;
  const partyMax = (z: PublicZone) => (z.left === 0 ? z.max_party_size : maxParty(z));
  const index = STEPS.findIndex(([key]) => key === step);
  const base = zone ? (zone.kind === "ticket" ? zone.deposit_satang * partySize : zone.deposit_satang) : 0;
  const applied = discount && discount.key === `${zoneId}:${partySize}` ? discount : undefined;
  const total = Math.max(base - (applied?.amount ?? 0), 0);

  function applyCode() {
    if (!zone) return;
    setCodeMessage(undefined);
    start(async () => {
      const r = await previewDiscount(slug, { eventId: selected.id, zoneId: zone.id, partySize, code: codeInput });
      if (r.ok) setDiscount({ code: r.data.code, amount: r.data.discount, key: `${zone.id}:${partySize}` });
      else {
        setDiscount(undefined);
        setCodeMessage(r.message);
      }
    });
  }

  function go(next: Step) {
    setStep(next);
    setMessage(undefined);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function pickZone(z: PublicZone, pick: PublicTable | null = null) {
    setZoneId(z.id);
    setTableId(pick?.id ?? null);
    setPartySize((n) => Math.min(Math.max(n, 1), partyMax(z)));
    go("party");
  }

  function submit() {
    if (!zone) return;
    setMessage(undefined);
    if (waiting) {
      start(async () => {
        const r = await joinWaitlist(slug, { eventId: selected.id, zoneId: zone.id, partySize, name: contact.name, phone: contact.useSaved ? "" : contact.phone, consent: contact.consent, useSavedPhone: contact.useSaved, rememberContact: contact.remember });
        if (r.ok) {
          setWaitlisted(true);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        setErrors(r.errors);
        setMessage(r.message);
        router.refresh();
      });
      return;
    }
    start(async () => {
      const r = await reserveTable(slug, { eventId: selected.id, zoneId: zone.id, partySize, name: contact.name, phone: contact.useSaved ? "" : contact.phone, consent: contact.consent, useSavedPhone: contact.useSaved, rememberContact: contact.remember, discountCode: applied?.code ?? "", tableId: table?.id ?? null });
      if (r.ok) {
        setReserved({ ...r.data, event: selected, zone, tableLabel: table?.label ?? null });
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setErrors(r.errors);
      setMessage(r.message);
      if (r.errors?.partySize) setStep("party");
      else if (table && !r.errors) {
        setTableId(null);
        setStep("zone");
      }
      router.refresh();
    });
  }

  if (reserved?.status === "pending_payment") {
    return (
      <section className="grid gap-3">
        <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">กัน{unit(reserved.zone.kind)}ไว้ชั่วคราวแล้ว ชำระ{payWord(reserved.zone.kind)}และส่งสลิปให้ร้านตรวจก่อนหมดเวลาที่แสดง ร้านยืนยันแล้วตั๋วจะอยู่ในการจองของฉัน</p>
        <PaymentPanel slug={slug} kind="event" refId={reserved.id} title={`${reserved.zone.kind === "ticket" ? `ค่าบัตร ${partySize} ที่นั่ง` : "มัดจำโต๊ะ"} ${reserved.event.title} · ${reserved.zone.name}`} onPaid={() => router.push(`/s/${slug}/me`)} />
      </section>
    );
  }

  if (reserved) {
    return (
      <section className="grid gap-4">
        <p className="rounded-2xl bg-green-50 p-4 text-base font-semibold text-green-900">จองแล้ว เก็บตั๋วนี้ไว้โชว์ที่หน้างาน</p>
        <EventTicket timeZone={timeZone} ticket={{ title: reserved.event.title, startsAt: reserved.event.starts_at, doorsOpenAt: reserved.event.doors_open_at, venueName: reserved.event.venue_name, zoneName: reserved.zone.name, kind: reserved.zone.kind, tableLabel: reserved.tableLabel, partySize, code: reserved.ticketCode, qr: reserved.qr, checkedIn: false }} />
        <Venue event={reserved.event} />
        <Link href={`/s/${slug}/me`} className="flex min-h-12 items-center justify-center rounded-full bg-night font-semibold text-white">ดูการจองของฉัน</Link>
      </section>
    );
  }

  if (waitlisted && zone) {
    return (
      <section className="grid gap-3">
        <p className="rounded-2xl bg-green-50 p-4 text-base font-semibold text-green-900">เข้าคิวรอแล้ว · {zone.name} · {partySize} คน</p>
        <p className="rounded-2xl border border-hairline bg-white p-4 text-base text-stone">ถ้ามีคนยกเลิก ร้านจะแจ้งทาง LINE หรือ Messenger ที่เชื่อมไว้ ใครจองก่อนได้ก่อน ถ้าไม่ได้เข้าผ่าน LINE ร้านอาจโทรแจ้งตามเบอร์ที่ให้ไว้</p>
        <Link href={`/s/${slug}`} className="flex min-h-12 items-center justify-center rounded-full border border-zinc-300 bg-white font-semibold">ดูงานอื่น</Link>
      </section>
    );
  }

  return (
    <section className="grid gap-5">
      <ol className="grid grid-cols-3 gap-2" aria-label="ขั้นตอนการจอง">
        {STEPS.map(([key, label], i) => (
          <li key={key} aria-current={i === index ? "step" : undefined} className="grid gap-1">
            <span className={`h-1 rounded-full ${i <= index ? "bg-[var(--brand)]" : "bg-hairline"}`} />
            <span className={`text-sm ${i === index ? "font-semibold text-night" : "text-stone"}`}>{label}</span>
          </li>
        ))}
      </ol>
      {message && <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">{message}</p>}

      {step === "zone" && (
        <div className="grid gap-3">
          <div className="grid overflow-hidden rounded-2xl border border-hairline bg-white">
            {selected.poster_url && <Image src={selected.poster_url} alt={`โปสเตอร์ ${selected.title}`} width={640} height={800} unoptimized className="h-auto max-h-80 w-full bg-[var(--brand)] object-contain" />}
            <div className="grid gap-1 p-4">
              <span className="text-lg font-bold">{selected.title}</span>
              <span className="text-sm text-stone">{when(selected, timeZone)}</span>
              <Venue event={selected} />
              {selected.description && (
                <details className="text-sm text-zinc-600">
                  <summary className="min-h-11 cursor-pointer content-center font-medium text-[var(--brand)]">รายละเอียดงาน</summary>
                  <p className="whitespace-pre-line">{selected.description}</p>
                </details>
              )}
            </div>
          </div>
          {bookingWindow.label && <p className={`rounded-2xl p-4 text-base ${bookingWindow.open ? "border border-hairline bg-white text-stone" : "bg-amber-50 font-semibold text-amber-900"}`}>{bookingWindow.label}</p>}
          {selected.floor_plan_url && selected.tables.length > 0 && (
            <div className="mt-2 grid gap-2">
              <h2 className="text-lg font-bold">เลือกโต๊ะจากแผนผัง <span className="text-sm font-normal text-stone">(ไม่บังคับ)</span></h2>
              <div className="relative overflow-hidden rounded-2xl border border-hairline bg-white">
                <Image src={selected.floor_plan_url} alt={`แผนผัง ${selected.title}`} width={1200} height={800} unoptimized className="h-auto w-full" />
                {selected.tables.map((t) => {
                  const z = selected.zones.find((x) => x.id === t.zone_id);
                  const off = t.taken || !z || z.left === 0 || !bookingWindow.open;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={off}
                      aria-pressed={t.id === tableId}
                      aria-label={`โต๊ะ ${t.label} · ${z?.name ?? ""}${t.taken ? " · จองแล้ว" : ""}`}
                      onClick={() => z && pickZone(z, t)}
                      style={{ left: `${t.x}%`, top: `${t.y}%` }}
                      className="absolute grid min-h-9 min-w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-[var(--brand)] px-1.5 text-sm font-bold text-white shadow-md disabled:bg-zinc-400 disabled:text-zinc-100 aria-pressed:ring-4 aria-pressed:ring-night/40"
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-sm text-stone">แตะเลขโต๊ะเพื่อเลือก · สีเทาคือมีคนจองแล้ว · หรือเลือกโซนด้านล่าง ร้านจะจัดโต๊ะให้</p>
            </div>
          )}
          <div className="mt-2 grid">
            <h2 className="border-b border-hairline pb-2 text-lg font-bold">เลือกโซน</h2>
            {selected.zones.map((z) => (
              <button key={z.id} type="button" disabled={!bookingWindow.open} onClick={() => pickZone(z)} className="-mx-4 flex min-h-16 items-center gap-3 border-b border-hairline px-4 py-4 text-left disabled:opacity-50 aria-pressed:bg-[color-mix(in_srgb,var(--brand)_9%,transparent)]" aria-pressed={z.id === zoneId}>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-base font-bold">{z.name}</span>
                  <span className="text-sm text-stone">{z.left ? `เหลือ ${z.left} ${unit(z.kind)}` : "เต็มแล้ว · เข้าคิวรอได้"} · {z.kind === "ticket" ? `สูงสุด ${z.max_party_size} ที่/การจอง` : `นั่งได้ ${z.max_party_size} คน/โต๊ะ`}{z.min_spend_satang ? ` · ขั้นต่ำ ${formatBaht(z.min_spend_satang)}/โต๊ะ` : ""}</span>
                </span>
                <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${z.deposit_satang ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-800"}`}>{z.deposit_satang ? `${formatBaht(z.deposit_satang)}${z.kind === "ticket" ? "/คน" : ""}` : "ฟรี"}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {step === "party" && zone && (
        <div className="grid gap-4 rounded-2xl border border-hairline bg-white p-5">
          <h2 className="text-xl font-bold">{zone.kind === "ticket" ? "กี่ที่นั่ง" : "มากี่คน"}</h2>
          <p className="text-base text-stone">{zone.name}{table ? ` · โต๊ะ ${table.label}` : ""} · {zone.kind === "ticket" ? `สูงสุด ${partyMax(zone)} ที่` : `โต๊ะละไม่เกิน ${zone.max_party_size} คน`}</p>
          {waiting && <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">โซนนี้เต็มแล้ว เข้าคิวรอได้ ถ้ามีคนยกเลิกร้านจะแจ้งให้จอง</p>}
          <div className="flex items-center justify-center gap-6">
            <button type="button" aria-label="ลดจำนวนคน" disabled={partySize <= 1} className="size-14 rounded-full border-2 border-[var(--brand)] text-2xl text-[var(--brand)] disabled:opacity-30" onClick={() => setPartySize(partySize - 1)}>−</button>
            <output className="w-16 text-center text-5xl font-bold" aria-live="polite">{partySize}</output>
            <button type="button" aria-label="เพิ่มจำนวนคน" disabled={partySize >= partyMax(zone)} className="size-14 rounded-full bg-[var(--brand)] text-2xl text-white disabled:opacity-30" onClick={() => setPartySize(partySize + 1)}>+</button>
          </div>
          {errors?.partySize && <p className="text-center text-base text-red-600">{errors.partySize}</p>}
          {!waiting && <p className="text-center text-base">{total ? `${payWord(zone.kind)} ${formatBaht(total)} ชำระผ่าน QR หลังกดจอง` : "จองฟรี ไม่ต้องจ่ายล่วงหน้า"}</p>}
          {zone.min_spend_satang > 0 && <p className="rounded-2xl bg-amber-50 p-3 text-center text-base text-amber-900">ขั้นต่ำ {formatBaht(zone.min_spend_satang)} ต่อโต๊ะ{zone.deposit_satang ? ` · มัดจำ ${formatBaht(zone.deposit_satang)} หักจากบิลค่าอาหารและเครื่องดื่มได้` : ""}</p>}
        </div>
      )}

      {step === "contact" && zone && (
        <div className="grid gap-3">
          <h2 className="text-xl font-bold">{waiting ? "เข้าคิวรอในชื่อใคร" : "จองในชื่อใคร"}</h2>
          {base > 0 && !waiting && (
            <div className="grid gap-2 rounded-2xl border border-hairline bg-white p-4">
              <label htmlFor="discount-code" className="text-base font-semibold">โค้ดส่วนลด (ถ้ามี)</label>
              <div className="flex gap-2">
                <input id="discount-code" value={codeInput} maxLength={20} autoCapitalize="characters" autoComplete="off" onChange={(e) => setCodeInput(e.target.value.toUpperCase())} className="h-12 min-w-0 flex-1 rounded-xl border border-zinc-300 px-3 text-base uppercase focus:border-[var(--brand)] focus:outline-none" />
                <button type="button" disabled={pending || codeInput.trim().length < 3} onClick={applyCode} className="min-h-12 shrink-0 rounded-full border border-zinc-300 bg-white px-5 font-semibold disabled:opacity-50">ใช้โค้ด</button>
              </div>
              {applied && <p className="text-base text-green-700">ใช้โค้ด {applied.code} ลด {formatBaht(applied.amount)}</p>}
              {codeMessage && <p role="alert" className="text-base text-red-600">{codeMessage}</p>}
            </div>
          )}
          <ContactFields slug={slug} saved={saved} values={contact} errors={errors} onChange={setContact} forget={saved?.canForget && <ForgetDeviceButton slug={slug} onForgotten={() => setContact({ ...emptyContact(null), consent: contact.consent })} />} />
          <dl className="grid gap-2 rounded-2xl border border-hairline bg-white p-4 text-base">
            <div className="flex justify-between gap-3"><dt className="text-stone">งาน</dt><dd className="text-right font-semibold">{selected.title}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-stone">โซน</dt><dd className="text-right">{zone.name}</dd></div>
            {table && <div className="flex justify-between gap-3"><dt className="text-stone">โต๊ะ</dt><dd className="text-right font-semibold">{table.label}</dd></div>}
            <div className="flex justify-between gap-3"><dt className="text-stone">จำนวน</dt><dd className="text-right">{partySize} {zone.kind === "ticket" ? "ที่นั่ง" : "คน"}</dd></div>
            {applied && <div className="flex justify-between gap-3"><dt className="text-stone">ส่วนลด {applied.code}</dt><dd className="text-right text-green-700">−{formatBaht(applied.amount)}</dd></div>}
            <div className="flex justify-between gap-3 border-t border-dashed border-hairline pt-3"><dt className="text-stone">{base ? `${payWord(zone.kind)}ที่ต้องชำระ` : "ค่าใช้จ่าย"}</dt><dd className="text-right font-bold">{base ? formatBaht(total) : "ฟรี"}</dd></div>
          </dl>
          <CancelPolicy rule={cancelRule("event", cancelHours, total > 0)} policy={cancelPolicy} />
        </div>
      )}

      <BottomBar>
        {index > 0 && (
          <button type="button" aria-label="ย้อนกลับ" className="grid size-11 shrink-0 place-items-center rounded-full border border-white/25" onClick={() => go(STEPS[index - 1][0])}><Icon name="arrowLeft" className="size-5" /></button>
        )}
        <div className="min-w-0 flex-1 truncate text-sm text-white/70">{zone ? `${zone.name}${table ? ` · โต๊ะ ${table.label}` : ""} · ${partySize} คน` : selected.title}</div>
        {step === "zone" && zone && <PrimaryButton onClick={() => go("party")}>ต่อไป</PrimaryButton>}
        {step === "party" && <PrimaryButton onClick={() => go("contact")}>ต่อไป</PrimaryButton>}
        {step === "contact" && <PrimaryButton disabled={pending} onClick={submit}>{pending ? "กำลังส่ง…" : waiting ? "เข้าคิวรอ" : total ? `จองและชำระ ${formatBaht(total)}` : `จอง${unit(zone?.kind ?? "table")}`}</PrimaryButton>}
      </BottomBar>
    </section>
  );
}
