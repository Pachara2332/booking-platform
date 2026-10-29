import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { asUser, BARBER, createDb, SALON } from "./harness";

const OWNER_SALON = "abababab-0000-4000-8000-000000000001";
const OWNER_BARBER = "abababab-0000-4000-8000-000000000002";
const STAFF_SALON = "abababab-0000-4000-8000-000000000003";
const PLATFORM_ADMIN = "abababab-0000-4000-8000-000000000004";
const CONFIG = JSON.stringify({
  buttons: [
    { label: "จองคิว", action: { type: "booking" } },
    { label: "ดูบริการ", action: { type: "booking" } },
    { label: "ติดต่อร้าน", action: { type: "contact" } },
  ],
});

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${OWNER_SALON}'), ('${OWNER_BARBER}'), ('${STAFF_SALON}'), ('${PLATFORM_ADMIN}');
    insert into platform_admins (user_id) values ('${PLATFORM_ADMIN}');
    insert into shop_members (shop_id, user_id, role) values
      ('${SALON}', '${OWNER_SALON}', 'owner'),
      ('${BARBER}', '${OWNER_BARBER}', 'owner'),
      ('${SALON}', '${STAFF_SALON}', 'staff');
  `);
});

describe("shop LINE Rich Menu state", () => {
  it("accepts the service card action in a shop draft", async () => {
    const config = JSON.parse(CONFIG);
    config.buttons[1].action = { type: "browse" };
    await asUser(db, OWNER_SALON, async () => {
      await db.query(`select save_line_rich_menu_draft($1, $2::jsonb)`, [SALON, JSON.stringify(config)]);
      const draft = await db.query<{ draft_config: unknown }>(`select draft_config from line_rich_menu_configs where shop_id = $1`, [SALON]);
      expect(draft.rows[0].draft_config).toEqual(config);
    });
  });
  it("allows a platform admin to manage a shop menu", async () => {
    await asUser(db, PLATFORM_ADMIN, async () => {
      await db.query(`select save_line_rich_menu_draft($1, $2::jsonb)`, [SALON, CONFIG]);
      const draft = await db.query(`select shop_id from line_rich_menu_configs where shop_id = $1`, [SALON]);
      expect(draft.rows).toHaveLength(1);
    });
  });
  it("keeps draft and publishes then restores only app-managed menu IDs", async () => {
    await asUser(db, OWNER_SALON, async () => {
      await db.query(`select save_line_rich_menu_draft($1, $2::jsonb)`, [SALON, CONFIG]);
      const draft = await db.query<{ draft_config: unknown }>(`select draft_config from line_rich_menu_configs where shop_id = $1`, [SALON]);
      expect(draft.rows[0].draft_config).toEqual(JSON.parse(CONFIG));

      const firstOperation = await db.query<{ begin_line_rich_menu_publish: string }>(`select begin_line_rich_menu_publish($1, $2::jsonb)`, [SALON, CONFIG]);
      const firstClaim = await db.query<{ claim_line_rich_menu_operation: string }>(`select claim_line_rich_menu_operation($1, $2)`, [SALON, firstOperation.rows[0].begin_line_rich_menu_publish]);
      expect(firstClaim.rows[0].claim_line_rich_menu_operation).toBeTruthy();
      const concurrentClaim = await db.query<{ claim_line_rich_menu_operation: string | null }>(`select claim_line_rich_menu_operation($1, $2)`, [SALON, firstOperation.rows[0].begin_line_rich_menu_publish]);
      expect(concurrentClaim.rows[0].claim_line_rich_menu_operation).toBeNull();
      await db.query(`select release_line_rich_menu_operation($1, $2, $3)`, [SALON, firstOperation.rows[0].begin_line_rich_menu_publish, firstClaim.rows[0].claim_line_rich_menu_operation]);
      const retryClaim = await db.query<{ claim_line_rich_menu_operation: string }>(`select claim_line_rich_menu_operation($1, $2)`, [SALON, firstOperation.rows[0].begin_line_rich_menu_publish]);
      expect(retryClaim.rows[0].claim_line_rich_menu_operation).toBeTruthy();
      await db.query(`select record_line_rich_menu_id($1, $2, 'richmenu-first')`, [SALON, firstOperation.rows[0].begin_line_rich_menu_publish]);
      await db.query(`select complete_line_rich_menu_operation($1, $2)`, [SALON, firstOperation.rows[0].begin_line_rich_menu_publish]);

      const secondOperation = await db.query<{ begin_line_rich_menu_publish: string }>(`select begin_line_rich_menu_publish($1, $2::jsonb)`, [SALON, CONFIG]);
      await db.query(`select record_line_rich_menu_id($1, $2, 'richmenu-second')`, [SALON, secondOperation.rows[0].begin_line_rich_menu_publish]);
      await db.query(`select complete_line_rich_menu_operation($1, $2)`, [SALON, secondOperation.rows[0].begin_line_rich_menu_publish]);

      const published = await db.query<{ active_menu_id: string; previous_menu_id: string }>(`select active_menu_id, previous_menu_id from line_rich_menu_configs where shop_id = $1`, [SALON]);
      expect(published.rows[0]).toEqual({ active_menu_id: "richmenu-second", previous_menu_id: "richmenu-first" });

      const restore = await db.query<{ begin_line_rich_menu_restore: string }>(`select begin_line_rich_menu_restore($1)`, [SALON]);
      const pending = await db.query<{ pending_menu_id: string }>(`select pending_menu_id from line_rich_menu_configs where shop_id = $1`, [SALON]);
      expect(pending.rows[0].pending_menu_id).toBe("richmenu-first");
      await db.query(`select complete_line_rich_menu_operation($1, $2)`, [SALON, restore.rows[0].begin_line_rich_menu_restore]);

      const restored = await db.query<{ active_menu_id: string; previous_menu_id: string; pending_operation_id: string | null }>(`select active_menu_id, previous_menu_id, pending_operation_id from line_rich_menu_configs where shop_id = $1`, [SALON]);
      expect(restored.rows[0]).toEqual({ active_menu_id: "richmenu-first", previous_menu_id: "richmenu-second", pending_operation_id: null });
    });
  });

  it("prevents staff and a different shop owner from reading or changing this shop's menu", async () => {
    await asUser(db, STAFF_SALON, async () => {
      expect((await db.query(`select shop_id from line_rich_menu_configs`)).rows).toEqual([]);
      await expect(db.query(`select save_line_rich_menu_draft($1, $2::jsonb)`, [SALON, CONFIG])).rejects.toMatchObject({ code: "42501" });
    });
    await asUser(db, OWNER_BARBER, async () => {
      expect((await db.query(`select shop_id from line_rich_menu_configs`)).rows).toEqual([]);
      await expect(db.query(`select begin_line_rich_menu_publish($1, $2::jsonb)`, [SALON, CONFIG])).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("serializes publishing and refuses invalid draft shapes", async () => {
    await asUser(db, OWNER_SALON, async () => {
      const operation = await db.query<{ begin_line_rich_menu_publish: string }>(`select begin_line_rich_menu_publish($1, $2::jsonb)`, [SALON, CONFIG]);
      await expect(db.query(`select begin_line_rich_menu_publish($1, $2::jsonb)`, [SALON, CONFIG])).rejects.toMatchObject({ code: "55000" });
      await expect(db.query(`select save_line_rich_menu_draft($1, '[]'::jsonb)`, [SALON])).rejects.toMatchObject({ code: "22023" });
      await db.query(`select record_line_rich_menu_id($1, $2, 'richmenu-first')`, [SALON, operation.rows[0].begin_line_rich_menu_publish]);
      await db.query(`select complete_line_rich_menu_operation($1, $2)`, [SALON, operation.rows[0].begin_line_rich_menu_publish]);
    });
  });

  it("rejects unsupported actions, wrong button counts, and empty labels in direct RPC calls", async () => {
    await asUser(db, OWNER_SALON, async () => {
      const urlAction = JSON.parse(CONFIG);
      urlAction.buttons[0].action = { type: "url", url: "https://example.com" };
      const appointmentsAction = JSON.parse(CONFIG);
      appointmentsAction.buttons[0].action = { type: "appointments" };
      const sixButtons = JSON.parse(CONFIG);
      sixButtons.buttons = [...sixButtons.buttons, ...sixButtons.buttons];
      const emptyLabel = JSON.parse(CONFIG);
      emptyLabel.buttons[0].label = "   ";
      await expect(db.query(`select save_line_rich_menu_draft($1, $2::jsonb)`, [SALON, JSON.stringify(urlAction)])).rejects.toMatchObject({ code: "22023" });
      await expect(db.query(`select begin_line_rich_menu_publish($1, $2::jsonb)`, [SALON, JSON.stringify(appointmentsAction)])).rejects.toMatchObject({ code: "22023" });
      await expect(db.query(`select begin_line_rich_menu_publish($1, $2::jsonb)`, [SALON, JSON.stringify(sixButtons)])).rejects.toMatchObject({ code: "22023" });
      await expect(db.query(`select save_line_rich_menu_draft($1, $2::jsonb)`, [SALON, JSON.stringify(emptyLabel)])).rejects.toMatchObject({ code: "22023" });
    });
  });

  it("releases a failed publish operation without changing the current menu", async () => {
    await asUser(db, OWNER_BARBER, async () => {
      const operation = await db.query<{ begin_line_rich_menu_publish: string }>(`select begin_line_rich_menu_publish($1, $2::jsonb)`, [BARBER, CONFIG]);
      await db.query(`select record_line_rich_menu_id($1, $2, 'richmenu-orphan')`, [BARBER, operation.rows[0].begin_line_rich_menu_publish]);
      await db.query(`select abort_line_rich_menu_operation($1, $2)`, [BARBER, operation.rows[0].begin_line_rich_menu_publish]);
      const state = await db.query<{ active_menu_id: string | null; pending_operation_id: string | null; pending_menu_id: string | null }>(`select active_menu_id, pending_operation_id, pending_menu_id from line_rich_menu_configs where shop_id = $1`, [BARBER]);
      expect(state.rows[0]).toEqual({ active_menu_id: null, pending_operation_id: null, pending_menu_id: null });
    });
  });
});
