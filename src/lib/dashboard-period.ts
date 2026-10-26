export type DashboardPeriod = "day" | "week" | "month" | "year";

function addDays(date: string, amount: number) {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + amount);
  return next.toISOString().slice(0, 10);
}

function weekdayOf(date: string) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

export function dashboardDateRange(today: string, period: DashboardPeriod) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const nextMonth = new Date(`${monthStart}T12:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const weekStart = addDays(today, -((weekdayOf(today) + 6) % 7));
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const start = period === "week" ? weekStart : period === "month" ? monthStart : period === "year" ? yearStart : today;
  const end = period === "week"
    ? addDays(weekStart, 7)
    : period === "month"
      ? nextMonth.toISOString().slice(0, 10)
      : period === "year"
        ? `${Number(today.slice(0, 4)) + 1}-01-01`
        : addDays(today, 1);
  return { start, end };
}
