export function bahtToSatang(baht: number): number {
  if (!Number.isFinite(baht) || baht < 0) throw new RangeError(`invalid baht amount: ${baht}`);
  return Math.round(baht * 100);
}

export function parseBahtToSatang(value: string): number | null {
  const match = value.trim().match(/^(\d{1,8})(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  const satang = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(satang) && satang <= 2_147_483_647 ? satang : null;
}

export function formatBaht(satang: number): string {
  const baht = satang / 100;
  return "฿" + baht.toLocaleString("en-US", { minimumFractionDigits: satang % 100 ? 2 : 0, maximumFractionDigits: 2 });
}
