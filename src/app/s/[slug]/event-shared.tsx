import type { PublicEvent, PublicZone, ZoneKind } from "@/lib/shop-public";
import { formatDate, formatTime } from "@/lib/format";

export function when(e: PublicEvent, timeZone: string) {
  return `${formatDate(e.starts_at, timeZone)} · เริ่ม ${formatTime(e.starts_at, timeZone)} น.${e.doors_open_at ? ` · ประตูเปิด ${formatTime(e.doors_open_at, timeZone)} น.` : ""}`;
}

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
    <span className="grid gap-1 text-base">
      <span>สถานที่: {event.venue_name ?? event.venue_address}</span>
      {event.venue_name && event.venue_address && <span className="text-sm text-zinc-600">{event.venue_address}</span>}
      {url && <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 w-fit items-center font-semibold text-[var(--brand)] underline">เปิดแผนที่</a>}
    </span>
  );
}
