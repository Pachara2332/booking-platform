export function bahtToSatang(baht: number): number {
  if (!Number.isFinite(baht) || baht < 0) throw new RangeError(`invalid baht amount: ${baht}`);
  return Math.round(baht * 100);
}

export function formatBaht(satang: number): string {
  const baht = satang / 100;
  return "฿" + baht.toLocaleString("en-US", { minimumFractionDigits: satang % 100 ? 2 : 0, maximumFractionDigits: 2 });
}
