import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import type { CSSProperties } from "react";
import { brandColor, formatDate, formatTime } from "@/lib/format";
import { formatBaht } from "@/lib/money";
import { zonedTime } from "@/lib/booking/availability";
import { dashboardDateRange, type DashboardPeriod } from "@/lib/dashboard-period";
import { localDate } from "@/lib/shop-public";
import { ShopMetrics } from "../metrics";
import { summarizeEvent, type SummaryPayment } from "@/lib/event-summary";
import { EventSummaryPanel } from "./summary";
import { hasTicket, ticketQrDataUrl, ticketToShow } from "@/lib/event-ticket";
import { auditActor, describeAudit, type AuditEntry } from "@/lib/event-audit";
import { loginName } from "@/lib/login-id";
import { EventTicket } from "@/app/s/[slug]/event-ticket";
import { CancelEventForm, DiscountCodeForm, DiscountToggle, EventForm, ReservationActions, WalkInForm, ZoneForm, type EventFormValues, type ZoneKind } from "./forms";
import { inputClass } from "@/components/form";
import { ShareEventLink } from "./share-event-link";
import { FloorPlanEditor, type PlanPin } from "./floor-plan";
import { STATUS_LABEL, STATUSES, eventHref, eventPublicPath, eventTab, filterReservations, searchTerm, statusFilter } from "./view";

type Zone = { id: string; name: string; kind: ZoneKind; table_count: number; max_party_size: number; deposit_satang: number; min_spend_satang: number; sort: number };
type Booked = { zone_id: string; status: string; party_size: number };
type EventRow = { id: string; title: string; description: string | null; starts_at: string; doors_open_at: string | null; booking_opens_at: string | null; booking_closes_at: string | null; venue_name: string | null; venue_address: string | null; venue_map_url: string | null; poster_path: string | null; floor_plan_path: string | null; active: boolean; cancelled_at: string | null; event_zones: Zone[]; event_reservations: Booked[] };
type Metrics = { confirmed_satang: number; pending_satang: number; pending_count: number; customer_count: number };
type ReservationRow = { id: string; zone_id: string; party_size: number; status: string; table_label: string | null; deposit_satang: number; created_at: string; ticket_code: string; arrived_count: number; discount_code_id: string | null; customers: { display_name: string | null; phone: string | null } | null };
type Access = Awaited<ReturnType<typeof getShopAccess>>;

const live = (r: { status: string }) => r.status !== "cancelled";
const unit = (kind: ZoneKind) => (kind === "ticket" ? "ที่นั่ง" : "โต๊ะ");

function zoneBooked(zone: Zone, reservations: Booked[]) {
  return reservations.filter((r) => r.zone_id === zone.id && live(r)).reduce((n, r) => n + (zone.kind === "ticket" ? r.party_size : 1), 0);
}

function capacityLine(zones: Zone[], reservations: Booked[]) {
  return (["table", "ticket"] as const)
    .map((kind) => zones.filter((z) => z.kind === kind))
    .filter((list) => list.length > 0)
    .map((list) => `${list.reduce((n, z) => n + zoneBooked(z, reservations), 0)}/${list.reduce((n, z) => n + z.table_count, 0)} ${unit(list[0].kind)}`)
    .join(" · ");
}

async function loadMetrics(supabase: Access["supabase"], shop: Access["shop"], period: DashboardPeriod) {
  await connection();
  const range = dashboardDateRange(localDate(new Date(), shop.timezone), period);
  return supabase
    .rpc("shop_payment_metrics", { p_shop: shop.id, p_start: zonedTime(range.start, "00:00", shop.timezone).toISOString(), p_end: zonedTime(range.end, "00:00", shop.timezone).toISOString() })
    .single<Metrics>();
}

async function loadPayments(supabase: Access["supabase"], shopId: string, eventIds: string[]) {
  if (!eventIds.length) return new Map<string, SummaryPayment[]>();
  const { data } = await supabase
    .from("payments")
    .select("status, paid_satang, reported_paid_satang, review_requested_at, event_reservations!inner(event_id)")
    .eq("shop_id", shopId)
    .in("event_reservations.event_id", eventIds);
  const byEvent = new Map<string, SummaryPayment[]>();
  for (const row of (data ?? []) as unknown as (SummaryPayment & { event_reservations: { event_id: string } })[]) {
    byEvent.set(row.event_reservations.event_id, [...(byEvent.get(row.event_reservations.event_id) ?? []), row]);
  }
  return byEvent;
}

