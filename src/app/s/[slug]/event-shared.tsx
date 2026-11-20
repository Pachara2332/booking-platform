import type { PublicEvent, PublicZone, ZoneKind } from "@/lib/shop-public";
import { formatDate, formatTime } from "@/lib/format";
import { Icon } from "@/components/icons";

export function when(e: PublicEvent, timeZone: string) {
  return `${formatDate(e.starts_at, timeZone)} · เริ่ม ${formatTime(e.starts_at, timeZone)} น.${e.doors_open_at ? ` · ประตูเปิด ${formatTime(e.doors_open_at, timeZone)} น.` : ""}`;
}

export function bookingWindow(e: PublicEvent, timeZone: string, now: number) {
  const at = (iso: string) => `${formatDate(iso, timeZone)} ${formatTime(iso, timeZone)} น.`;
  if (e.booking_opens_at && new Date(e.booking_opens_at).getTime() > now) return { open: false, closed: false, label: `เปิดจอง ${at(e.booking_opens_at)}` };
  if (e.booking_closes_at && new Date(e.booking_closes_at).getTime() <= now) return { open: false, closed: true, label: "ปิดรับจองแล้ว" };
  return { open: true, closed: false, label: e.booking_closes_at ? `ปิดรับจอง ${at(e.booking_closes_at)}` : null };
}

export type BookingWindow = ReturnType<typeof bookingWindow>;

export const unit = (kind: ZoneKind) => (kind === "ticket" ? "ที่นั่ง" : "โต๊ะ");
export const payWord = (kind: ZoneKind) => (kind === "ticket" ? "ค่าบัตร" : "มัดจำ");
export const maxParty = (z: PublicZone) => (z.kind === "ticket" ? Math.max(Math.min(z.max_party_size, z.left), 1) : z.max_party_size);

export function leftLabel(zones: PublicZone[]) {
  const sum = (kind: ZoneKind) => zones.filter((z) => z.kind === kind).reduce((n, z) => n + z.left, 0);
  const parts = (["table", "ticket"] as const).map((kind) => [kind, sum(kind)] as const).filter(([, n]) => n > 0);
  return parts.length ? `เหลือ ${parts.map(([kind, n]) => `${n} ${unit(kind)}`).join(" · ")}` : "เต็มแล้ว";
}

function mapUrl(e: PublicEvent) {
  if (e.venue_map_url) return e.venue_map_url;
  const query = [e.venue_name, e.venue_address].filter(Boolean).join(" ");
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : null;
}

export function Venue({ event }: { event: PublicEvent }) {
  const url = mapUrl(event);
  if (!event.venue_name && !event.venue_address) return null;
  return (
    <span className="flex items-start gap-3 text-base">
      <Icon name="mapPin" className="mt-1 size-4 shrink-0 text-stone" />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span>{event.venue_name ?? event.venue_address}</span>
        {event.venue_name && event.venue_address && <span className="text-sm text-stone">{event.venue_address}</span>}
      </span>
      {url && <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-zinc-300 bg-white px-4 text-sm font-medium">แผนที่</a>}
    </span>
  );
}
