export type Interval = { start: Date; end: Date };

export type SlotInput = {
  date: string;
  timeZone: string;
  opens: string;
  closes: string;
  allDay?: boolean;
  durationMin: number;
  stepMin: number;
  busy: Interval[];
  now: Date;
  leadMin?: number;
};

function offsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

export function zonedTime(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const first = guess - offsetMinutes(new Date(guess), timeZone) * 60000;
  return new Date(guess - offsetMinutes(new Date(first), timeZone) * 60000);
}

function nextDate(date: string) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function overlaps(a: Interval, b: Interval) {
  return a.start < b.end && b.start < a.end;
}

export function availableStarts(input: SlotInput): Date[] {
  const open = zonedTime(input.date, input.opens, input.timeZone);
  const crossesMidnight = input.allDay || input.closes < input.opens;
  const close = zonedTime(crossesMidnight ? nextDate(input.date) : input.date, input.allDay ? "00:00" : input.closes, input.timeZone);
  const earliest = new Date(input.now.getTime() + (input.leadMin ?? 0) * 60000);
  const out: Date[] = [];
  for (let t = open.getTime(); t + input.durationMin * 60000 <= close.getTime(); t += input.stepMin * 60000) {
    const slot = { start: new Date(t), end: new Date(t + input.durationMin * 60000) };
    if (slot.start < earliest) continue;
    if (input.busy.some((b) => overlaps(slot, b))) continue;
    out.push(slot.start);
  }
  return out;
}
