export function ticketCodeFromScan(text: string) {
  const raw = text.trim();
  let value = raw;
  try {
    value = new URL(raw).searchParams.get("code") ?? "";
  } catch {
    value = raw;
  }
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return /^[0-9A-F]{10}$/.test(code) ? code : null;
}
