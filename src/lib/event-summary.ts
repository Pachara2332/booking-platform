export type SummaryZone = { id: string; name: string; kind: "table" | "ticket"; table_count: number };
export type SummaryReservation = { zone_id: string; status: string; party_size: number };
export type SummaryPayment = { status: string; paid_satang: number | null; reported_paid_satang: number | null; review_requested_at: string | null };

const STATUSES = ["pending_payment", "confirmed", "arrived", "no_show", "cancelled"] as const;
type Status = (typeof STATUSES)[number];

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export function summarizeEvent(zones: SummaryZone[], reservations: SummaryReservation[], payments: SummaryPayment[]) {
  const count = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
  for (const r of reservations) if (r.status in count) count[r.status as Status] += 1;
  const live = reservations.filter((r) => r.status !== "cancelled");
  const settled = live.filter((r) => r.status !== "pending_payment");
  const people = (list: SummaryReservation[]) => list.reduce((n, r) => n + r.party_size, 0);
  const arrived = live.filter((r) => r.status === "arrived");
  const zoneRows = zones.map((z) => {
    const own = live.filter((r) => r.zone_id === z.id);
    const used = z.kind === "ticket" ? people(own) : own.length;
    return { id: z.id, name: z.name, kind: z.kind, used, capacity: z.table_count, fill: percent(used, z.table_count), people: people(own), arrived: people(own.filter((r) => r.status === "arrived")) };
  });
  const byKind = (kind: "table" | "ticket") => {
    const list = zoneRows.filter((z) => z.kind === kind);
    const used = list.reduce((n, z) => n + z.used, 0);
    const capacity = list.reduce((n, z) => n + z.capacity, 0);
    return list.length ? { used, capacity, fill: percent(used, capacity) } : null;
  };
  const sum = (status: string, field: "paid_satang" | "reported_paid_satang") => payments.filter((p) => p.status === status).reduce((n, p) => n + (p[field] ?? 0), 0);
  return {
    bookings: reservations.length,
    count,
    peopleBooked: people(live),
    peopleArrived: people(arrived),
    groupsArrived: arrived.length,
    attendance: percent(arrived.length, settled.length),
    cancelRate: percent(count.cancelled, reservations.length),
    tables: byKind("table"),
    tickets: byKind("ticket"),
    zones: zoneRows,
    money: {
      received: sum("verified", "paid_satang"),
      awaitingReview: payments.filter((p) => p.status === "pending" && p.review_requested_at).reduce((n, p) => n + (p.reported_paid_satang ?? 0), 0),
      awaitingReviewCount: payments.filter((p) => p.status === "pending" && p.review_requested_at).length,
      refundPending: sum("refund_pending", "paid_satang"),
      refunded: sum("refunded", "paid_satang"),
    },
  };
}

export type EventSummary = ReturnType<typeof summarizeEvent>;
