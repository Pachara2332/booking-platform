export function normalizeCustomerPhone(value: string) {
  const compact = value.trim().replace(/[\s()-]/g, "");
  if (/^0[689]\d{8}$/.test(compact)) return `+66${compact.slice(1)}`;
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  return null;
}

export function phoneOtpResendSeconds(resendAt: number, now: number) {
  return Math.max(0, Math.ceil((resendAt - now) / 1000));
}

export function maskedPhone(value: string) {
  return `••• ••• ${value.replace(/\D/g, "").slice(-4)}`;
}