function zonePrice(z: Zone) {
  return z.deposit_satang ? `${z.kind === "ticket" ? "บัตร" : "มัดจำ"} ${formatBaht(z.deposit_satang)}${z.kind === "ticket" ? "/คน" : "/โต๊ะ"}` : "ฟรี";
}

async function loadEvents(supabase: Access["supabase"], shopId: string) {
  const now = Date.now();
  const { data } = await supabase
    .from("events")
    .select("id, title, description, starts_at, doors_open_at, booking_opens_at, booking_closes_at, venue_name, venue_address, venue_map_url, poster_path, floor_plan_path, active, cancelled_at, event_zones(id, name, kind, table_count, max_party_size, deposit_satang, min_spend_satang, sort), event_reservations(zone_id, status, party_size)")
    .eq("shop_id", shopId)
    .gte("starts_at", new Date(now - 7 * 86_400_000).toISOString())
    .order("starts_at")
    .limit(50);
  return ((data ?? []) as EventRow[]).map((e) => ({
    ...e,
    event_zones: [...e.event_zones].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)),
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
    const requested = search.period;
    const period: DashboardPeriod = requested === "week" || requested === "month" || requested === "year" ? requested : "day";
    const [metrics, payments] = await Promise.all([owner ? loadMetrics(supabase, shop, period) : null, owner ? loadPayments(supabase, shop.id, events.map((e) => e.id)) : new Map<string, SummaryPayment[]>()]);
    return (
      <div className="grid gap-4">
        <h1 className="text-xl font-bold">งานและการจองโต๊ะ</h1>
        {metrics?.error && <p role="alert" className="rounded-2xl bg-amber-50 p-4 text-amber-900">โหลดสรุปยอดและลูกค้าไม่สำเร็จ กรุณาลองโหลดหน้าอีกครั้ง</p>}
        {metrics && !metrics.error && (
          <ShopMetrics
            slug={slug}
            basePath={`/dashboard/${slug}/events`}
            period={period}
            confirmedSatang={metrics.data?.confirmed_satang ?? 0}
            pendingSatang={metrics.data?.pending_satang ?? 0}
            pendingCount={metrics.data?.pending_count ?? 0}
            customerCount={metrics.data?.customer_count ?? 0}
          />
        )}
        {events.length === 0 && <p className="text-base text-zinc-500">ยังไม่มีงาน</p>}
        {events.length > 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {events.map((e) => {
            const s = summarizeEvent(e.event_zones, e.event_reservations, payments.get(e.id) ?? []);
            const poster = e.poster_path ? supabase.storage.from("event-posters").getPublicUrl(e.poster_path).data.publicUrl : null;
            const badge = e.cancelled_at ? "ยกเลิกแล้ว" : !e.active ? "ซ่อนอยู่" : e.past ? "จบแล้ว" : null;
            return (
              <Link key={e.id} href={`/dashboard/${slug}/events?event=${e.id}`} className={`group grid content-start overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm hover:border-brand ${e.past || !e.active ? "opacity-60" : ""}`}>
                <span className="relative block aspect-[4/5] bg-zinc-100">
                  {poster
                    ? <Image src={poster} alt={`โปสเตอร์ ${e.title}`} width={400} height={500} unoptimized className="size-full object-cover" />
                    : <span className="grid size-full place-items-center bg-brand/10 p-3 text-center text-base font-semibold text-brand">{e.title}</span>}
                  {badge && <span className="absolute top-2 left-2 rounded-full bg-zinc-900/75 px-2.5 py-1 text-xs font-semibold text-white">{badge}</span>}
                  {s.money.awaitingReviewCount > 0 && <span className="absolute top-2 right-2 rounded-full bg-amber-400 px-2.5 py-1 text-xs font-semibold text-amber-950">รอตรวจสลิป {s.money.awaitingReviewCount}</span>}
                </span>
                <span className="grid gap-0.5 p-3">
                  <span className="line-clamp-2 text-base font-semibold">{e.title}</span>
                  <span className="text-sm text-zinc-600">{formatDate(e.starts_at, tz)} · {formatTime(e.starts_at, tz)} น.</span>
                  <span className="text-sm tabular-nums">จองแล้ว {capacityLine(e.event_zones, e.event_reservations)} · {s.peopleBooked} คน</span>
                  {e.past && <span className="text-sm text-zinc-600 tabular-nums">เข้างาน {s.peopleArrived} คน ({s.attendance}%)</span>}
                </span>
              </Link>
            );
          })}
        </div>}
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
    .select("id, zone_id, party_size, status, table_label, deposit_satang, created_at, ticket_code, arrived_count, discount_code_id, customers(display_name, phone)")
    .eq("shop_id", shop.id)
    .eq("event_id", selected.id)
    .order("created_at");
  const reservations = (reservationData ?? []) as unknown as ReservationRow[];
  const tab = eventTab(search.tab, owner);
  const q = searchTerm(search.q);
  const status = statusFilter(search.status);
  const { counts, shown: listed } = filterReservations(reservations, q, status);
  const { data: waitData } = tab === "door"
    ? await supabase
        .from("event_waitlist")
        .select("id, party_size, status, notified_at, zone_id, customers(display_name, phone)")
        .eq("shop_id", shop.id)
        .eq("event_id", selected.id)
        .in("status", ["waiting", "notified"])
        .order("created_at")
    : { data: null };
  const settings = owner && tab === "settings";
  const { data: codeData } = settings
    ? await supabase.from("event_discount_codes").select("id, code, kind, value, max_uses, expires_at, active").eq("shop_id", shop.id).eq("event_id", selected.id).order("created_at")
    : { data: null };
  const [{ data: pinData }, { data: sourceData }] = settings
    ? await Promise.all([
        supabase.from("event_tables").select("id, zone_id, label, x, y").eq("shop_id", shop.id).eq("event_id", selected.id).order("label"),
        selected.floor_plan_path ? Promise.resolve({ data: [] }) : supabase.from("events").select("id, title").eq("shop_id", shop.id).neq("id", selected.id).not("floor_plan_path", "is", null).order("starts_at", { ascending: false }).limit(20),
      ])
    : [{ data: null }, { data: null }];
  const codes = (codeData ?? []) as { id: string; code: string; kind: "percent" | "amount"; value: number; max_uses: number | null; expires_at: string | null; active: boolean }[];
  const [{ data: auditData }, { data: memberData }] = settings
    ? await Promise.all([
        supabase.from("audit_log").select("id, actor, action, entity_id, data, created_at").eq("shop_id", shop.id).eq("entity", "event_reservation").eq("data->>eventId", selected.id).order("created_at", { ascending: false }).limit(50),
        supabase.rpc("shop_member_list", { p_shop: shop.id }),
      ])
    : [{ data: null }, { data: null }];
  const history = (auditData ?? []) as (AuditEntry & { id: number; entity_id: string; created_at: string })[];
  const members = new Map(((memberData ?? []) as { user_id: string; email: string }[]).map((m) => [m.user_id, loginName(m.email)]));
  const guestOf = (id: string) => reservations.find((r) => r.id === id)?.customers?.display_name ?? "ลูกค้า";
  const codeUses = (id: string) => reservations.filter((r) => r.discount_code_id === id && r.status !== "cancelled").length;
  const waitlist = (waitData ?? []) as unknown as { id: string; party_size: number; status: string; notified_at: string | null; zone_id: string; customers: { display_name: string | null; phone: string | null } | null }[];
  const summary = summarizeEvent(selected.event_zones, reservations, owner && tab === "door" ? (await loadPayments(supabase, shop.id, [selected.id])).get(selected.id) ?? [] : []);
  const open = reservations.filter((r) => r.status === "pending_payment" || r.status === "confirmed");
  const paid = open.filter((r) => r.status === "confirmed" && r.deposit_satang > 0);
  const zoneOf = (id: string) => selected.event_zones.find((z) => z.id === id);
  const shown = tab === "door" ? ticketToShow(reservations, search.ticket) : undefined;
  const walkInOpen = !selected.cancelled_at && new Date(selected.starts_at).getTime() > new Date().getTime() - 86_400_000;
  const tableZones = selected.event_zones.filter((z) => z.kind === "table").map((z) => {
    const live = reservations.filter((r) => r.zone_id === z.id && r.status !== "cancelled");
    const labels = live.filter((r) => r.table_label).sort((a, b) => (a.table_label ?? "").localeCompare(b.table_label ?? "", "th", { numeric: true }));
    const count = new Map<string, number>();
    for (const r of labels) count.set(r.table_label!, (count.get(r.table_label!) ?? 0) + 1);
    return { zone: z, labels, unassigned: live.length - labels.length, duplicate: (label: string) => (count.get(label) ?? 0) > 1 };
  }).filter((t) => t.labels.length || t.unassigned);
  const shownZone = shown && zoneOf(shown.zone_id);
  const { data: theme } = shown ? await supabase.from("shops").select("theme").eq("id", shop.id).maybeSingle<{ theme: { brand?: string } | null }>() : { data: null };
  const shownQr = shown?.status === "confirmed" ? await ticketQrDataUrl(slug, shown.ticket_code) : null;
  const cancelSummary = [
    `จะยกเลิกการจองที่ยังเปิดอยู่ ${open.length} รายการ (รอชำระ ${open.filter((r) => r.status === "pending_payment").length} · ยืนยันแล้ว ${open.filter((r) => r.status === "confirmed").length})`,
    ...(paid.length ? [`ชำระมัดจำหรือค่าบัตรแล้ว ${paid.length} รายการ รวม ${formatBaht(paid.reduce((n, r) => n + r.deposit_satang, 0))} ต้องคืนเงิน รายการที่ชำระผ่านระบบจะขึ้น "รอคืนเงิน" ที่หน้าการชำระเงิน`] : []),
    "งานจะหายจากหน้าลูกค้า ลูกค้าที่เชื่อม LINE จะได้รับข้อความแจ้งยกเลิก",
  ];
  const takenLabels = new Set(reservations.filter((r) => r.status !== "cancelled" && r.table_label).map((r) => r.table_label));
  const pins: PlanPin[] = ((pinData ?? []) as Omit<PlanPin, "taken">[]).map((p) => ({ ...p, x: Number(p.x), y: Number(p.y), taken: takenLabels.has(p.label) }));
  const planUrl = selected.floor_plan_path ? supabase.storage.from("event-posters").getPublicUrl(selected.floor_plan_path).data.publicUrl : null;
  const posterUrl = selected.poster_path ? supabase.storage.from("event-posters").getPublicUrl(selected.poster_path).data.publicUrl : null;
  const clock = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
  const formValues: EventFormValues = {
    id: selected.id,
    title: selected.title,
    description: selected.description,
    date: localDate(new Date(selected.starts_at), tz),
    startTime: clock(selected.starts_at),
    doorsOpen: selected.doors_open_at ? clock(selected.doors_open_at) : "",
    bookingOpens: selected.booking_opens_at ? `${localDate(new Date(selected.booking_opens_at), tz)}T${clock(selected.booking_opens_at)}` : "",
    bookingCloses: selected.booking_closes_at ? `${localDate(new Date(selected.booking_closes_at), tz)}T${clock(selected.booking_closes_at)}` : "",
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
        <h1 className="text-xl font-bold">{selected.title}{selected.cancelled_at && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 align-middle text-sm font-semibold text-red-700">ยกเลิกแล้ว</span>}</h1>
        <p className="text-base">{formatDate(selected.starts_at, tz)} · เริ่ม {formatTime(selected.starts_at, tz)} น.{selected.doors_open_at && ` · ประตูเปิด ${formatTime(selected.doors_open_at, tz)} น.`}</p>
        {selected.venue_name && <p className="text-base">สถานที่: {selected.venue_name}</p>}
        {selected.active && !selected.cancelled_at && <ShareEventLink path={eventPublicPath(slug, selected.id)} title={selected.title} />}
      </section>
      <nav aria-label="ส่วนของงาน" className="flex flex-wrap gap-2">
        {([["door", "วันงาน"], ["list", `รายชื่อ (${reservations.length})`], ...(owner ? [["settings", "ตั้งค่างาน"] as const] : [])] as const).map(([value, label]) => (
          <Link key={value} href={eventHref(selected.id, { tab: value })} aria-current={tab === value ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-xl px-4 text-base font-semibold ${tab === value ? "bg-brand text-white" : "border border-zinc-300 bg-white text-zinc-700"}`}>
            {label}
          </Link>
        ))}
      </nav>
      {tab === "door" && (
        <>
          <EventSummaryPanel showMoney={owner} summary={summary} zonePrices={Object.fromEntries(selected.event_zones.map((z) => [z.id, zonePrice(z)]))} />
          {shown && shownZone && (
            <section id="ticket" className="grid w-full max-w-sm gap-2" style={{ "--brand": brandColor({ type: shop.type, theme: theme?.theme }) } as CSSProperties}>
              <h2 className="text-lg font-semibold">ตั๋วของ {shown.customers?.display_name ?? "ลูกค้า"}</h2>
              <EventTicket timeZone={tz} ticket={{ title: selected.title, startsAt: selected.starts_at, doorsOpenAt: selected.doors_open_at, venueName: selected.venue_name, zoneName: shownZone.name, kind: shownZone.kind, tableLabel: shown.table_label, partySize: shown.party_size, code: shown.ticket_code, qr: shownQr, checkedIn: shown.status === "arrived" }} />
              <p className="text-sm text-zinc-500">แคปหน้าจอส่งให้ลูกค้า หรือให้ทีมงานหน้าประตูสแกน QR นี้ได้เลย</p>
              <Link href={eventHref(selected.id, { tab: "door" })} scroll={false} className="inline-flex min-h-11 w-fit items-center rounded-xl border border-zinc-300 px-4 text-base font-medium">ปิดตั๋ว</Link>
            </section>
          )}
          {walkInOpen && (
            <section className="grid gap-2">
              <h2 className="text-lg font-semibold">เพิ่ม walk-in หน้างาน</h2>
              <p className="text-sm text-zinc-500">ลูกค้าที่มาหน้างานโดยไม่ได้จอง เพิ่มแล้วนับว่าเช็คอินทันที ไม่เก็บมัดจำผ่านระบบ</p>
              <WalkInForm slug={slug} eventId={selected.id} zones={selected.event_zones.map((z) => ({ id: z.id, name: z.name, kind: z.kind, maxPartySize: z.max_party_size, left: Math.max(z.table_count - zoneBooked(z, reservations), 0) }))} />
            </section>
          )}
          {tableZones.length > 0 && (
            <section className="grid gap-2">
              <h2 className="text-lg font-semibold">ภาพรวมโต๊ะ</h2>
              {tableZones.map(({ zone, labels, unassigned, duplicate }) => (
                <div key={zone.id} className="grid gap-2 rounded-2xl border border-zinc-200 bg-white p-4">
                  <p className="text-base font-semibold">{zone.name} · กำหนดโต๊ะแล้ว {labels.length}{unassigned ? ` · ยังไม่กำหนด ${unassigned}` : ""}</p>
                  <ul className="flex flex-wrap gap-2">
                    {labels.map((r) => (
                      <li key={r.id} className={`rounded-xl border px-3 py-1.5 text-sm ${duplicate(r.table_label!) ? "border-red-300 bg-red-50 text-red-700" : r.status === "arrived" ? "border-green-200 bg-green-50 text-green-800" : "border-zinc-200 bg-zinc-50"}`}>
                        <span className="font-bold">{r.table_label}</span> {r.customers?.display_name ?? "ลูกค้า"}{duplicate(r.table_label!) ? " · ซ้ำ" : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
          {waitlist.length > 0 && (
            <section className="grid gap-2">
              <h2 className="text-lg font-semibold">คิวรอ {waitlist.length} รายการ</h2>
              <p className="text-sm text-zinc-500">มีคนยกเลิกเมื่อไหร่ ระบบแจ้งคิวแรกที่ที่ว่างพอทาง LINE/Messenger ให้เอง คนที่ไม่ได้เชื่อม LINE ให้โทรแจ้งตามเบอร์</p>
              <ol className="grid gap-2">
                {waitlist.map((w, i) => (
                  <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-white p-3">
                    <span className="text-base">{i + 1}. <span className="font-semibold">{w.customers?.display_name ?? "ลูกค้า"}</span> · {w.party_size} คน · {zoneOf(w.zone_id)?.name}</span>
                    <span className="flex flex-wrap items-center gap-2">
                      {w.customers?.phone && <a href={`tel:${w.customers.phone}`} className="text-base text-brand underline">{w.customers.phone}</a>}
                      <span className={`rounded-full px-2 py-0.5 text-sm ${w.status === "notified" ? "bg-amber-50 text-amber-900" : "bg-zinc-100"}`}>{w.status === "notified" && w.notified_at ? `แจ้งแล้ว ${formatTime(w.notified_at, tz)} น.` : "รอ"}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}
      {tab === "list" && (
        <section className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">รายชื่อการจอง</h2>
            {reservations.length > 0 && <a href={`/dashboard/${slug}/events/export?event=${selected.id}`} download className="inline-flex min-h-11 items-center rounded-xl border border-zinc-300 px-3 text-base font-medium">ดาวน์โหลดรายชื่อ (CSV)</a>}
          </div>
          {reservations.length === 0 && <p className="text-base text-zinc-500">ยังไม่มีการจอง</p>}
          {reservations.length > 0 && (
            <>
              <form role="search" className="flex gap-2">
                <input type="hidden" name="event" value={selected.id} />
                <input type="hidden" name="tab" value="list" />
                {status !== "all" && <input type="hidden" name="status" value={status} />}
                <input type="search" name="q" defaultValue={q} aria-label="ค้นหาการจอง" placeholder="ชื่อ เบอร์ รหัสตั๋ว หรือโต๊ะ" className={`${inputClass} min-w-0 flex-1`} />
                <button type="submit" className="min-h-12 shrink-0 rounded-xl bg-brand px-4 text-base font-semibold text-white">ค้นหา</button>
              </form>
              {q && <Link href={eventHref(selected.id, { tab: "list", status })} className="inline-flex min-h-11 w-fit items-center text-base font-medium text-brand underline">ล้างคำค้นหา</Link>}
              <div aria-label="กรองตามสถานะ" className="flex flex-wrap gap-2">
                {(["all", ...STATUSES] as const).map((value) => (
                  <Link key={value} href={eventHref(selected.id, { tab: "list", q, status: value })} aria-current={status === value ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold tabular-nums ${status === value ? "bg-brand text-white" : "border border-zinc-300 bg-white text-zinc-700"}`}>
                    {value === "all" ? "ทั้งหมด" : STATUS_LABEL[value]} {counts[value]}
                  </Link>
                ))}
              </div>
              {listed.length === 0 && <p className="text-base text-zinc-500">ไม่พบรายการที่ตรงกับการค้นหา</p>}
            </>
          )}
          {listed.map(({ row: r, n }) => (
            <div key={r.id} className={`grid gap-2 rounded-2xl border border-zinc-200 bg-white p-4 ${r.status === "cancelled" ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-base font-semibold">{n}. {r.customers?.display_name ?? "ลูกค้า"} · {r.party_size} คน</p>
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-sm">{r.status === "arrived" ? `เข้าแล้ว ${r.arrived_count}/${r.party_size}` : STATUS_LABEL[r.status] ?? r.status}</span>
              </div>
              <p className="text-base text-zinc-700">{zoneOf(r.zone_id)?.name}{r.table_label && ` · โต๊ะ ${r.table_label}`}{r.deposit_satang > 0 && ` · ${zoneOf(r.zone_id)?.kind === "ticket" ? "ค่าบัตร" : "มัดจำ"} ${formatBaht(r.deposit_satang)}`}</p>
              {r.customers?.phone && <a href={`tel:${r.customers.phone}`} className="w-fit text-base text-brand underline">{r.customers.phone}</a>}
              {hasTicket(r.status) && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm text-zinc-500">รหัสตั๋ว {r.ticket_code}</span>
                  <Link href={`${eventHref(selected.id, { tab: "door", ticket: r.id })}#ticket`} className="inline-flex min-h-11 items-center rounded-xl border border-zinc-300 px-3 text-base font-medium">ดูตั๋ว</Link>
                </div>
              )}
              <ReservationActions slug={slug} id={r.id} status={r.status} tableLabel={r.table_label} tables={zoneOf(r.zone_id)?.kind !== "ticket"} zoneId={r.zone_id} partySize={r.party_size} zones={selected.event_zones.map((z) => ({ id: z.id, name: z.name, maxPartySize: z.max_party_size }))} />
            </div>
          ))}
        </section>
      )}
      {settings && (
        <>
          {history.length > 0 && (
            <section className="grid gap-2">
              <details className="rounded-2xl border border-zinc-200 bg-white p-4">
                <summary className="min-h-11 cursor-pointer content-center text-lg font-semibold">ประวัติการแก้ไข ({history.length} ล่าสุด)</summary>
                <ol className="grid gap-2 pt-2">
                  {history.map((h) => (
                    <li key={h.id} className="grid gap-0.5 border-t border-zinc-100 pt-2 text-base">
                      <span className="text-sm text-zinc-500">{formatDate(h.created_at, tz)} {formatTime(h.created_at, tz)} น. · {auditActor(h, members)}</span>
                      <span><span className="font-semibold">{guestOf(h.entity_id)}</span> · {describeAudit(h, (id) => zoneOf(id)?.name)}</span>
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          )}
          {selected.cancelled_at && <p className="text-base text-zinc-500">งานนี้ยกเลิกแล้ว แก้ไขงาน โซน และโค้ดส่วนลดไม่ได้</p>}
          {!selected.cancelled_at && (
            <>
              <section className="grid gap-2">
                <h2 className="text-lg font-semibold">โค้ดส่วนลด</h2>
                {codes.map((c) => (
                  <div key={c.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-white p-3 ${c.active ? "" : "opacity-60"}`}>
                    <span className="text-base"><span className="font-mono font-bold">{c.code}</span> · ลด {c.kind === "percent" ? `${c.value}%` : formatBaht(c.value)} · ใช้แล้ว {codeUses(c.id)}{c.max_uses ? `/${c.max_uses}` : ""}{c.expires_at ? ` · หมดอายุ ${formatDate(c.expires_at, tz)} ${formatTime(c.expires_at, tz)} น.` : ""}{c.active ? "" : " · ปิดอยู่"}</span>
                    <DiscountToggle slug={slug} id={c.id} active={c.active} />
                  </div>
                ))}
                <DiscountCodeForm slug={slug} eventId={selected.id} />
              </section>
              <section className="grid gap-2">
                <h2 className="text-lg font-semibold">โซน โต๊ะ และที่นั่ง</h2>
                {selected.event_zones.map((z) => (
                  <ZoneForm
                    key={z.id}
                    slug={slug}
                    eventId={selected.id}
                    zone={{ id: z.id, name: z.name, kind: z.kind, tableCount: z.table_count, maxPartySize: z.max_party_size, deposit: z.deposit_satang, minSpend: z.min_spend_satang, booked: zoneBooked(z, reservations), locked: reservations.some((r) => r.zone_id === z.id) }}
                  />
                ))}
                <h3 className="text-base font-semibold">เพิ่มโซน</h3>
                <ZoneForm slug={slug} eventId={selected.id} />
              </section>
              <section className="grid gap-2">
                <h2 className="text-lg font-semibold">แผนผังโต๊ะ</h2>
                <FloorPlanEditor slug={slug} eventId={selected.id} planUrl={planUrl} zones={selected.event_zones.filter((z) => z.kind === "table").map((z) => ({ id: z.id, name: z.name }))} pins={pins} sources={(sourceData ?? []) as { id: string; title: string }[]} />
              </section>
              <section className="grid gap-2">
                <h2 className="text-lg font-semibold">แก้ไขงาน</h2>
                <EventForm key={selected.id} slug={slug} event={formValues} posterUrl={posterUrl} />
              </section>
              {!selected.past && (
                <section className="grid gap-2">
                  <h2 className="text-lg font-semibold text-red-700">ยกเลิกงานนี้</h2>
                  <CancelEventForm slug={slug} eventId={selected.id} summary={cancelSummary} />
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

export const instant = false;
