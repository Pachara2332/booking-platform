import Link from "next/link";
import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { formatDate, formatTime } from "@/lib/format";
import { formatBaht } from "@/lib/money";
import { localDate } from "@/lib/shop-public";
import { EventForm, ReservationActions, ZoneForm, type EventFormValues } from "./forms";

const STATUS_LABEL: Record<string, string> = { pending_payment: "รอมัดจำ", confirmed: "จองแล้ว", arrived: "เข้างานแล้ว", no_show: "ไม่มา", cancelled: "ยกเลิก" };

type Zone = { id: string; name: string; table_count: number; max_party_size: number; deposit_satang: number; sort: number };
type EventRow = { id: string; title: string; description: string | null; starts_at: string; doors_open_at: string | null; venue_name: string | null; venue_address: string | null; venue_map_url: string | null; poster_path: string | null; active: boolean; event_zones: Zone[]; event_reservations: { status: string; party_size: number }[] };
type ReservationRow = { id: string; zone_id: string; party_size: number; status: string; table_label: string | null; deposit_satang: number; created_at: string; customers: { display_name: string | null; phone: string | null } | null };
type Access = Awaited<ReturnType<typeof getShopAccess>>;

const live = (r: { status: string }) => r.status !== "cancelled";

async function loadEvents(supabase: Access["supabase"], shopId: string) {
  const now = Date.now();
  const { data } = await supabase
    .from("events")
    .select("id, title, description, starts_at, doors_open_at, venue_name, venue_address, venue_map_url, poster_path, active, event_zones(id, name, table_count, max_party_size, deposit_satang, sort), event_reservations(status, party_size)")
    .eq("shop_id", shopId)
    .gte("starts_at", new Date(now - 7 * 86_400_000).toISOString())
    .order("starts_at")
    .limit(50);
  return ((data ?? []) as EventRow[]).map((e) => ({
    ...e,
    event_zones: [...e.event_zones].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)),
    tables: e.event_zones.reduce((n, z) => n + z.table_count, 0),
    past: new Date(e.starts_at).getTime() < now,
  }));
}

