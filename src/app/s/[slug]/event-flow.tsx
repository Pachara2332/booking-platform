"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { BottomBar, Chip, ContactFields, emptyContact, PrimaryButton } from "@/components/customer";
import type { SavedContact } from "@/lib/customer";
import type { PublicEvent, PublicZone, ZoneKind } from "@/lib/shop-public";
import { formatDate, formatTime } from "@/lib/format";
import { formatBaht } from "@/lib/money";
import { reserveTable } from "./actions";
import { ForgetDeviceButton } from "./forget-device";
import { PaymentPanel } from "./payment-panel";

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

export function EventFlow({ slug, timeZone, events, cancelHours, saved }: { slug: string; timeZone: string; events: PublicEvent[]; cancelHours: number; saved: SavedContact | null }) {
  const router = useRouter();
  const [eventId, setEventId] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [partySize, setPartySize] = useState(2);
  const [contact, setContact] = useState(() => emptyContact(saved));
  const [errors, setErrors] = useState<Record<string, string>>();
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();
  const [reserved, setReserved] = useState<{ id: string; status: string; event: PublicEvent; zoneName: string; kind: ZoneKind }>();
  const selected = events.find((e) => e.id === eventId);
  const zone = selected?.zones.find((z) => z.id === zoneId);

  function pickEvent(e: PublicEvent) {
    setEventId(e.id);
    const open = e.zones.filter((z) => z.left > 0);
    setZoneId(open.length === 1 ? open[0].id : null);
    if (open.length === 1) setPartySize((n) => Math.min(n, maxParty(open[0])));
  }

  function submit() {
    if (!selected || !zone) return;
    setMessage(undefined);
    start(async () => {
      const r = await reserveTable(slug, { eventId: selected.id, zoneId: zone.id, partySize, name: contact.name, phone: contact.useSaved ? "" : contact.phone, consent: contact.consent, useSavedPhone: contact.useSaved, rememberContact: contact.remember });
      if (r.ok) {
        setReserved({ ...r.data, event: selected, zoneName: zone.name, kind: zone.kind });
        return;
      }
      setErrors(r.errors);
      setMessage(r.message);
      router.refresh();
    });
  }

  if (reserved?.status === "pending_payment") {
    return (
      <section className="grid gap-3">
        <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">กัน{unit(reserved.kind)}ไว้ชั่วคราวแล้ว ชำระ{payWord(reserved.kind)}และส่งสลิปให้ร้านตรวจ ก่อนหมดเวลาที่แสดง</p>
        <PaymentPanel slug={slug} kind="event" refId={reserved.id} title={`${reserved.kind === "ticket" ? `ค่าบัตร ${partySize} ที่นั่ง` : "มัดจำโต๊ะ"} ${reserved.event.title} · ${reserved.zoneName}`} onPaid={() => router.push(`/s/${slug}/me`)} />
      </section>
    );
  }

  if (reserved) {
    return (
      <section className="grid gap-3 rounded-2xl bg-white p-4 text-base shadow-sm">
        <p className="text-lg font-bold text-[var(--brand)]">จอง{unit(reserved.kind)}แล้ว</p>
        <p className="font-semibold">{reserved.event.title}</p>
        <p>{when(reserved.event, timeZone)}</p>
        <Venue event={reserved.event} />
        <p>{reserved.zoneName} · {partySize} คน</p>
        <Link href={`/s/${slug}/me`} className="inline-flex min-h-11 items-center font-semibold text-[var(--brand)] underline">ดูการจองของฉัน</Link>
      </section>
    );
  }

  return (
    <section className="grid gap-5">
      {message && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{message}</p>}
      <div className="grid gap-3">
        <h2 className="text-lg font-bold">งานที่เปิดจอง</h2>
        {events.length === 0 && <p className="rounded-2xl bg-white p-4 text-base text-zinc-500 shadow-sm">ยังไม่มีงานที่เปิดให้จอง</p>}
        {events.map((e) => {
          const left = e.zones.reduce((n, z) => n + z.left, 0);
          const active = e.id === eventId;
          return (
            <button
              key={e.id}
              type="button"
              disabled={left === 0}
              aria-pressed={active}
              onClick={() => pickEvent(e)}
              className={`grid gap-2 overflow-hidden rounded-2xl border-2 bg-white text-left shadow-sm disabled:opacity-50 ${active ? "border-[var(--brand)]" : "border-transparent"}`}
            >
              {e.poster_url && <Image src={e.poster_url} alt={`โปสเตอร์ ${e.title}`} width={640} height={800} unoptimized className="h-auto w-full bg-zinc-100 object-contain" />}
              <span className="grid gap-1 px-4 pb-4 pt-2">
                <span className="text-lg font-bold">{e.title}</span>
                <span className="text-base">{when(e, timeZone)}</span>
                {(e.venue_name || e.venue_address) && <span className="text-base">สถานที่: {e.venue_name ?? e.venue_address}</span>}
                {e.description && <span className="whitespace-pre-line text-sm text-zinc-600">{e.description}</span>}
                <span className={`text-sm font-semibold ${left ? "text-[var(--brand)]" : "text-zinc-500"}`}>{leftLabel(e.zones)}</span>
              </span>
            </button>
          );
        })}
      </div>

      {selected && (selected.venue_name || selected.venue_address) && (
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <Venue event={selected} />
        </div>
      )}

      {selected && (
        <div className="grid gap-2">
          <h2 className="text-lg font-bold">เลือกโซน</h2>
          <div className="grid gap-2">
            {selected.zones.map((z) => (
              <Chip key={z.id} selected={z.id === zoneId} disabled={z.left === 0} onClick={() => { setZoneId(z.id); setPartySize((n) => Math.min(n, maxParty(z))); }}>
                <span className="flex flex-wrap items-center justify-between gap-2 text-left">
                  <span>{z.name}</span>
                  <span className="text-sm font-normal">{z.left ? `เหลือ ${z.left} ${unit(z.kind)}` : "เต็ม"} · {z.kind === "ticket" ? `≤${z.max_party_size} ที่นั่ง/การจอง` : `≤${z.max_party_size} คน/โต๊ะ`} · {z.deposit_satang ? `${payWord(z.kind)} ${formatBaht(z.deposit_satang)}${z.kind === "ticket" ? "/คน" : ""}` : "จองฟรี"}</span>
                </span>
              </Chip>
            ))}
          </div>
          {errors?.zoneId && <p className="text-base text-red-600">{errors.zoneId}</p>}
        </div>
      )}

      {zone && (
        <>
          <div className="grid gap-2 rounded-2xl bg-white p-4 shadow-sm">
            <span className="text-base font-medium">{zone.kind === "ticket" ? "จำนวนที่นั่ง (คน)" : "จำนวนคน"}</span>
            <div className="flex items-center gap-3">
              <button type="button" aria-label="ลดจำนวนคน" disabled={partySize <= 1} className="size-11 rounded-full border border-[var(--brand)] text-xl text-[var(--brand)] disabled:opacity-40" onClick={() => setPartySize(partySize - 1)}>−</button>
              <output className="w-10 text-center text-xl font-bold">{partySize}</output>
              <button type="button" aria-label="เพิ่มจำนวนคน" disabled={partySize >= maxParty(zone)} className="size-11 rounded-full bg-[var(--brand)] text-xl text-white disabled:opacity-40" onClick={() => setPartySize(partySize + 1)}>+</button>
            </div>
            {errors?.partySize && <p className="text-base text-red-600">{errors.partySize}</p>}
            <p className="text-sm text-zinc-500">{zone.deposit_satang ? (zone.kind === "ticket" ? `ค่าบัตร ${formatBaht(zone.deposit_satang)} ต่อคน รวม ${formatBaht(zone.deposit_satang * partySize)} ชำระผ่าน QR หลังกดจอง · ` : `มัดจำ ${formatBaht(zone.deposit_satang)} ต่อโต๊ะ ชำระผ่าน QR หลังกดจอง · `) : ""}ยกเลิกเองได้ก่อนเริ่มงาน {cancelHours} ชม.</p>
          </div>
          <ContactFields slug={slug} saved={saved} values={contact} errors={errors} onChange={setContact} forget={saved?.canForget && <ForgetDeviceButton slug={slug} onForgotten={() => setContact({ ...emptyContact(null), consent: contact.consent })} />} />
        </>
      )}

      <BottomBar>
        <div className="min-w-0 flex-1 truncate text-base text-zinc-500">{selected ? `${selected.title}${zone ? ` · ${zone.name} · ${partySize} คน` : ""}` : "เลือกงานที่จะไป"}</div>
        <PrimaryButton disabled={!zone || pending} onClick={submit}>
          {pending ? "กำลังจอง…" : !selected ? "เลือกงาน" : !zone ? "เลือกโซน" : zone.deposit_satang ? `จองและชำระ${payWord(zone.kind)}` : `จอง${unit(zone.kind)}`}
        </PrimaryButton>
      </BottomBar>
    </section>
  );
}
