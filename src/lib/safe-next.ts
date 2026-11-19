export function safeNext(value: unknown) {
  const v = typeof value === "string" ? value : "";
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return "/dashboard";
  return /^\/login(?:[/?#]|$)/.test(v) ? "/dashboard" : v;
}
