export function normalizeCustomerPhone(value: string) {
  const compact = value.trim().replace(/[\s()-]/g, "");
  if (/^0[689]\d{8}$/.test(compact)) return `+66${compact.slice(1)}`;
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  return null;
}
