const STATUS: Record<string, string> = { pending_payment: "รอมัดจำ", confirmed: "จองแล้ว", arrived: "เข้างานแล้ว", no_show: "ไม่มา", cancelled: "ยกเลิก" };

export type AuditEntry = { actor: string | null; action: string; data: { source?: string; changes?: Record<string, [unknown, unknown]> } };

const show = (value: unknown) => (value === null || value === undefined || value === "" ? "-" : String(value));

export function describeAudit(entry: AuditEntry, zoneName: (id: string) => string | undefined) {
  if (entry.action === "walk_in") return "เพิ่ม walk-in หน้างาน";
  const c = entry.data.changes ?? {};
  const parts: string[] = [];
  if (c.status) parts.push(`${STATUS[String(c.status[0])] ?? show(c.status[0])} → ${STATUS[String(c.status[1])] ?? show(c.status[1])}`);
  if (c.arrived_count) parts.push(`เข้าแล้ว ${show(c.arrived_count[0])} → ${show(c.arrived_count[1])} คน`);
  if (c.table_label) parts.push(`โต๊ะ ${show(c.table_label[0])} → ${show(c.table_label[1])}`);
  if (c.zone_id) parts.push(`ย้ายโซน ${zoneName(String(c.zone_id[0])) ?? "-"} → ${zoneName(String(c.zone_id[1])) ?? "-"}`);
  if (c.party_size) parts.push(`จำนวนคน ${show(c.party_size[0])} → ${show(c.party_size[1])}`);
  return parts.join(" · ");
}

export function auditActor(entry: AuditEntry, members: Map<string, string>) {
  if (!entry.actor) return entry.data.source === "service_role" ? "ลูกค้าหรือระบบ" : "ไม่ทราบ";
  return members.get(entry.actor) ?? "ผู้ดูแลระบบ";
}
