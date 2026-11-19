export const STATUS_LABEL: Record<string, string> = { pending_payment: "รอมัดจำ", confirmed: "จองแล้ว", arrived: "เข้างานแล้ว", no_show: "ไม่มา", cancelled: "ยกเลิก" };

export type EventTab = "door" | "list" | "settings";
export const STATUSES = ["pending_payment", "confirmed", "arrived", "no_show", "cancelled"] as const;
export type StatusFilter = "all" | (typeof STATUSES)[number];

type Searchable = { status: string; table_label: string | null; ticket_code: string; customers: { display_name: string | null; phone: string | null } | null };

export function eventTab(value: unknown, owner: boolean): EventTab {
  return value === "list" || (value === "settings" && owner) ? value : "door";
}

export function statusFilter(value: unknown): StatusFilter {
  return STATUSES.find((s) => s === value) ?? "all";
}

export function searchTerm(value: unknown) {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

export function eventHref(eventId: string, params: { tab: EventTab; q?: string; status?: StatusFilter; ticket?: string }) {
  const query = new URLSearchParams({ event: eventId, tab: params.tab });
  if (params.q) query.set("q", params.q);
  if (params.status && params.status !== "all") query.set("status", params.status);
  if (params.ticket) query.set("ticket", params.ticket);
  return `?${query}`;
}

export function eventPublicPath(slug: string, eventId: string) {
  return `/s/${encodeURIComponent(slug)}/e/${encodeURIComponent(eventId)}`;
}

export function matchesSearch(row: Searchable, term: string) {
  if (!term) return true;
  const lower = term.toLowerCase();
  const digits = /^[\d\s+-]+$/.test(term) ? term.replace(/\D/g, "").replace(/^(66|0)/, "") : "";
  const code = term.replace(/[\s-]/g, "").toUpperCase();
  return Boolean(
    row.customers?.display_name?.toLowerCase().includes(lower) ||
      (digits.length >= 3 && row.customers?.phone?.replace(/\D/g, "").includes(digits)) ||
      (/^[0-9A-F]{3,10}$/.test(code) && row.ticket_code.toUpperCase().includes(code)) ||
      row.table_label?.toLowerCase().includes(lower),
  );
}

export function filterReservations<T extends Searchable>(rows: T[], term: string, status: StatusFilter) {
  const matched = rows.map((row, i) => ({ row, n: i + 1 })).filter(({ row }) => matchesSearch(row, term));
  const counts = Object.fromEntries([["all", matched.length], ...STATUSES.map((s) => [s, matched.filter(({ row }) => row.status === s).length])]) as Record<StatusFilter, number>;
  return { counts, shown: status === "all" ? matched : matched.filter(({ row }) => row.status === status) };
}
