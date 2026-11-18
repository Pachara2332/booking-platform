"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { BottomBar, ContactFields, emptyContact, PrimaryButton } from "@/components/customer";
import type { SavedContact } from "@/lib/customer";
import type { PublicEvent, PublicZone, ZoneKind } from "@/lib/shop-public";
import { formatDate, formatTime } from "@/lib/format";
import { formatBaht } from "@/lib/money";
import { reserveTable } from "./actions";
import { ForgetDeviceButton } from "./forget-device";
import { PaymentPanel } from "./payment-panel";
import { EventTicket } from "./event-ticket";

function when(e: PublicEvent, timeZone: string) {
  return `${formatDate(e.starts_at, timeZone)} · เริ่ม ${formatTime(e.starts_at, timeZone)} น.${e.doors_open_at ? ` · ประตูเปิด ${formatTime(e.doors_open_at, timeZone)} น.` : ""}`;
}

const unit = (kind: ZoneKind) => (kind === "ticket" ? "ที่นั่ง" : "โต๊ะ");
const payWord = (kind: ZoneKind) => (kind === "ticket" ? "ค่าบัตร" : "มัดจำ");
const maxParty = (z: PublicZone) => (z.kind === "ticket" ? Math.max(Math.min(z.max_party_size, z.left), 1) : z.max_party_size);

function leftLabel(zones: PublicZone[]) {
  const sum = (kind: ZoneKind) => zones.filter((z) => z.kind === kind).reduce((n, z) => n + z.left, 0);
  const parts = (["table", "ticket"] as const).map((kind) => [kind, sum(kind)] as const).filter(([, n]) => n > 0);
  return parts.length ? `เหลือ ${parts.map(([kind, n]) => `${n} ${unit(kind)}`).join(" · ")}` : "เต็มแล้ว";
}

function mapUrl(e: PublicEvent) {
  if (e.venue_map_url) return e.venue_map_url;
  const query = [e.venue_name, e.venue_address].filter(Boolean).join(" ");
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : null;
}

