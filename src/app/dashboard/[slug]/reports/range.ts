export type ReportPreset = "today" | "7d" | "month" | "custom";
type Param = string | string[] | undefined;

const MAX_SPAN_DAYS = 366;

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function validDate(value: Param): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function spanDays(from: string, to: string) {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
}

export function reportRange(today: string, params: { range?: Param; from?: Param; to?: Param }): { preset: ReportPreset; from: string; to: string; error: string | null } {
  const { range, from, to } = params;
  if (range === "today") return { preset: "today", from: today, to: today, error: null };
  if (range === "month") {
    const next = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    return { preset: "month", from: `${today.slice(0, 7)}-01`, to: addDays(next.toISOString().slice(0, 10), -1), error: null };
  }
  const week = { preset: "7d" as const, from: addDays(today, -6), to: today };
  if (range !== "custom") return { ...week, error: null };
  if (validDate(from) && validDate(to) && from <= to && spanDays(from, to) <= MAX_SPAN_DAYS) return { preset: "custom", from, to, error: null };
  return { ...week, error: "ช่วงวันที่ไม่ถูกต้อง วันเริ่มต้องไม่เกินวันสิ้นสุดและห่างกันไม่เกิน 1 ปี จึงแสดง 7 วันล่าสุดแทน" };
}
