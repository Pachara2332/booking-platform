import { formatBaht } from "@/lib/money";

export type PrepaidProduct = { id: string; kind: "credit" | "course"; name: string; price_satang: number; credit_satang: number | null; sessions: number | null; service: string | null; active: boolean };

export function productLabel(p: PrepaidProduct) {
  return p.kind === "credit" ? `จ่าย ${formatBaht(p.price_satang)} ได้เครดิต ${formatBaht(p.credit_satang ?? 0)}` : `คอร์ส${p.service ? ` ${p.service}` : ""} ${p.sessions} ครั้ง ราคา ${formatBaht(p.price_satang)}`;
}