function Venue({ event }: { event: PublicEvent }) {
  const url = mapUrl(event);
  if (!event.venue_name && !event.venue_address) return null;
  return (
    <span className="grid gap-1 text-base">
      <span>สถานที่: {event.venue_name ?? event.venue_address}</span>
      {event.venue_name && event.venue_address && <span className="text-sm text-zinc-600">{event.venue_address}</span>}
      {url && <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 w-fit items-center font-semibold text-[var(--brand)] underline">เปิดแผนที่</a>}
    </span>
  );
}

type Step = "event" | "zone" | "party" | "contact";
const STEPS: [Step, string][] = [["event", "เลือกงาน"], ["zone", "เลือกโซน"], ["party", "จำนวนคน"], ["contact", "ข้อมูลติดต่อ"]];

function openEvents(events: PublicEvent[]) {
  return events.filter((e) => e.zones.some((z) => z.left > 0));
}

export function EventFlow({ slug, timeZone, events, cancelHours, saved }: { slug: string; timeZone: string; events: PublicEvent[]; cancelHours: number; saved: SavedContact | null }) {
  const router = useRouter();
  const only = openEvents(events).length === 1 ? openEvents(events)[0] : null;
  const [step, setStep] = useState<Step>(only ? "zone" : "event");
  const [eventId, setEventId] = useState<string | null>(only?.id ?? null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [partySize, setPartySize] = useState(2);
  const [contact, setContact] = useState(() => emptyContact(saved));
  const [errors, setErrors] = useState<Record<string, string>>();
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();
  const [reserved, setReserved] = useState<{ id: string; status: string; ticketCode: string; qr: string | null; event: PublicEvent; zone: PublicZone }>();
  const selected = events.find((e) => e.id === eventId);
  const zone = selected?.zones.find((z) => z.id === zoneId);
  const index = STEPS.findIndex(([key]) => key === step);
  const total = zone ? (zone.kind === "ticket" ? zone.deposit_satang * partySize : zone.deposit_satang) : 0;

  function go(next: Step) {
    setStep(next);
    setMessage(undefined);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function pickZone(z: PublicZone) {
    setZoneId(z.id);
    setPartySize((n) => Math.min(Math.max(n, 1), maxParty(z)));
    go("party");
  }

  function submit() {
    if (!selected || !zone) return;
    setMessage(undefined);
    start(async () => {
      const r = await reserveTable(slug, { eventId: selected.id, zoneId: zone.id, partySize, name: contact.name, phone: contact.useSaved ? "" : contact.phone, consent: contact.consent, useSavedPhone: contact.useSaved, rememberContact: contact.remember });
      if (r.ok) {
        setReserved({ ...r.data, event: selected, zone });
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setErrors(r.errors);
      setMessage(r.message);
      if (r.errors?.partySize) setStep("party");
      router.refresh();
    });
  }

  if (reserved?.status === "pending_payment") {
    return (
      <section className="grid gap-3">
        <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">กัน{unit(reserved.zone.kind)}ไว้ชั่วคราวแล้ว ชำระ{payWord(reserved.zone.kind)}และส่งสลิปให้ร้านตรวจก่อนหมดเวลาที่แสดง ร้านยืนยันแล้วตั๋วจะอยู่ในการจองของฉัน</p>
        <PaymentPanel slug={slug} kind="event" refId={reserved.id} title={`${reserved.zone.kind === "ticket" ? `ค่าบัตร ${partySize} ที่นั่ง` : "มัดจำโต๊ะ"} ${reserved.event.title} · ${reserved.zone.name}`} onPaid={() => router.push(`/s/${slug}/me`)} />
      </section>
    );
  }

  if (reserved) {
    return (
      <section className="grid gap-4">
        <p className="rounded-xl bg-green-50 p-3 text-base font-semibold text-green-900">จองแล้ว เก็บตั๋วนี้ไว้โชว์ที่หน้างาน</p>
        <EventTicket timeZone={timeZone} ticket={{ title: reserved.event.title, startsAt: reserved.event.starts_at, doorsOpenAt: reserved.event.doors_open_at, venueName: reserved.event.venue_name, zoneName: reserved.zone.name, kind: reserved.zone.kind, tableLabel: null, partySize, code: reserved.ticketCode, qr: reserved.qr, checkedIn: false }} />
        <Venue event={reserved.event} />
        <Link href={`/s/${slug}/me`} className="flex min-h-12 items-center justify-center rounded-xl border-2 border-[var(--brand)] font-semibold text-[var(--brand)]">ดูการจองของฉัน</Link>
      </section>
    );
  }

  if (events.length === 0) return <p className="rounded-2xl bg-white p-4 text-base text-zinc-500 shadow-sm">ยังไม่มีงานที่เปิดให้จอง</p>;

  return (
    <section className="grid gap-5">
      <ol className="grid grid-cols-4 gap-2" aria-label="ขั้นตอนการจอง">
        {STEPS.map(([key, label], i) => (
          <li key={key} aria-current={i === index ? "step" : undefined} className="grid gap-1">
            <span className={`h-1.5 rounded-full ${i <= index ? "bg-[var(--brand)]" : "bg-zinc-200"}`} />
            <span className={`text-xs ${i === index ? "font-semibold text-[var(--brand)]" : "text-zinc-500"}`}>{label}</span>
          </li>
        ))}
      </ol>
      {message && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{message}</p>}

      {step === "event" && (
        <div className="grid gap-3">
          <h2 className="text-xl font-bold">จะไปงานไหน</h2>
          {events.map((e) => {
            const left = e.zones.reduce((n, z) => n + z.left, 0);
            return (
              <button key={e.id} type="button" disabled={left === 0} onClick={() => { setEventId(e.id); setZoneId(null); go("zone"); }} className="grid overflow-hidden rounded-2xl bg-white text-left shadow-sm disabled:opacity-50">
                {e.poster_url && <Image src={e.poster_url} alt={`โปสเตอร์ ${e.title}`} width={640} height={800} unoptimized className="h-auto w-full bg-zinc-100 object-contain" />}
                <span className="grid gap-1 p-4">
                  <span className="text-lg font-bold">{e.title}</span>
                  <span className="text-base">{when(e, timeZone)}</span>
                  {(e.venue_name || e.venue_address) && <span className="text-base text-zinc-600">{e.venue_name ?? e.venue_address}</span>}
                  <span className={`text-sm font-semibold ${left ? "text-[var(--brand)]" : "text-zinc-500"}`}>{leftLabel(e.zones)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {step === "zone" && selected && (
        <div className="grid gap-3">
          <div className="grid overflow-hidden rounded-2xl bg-white shadow-sm">
            {selected.poster_url && <Image src={selected.poster_url} alt={`โปสเตอร์ ${selected.title}`} width={640} height={800} unoptimized className="h-auto max-h-80 w-full bg-zinc-100 object-contain" />}
            <div className="grid gap-1 p-4">
              <span className="text-lg font-bold">{selected.title}</span>
              <span className="text-base">{when(selected, timeZone)}</span>
              <Venue event={selected} />
              {selected.description && (
                <details className="text-sm text-zinc-600">
                  <summary className="min-h-11 cursor-pointer content-center font-medium text-[var(--brand)]">รายละเอียดงาน</summary>
                  <p className="whitespace-pre-line">{selected.description}</p>
                </details>
              )}
            </div>
          </div>
          <h2 className="text-xl font-bold">เลือกโซน</h2>
          {selected.zones.map((z) => (
            <button key={z.id} type="button" disabled={z.left === 0} onClick={() => pickZone(z)} className="flex min-h-16 items-center gap-3 rounded-2xl border-2 border-transparent bg-white p-4 text-left shadow-sm disabled:opacity-50 aria-pressed:border-[var(--brand)]" aria-pressed={z.id === zoneId}>
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-base font-bold">{z.name}</span>
                <span className="text-sm text-zinc-600">{z.left ? `เหลือ ${z.left} ${unit(z.kind)}` : "เต็มแล้ว"} · {z.kind === "ticket" ? `สูงสุด ${z.max_party_size} ที่/การจอง` : `นั่งได้ ${z.max_party_size} คน/โต๊ะ`}</span>
              </span>
              <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${z.deposit_satang ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-800"}`}>{z.deposit_satang ? `${formatBaht(z.deposit_satang)}${z.kind === "ticket" ? "/คน" : ""}` : "ฟรี"}</span>
            </button>
          ))}
        </div>
      )}

      {step === "party" && zone && (
        <div className="grid gap-4 rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="text-xl font-bold">{zone.kind === "ticket" ? "กี่ที่นั่ง" : "มากี่คน"}</h2>
          <p className="text-base text-zinc-600">{zone.name} · {zone.kind === "ticket" ? `สูงสุด ${maxParty(zone)} ที่` : `โต๊ะละไม่เกิน ${zone.max_party_size} คน`}</p>
          <div className="flex items-center justify-center gap-6">
            <button type="button" aria-label="ลดจำนวนคน" disabled={partySize <= 1} className="size-14 rounded-full border-2 border-[var(--brand)] text-2xl text-[var(--brand)] disabled:opacity-30" onClick={() => setPartySize(partySize - 1)}>−</button>
            <output className="w-16 text-center text-5xl font-bold" aria-live="polite">{partySize}</output>
            <button type="button" aria-label="เพิ่มจำนวนคน" disabled={partySize >= maxParty(zone)} className="size-14 rounded-full bg-[var(--brand)] text-2xl text-white disabled:opacity-30" onClick={() => setPartySize(partySize + 1)}>+</button>
          </div>
          {errors?.partySize && <p className="text-center text-base text-red-600">{errors.partySize}</p>}
          <p className="text-center text-base">{total ? `${payWord(zone.kind)} ${formatBaht(total)} ชำระผ่าน QR หลังกดจอง` : "จองฟรี ไม่ต้องจ่ายล่วงหน้า"}</p>
        </div>
      )}

      {step === "contact" && selected && zone && (
        <div className="grid gap-3">
          <h2 className="text-xl font-bold">จองในชื่อใคร</h2>
          <ContactFields slug={slug} saved={saved} values={contact} errors={errors} onChange={setContact} forget={saved?.canForget && <ForgetDeviceButton slug={slug} onForgotten={() => setContact({ ...emptyContact(null), consent: contact.consent })} />} />
          <dl className="grid gap-2 rounded-2xl bg-white p-4 text-base shadow-sm">
            <div className="flex justify-between gap-3"><dt className="text-zinc-500">งาน</dt><dd className="text-right font-semibold">{selected.title}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-zinc-500">โซน</dt><dd className="text-right">{zone.name}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-zinc-500">จำนวน</dt><dd className="text-right">{partySize} {zone.kind === "ticket" ? "ที่นั่ง" : "คน"}</dd></div>
            <div className="flex justify-between gap-3 border-t border-zinc-100 pt-2"><dt className="text-zinc-500">{total ? `${payWord(zone.kind)}ที่ต้องชำระ` : "ค่าใช้จ่าย"}</dt><dd className="text-right font-bold">{total ? formatBaht(total) : "ฟรี"}</dd></div>
            <p className="text-sm text-zinc-500">ยกเลิกเองได้ก่อนเริ่มงาน {cancelHours} ชม.</p>
          </dl>
        </div>
      )}

      <BottomBar>
        {index > 0 && !(only && step === "zone") && (
          <button type="button" className="min-h-12 rounded-xl border border-zinc-300 bg-white px-4 font-semibold" onClick={() => go(STEPS[index - 1][0])}>ย้อนกลับ</button>
        )}
        <div className="min-w-0 flex-1 truncate text-base text-zinc-500">{zone ? `${zone.name} · ${partySize} คน` : selected ? selected.title : "เลือกงานที่จะไป"}</div>
        {step === "party" && <PrimaryButton onClick={() => go("contact")}>ต่อไป</PrimaryButton>}
        {step === "contact" && <PrimaryButton disabled={pending} onClick={submit}>{pending ? "กำลังจอง…" : total ? `จองและชำระ ${formatBaht(total)}` : `จอง${unit(zone?.kind ?? "table")}`}</PrimaryButton>}
      </BottomBar>
    </section>
  );
}
