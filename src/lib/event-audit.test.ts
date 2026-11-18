import { describe, expect, it } from "vitest";
import { auditActor, describeAudit } from "./event-audit";

const zone = (id: string) => ({ z1: "VIP", z2: "สวน" })[id];

describe("event audit wording", () => {
  it("describes status, check-in, table, zone and party changes", () => {
    expect(describeAudit({ actor: "u1", action: "update", data: { changes: { status: ["confirmed", "arrived"], arrived_count: [0, 4] } } }, zone)).toBe("จองแล้ว → เข้างานแล้ว · เข้าแล้ว 0 → 4 คน");
    expect(describeAudit({ actor: "u1", action: "update", data: { changes: { table_label: [null, "A1"], zone_id: ["z1", "z2"], party_size: [2, 3] } } }, zone)).toBe("โต๊ะ - → A1 · ย้ายโซน VIP → สวน · จำนวนคน 2 → 3");
    expect(describeAudit({ actor: "u1", action: "walk_in", data: {} }, zone)).toBe("เพิ่ม walk-in หน้างาน");
  });

  it("names the member, a platform admin, or the customer and system", () => {
    const members = new Map([["u1", "nr.staff"]]);
    expect(auditActor({ actor: "u1", action: "update", data: {} }, members)).toBe("nr.staff");
    expect(auditActor({ actor: "admin", action: "update", data: {} }, members)).toBe("ผู้ดูแลระบบ");
    expect(auditActor({ actor: null, action: "update", data: { source: "service_role" } }, members)).toBe("ลูกค้าหรือระบบ");
  });
});
