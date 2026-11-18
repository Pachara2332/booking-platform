export function formatTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("th-TH", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}

export function formatDate(isoOrDate: string, timeZone: string) {
  const d = isoOrDate.length === 10 ? new Date(`${isoOrDate}T12:00:00Z`) : new Date(isoOrDate);
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: isoOrDate.length === 10 ? "UTC" : timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(d);
}

export const BRAND = { salon: "#db2777", barber: "#1e3a8a", food: "#ea580c", event: "#047857" } as const;