export default async function EventsPage(props: PageProps<"/dashboard/[slug]/events">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (shop.type !== "event" || role === "kitchen") notFound();
  const owner = canManageShop(role);
  const events = await loadEvents(supabase, shop.id);
  const selected = events.find((e) => e.id === search.event);
  const tz = shop.timezone;

  if (!selected) {
    return (
      <div className="grid gap-4">
        <h1 className="text-xl font-bold">งานและการจองโต๊ะ</h1>
        {events.length === 0 && <p className="text-base text-zinc-500">ยังไม่มีงาน</p>}
        {events.map((e) => {
          const booked = e.event_reservations.filter(live);
          return (
            <Link key={e.id} href={`/dashboard/${slug}/events?event=${e.id}`} className={`grid gap-1 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm hover:border-brand ${e.past || !e.active ? "opacity-60" : ""}`}>
              <span className="text-base font-semibold">{e.title}{!e.active && " · ซ่อนอยู่"}{e.past && " · จบแล้ว"}</span>
              <span className="text-base text-zinc-600">{formatDate(e.starts_at, tz)} · {formatTime(e.starts_at, tz)} น.{e.venue_name && ` · ${e.venue_name}`}</span>
              <span className="text-base">จองแล้ว {booked.length}/{e.tables} โต๊ะ · {booked.reduce((n, r) => n + r.party_size, 0)} คน · {e.event_zones.length} โซน</span>
            </Link>
          );
        })}
        {owner && (
          <section className="grid gap-2">
            <h2 className="mt-2 text-lg font-semibold">เพิ่มงาน</h2>
            <EventForm slug={slug} />
          </section>
        )}
      </div>
    );
  }

  const { data: reservationData } = await supabase
    .from("event_reservations")
    .select("id, zone_id, party_size, status, table_label, deposit_satang, created_at, customers(display_name, phone)")
    .eq("shop_id", shop.id)
    .eq("event_id", selected.id)
    .order("created_at");
  const reservations = (reservationData ?? []) as unknown as ReservationRow[];
  const active = reservations.filter(live);
  const posterUrl = selected.poster_path ? supabase.storage.from("event-posters").getPublicUrl(selected.poster_path).data.publicUrl : null;
  const clock = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
  const formValues: EventFormValues = {
    id: selected.id,
    title: selected.title,
    description: selected.description,
    date: localDate(new Date(selected.starts_at), tz),
    startTime: clock(selected.starts_at),
    doorsOpen: selected.doors_open_at ? clock(selected.doors_open_at) : "",
    venueName: selected.venue_name,
    venueAddress: selected.venue_address,
    venueMapUrl: selected.venue_map_url,
    active: selected.active,
    hasPoster: Boolean(selected.poster_path),
  };

  return (
    <div className="grid gap-4">
      <Link href={`/dashboard/${slug}/events`} className="inline-flex min-h-11 items-center text-base font-medium text-brand underline">← งานทั้งหมด</Link>
      <section className="grid gap-1 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <h1 className="text-xl font-bold">{selected.title}</h1>
        <p className="text-base">{formatDate(selected.starts_at, tz)} · เริ่ม {formatTime(selected.starts_at, tz)} น.{selected.doors_open_at && ` · ประตูเปิด ${formatTime(selected.doors_open_at, tz)} น.`}</p>
        {selected.venue_name && <p className="text-base">สถานที่: {selected.venue_name}</p>}
        <p className="text-base">จองแล้ว {active.length}/{selected.tables} โต๊ะ · {active.reduce((n, r) => n + r.party_size, 0)} คน · เข้างานแล้ว {active.filter((r) => r.status === "arrived").length} โต๊ะ</p>
        <ul className="grid gap-1 pt-2 text-base text-zinc-700">
          {selected.event_zones.map((z) => {
            const used = active.filter((r) => r.zone_id === z.id).length;
            return <li key={z.id}>{z.name}: {used}/{z.table_count} โต๊ะ · {z.max_party_size} คน/โต๊ะ · {z.deposit_satang ? `มัดจำ ${formatBaht(z.deposit_satang)}` : "จองฟรี"}</li>;
          })}
        </ul>
      </section>
      <section className="grid gap-2">
        <h2 className="text-lg font-semibold">รายชื่อการจอง</h2>
        {reservations.length === 0 && <p className="text-base text-zinc-500">ยังไม่มีการจอง</p>}
        {reservations.map((r, i) => (
          <div key={r.id} className={`grid gap-2 rounded-2xl border border-zinc-200 bg-white p-4 ${r.status === "cancelled" ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-base font-semibold">{i + 1}. {r.customers?.display_name ?? "ลูกค้า"} · {r.party_size} คน</p>
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-sm">{STATUS_LABEL[r.status] ?? r.status}</span>
            </div>
            <p className="text-base text-zinc-700">{selected.event_zones.find((z) => z.id === r.zone_id)?.name}{r.table_label && ` · โต๊ะ ${r.table_label}`}{r.deposit_satang > 0 && ` · มัดจำ ${formatBaht(r.deposit_satang)}`}</p>
            {r.customers?.phone && <a href={`tel:${r.customers.phone}`} className="w-fit text-base text-brand underline">{r.customers.phone}</a>}
            <ReservationActions slug={slug} id={r.id} status={r.status} tableLabel={r.table_label} />
          </div>
        ))}
      </section>
      {owner && (
        <>
          <section className="grid gap-2">
            <h2 className="text-lg font-semibold">โซนและโต๊ะ</h2>
            {selected.event_zones.map((z) => (
              <ZoneForm key={z.id} slug={slug} eventId={selected.id} zone={{ id: z.id, name: z.name, tableCount: z.table_count, maxPartySize: z.max_party_size, deposit: z.deposit_satang }} />
            ))}
            <h3 className="text-base font-semibold">เพิ่มโซน</h3>
            <ZoneForm slug={slug} eventId={selected.id} />
          </section>
          <section className="grid gap-2">
            <h2 className="text-lg font-semibold">แก้ไขงาน</h2>
            <EventForm key={selected.id} slug={slug} event={formValues} posterUrl={posterUrl} />
          </section>
        </>
      )}
    </div>
  );
}

export const instant = false;
