"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, Select, SubmitButton } from "@/components/form";
import { SecretBox } from "@/components/secret";
import type { ActionState } from "@/lib/action";
import { loginName } from "@/lib/login-id";
import { addMember, removeMember, resetMemberPassword } from "./actions";

type Member = { user_id: string; email: string; role: "owner" | "staff" | "kitchen"; must_change_password: boolean };

const ROLE = { owner: "เจ้าของร้าน", staff: "พนักงาน", kitchen: "ครัว" } as const;

export function Team({ slug, shopType, me, isAdmin, members }: { slug: string; shopType: string; me: string; isAdmin: boolean; members: Member[] }) {
  const router = useRouter();
  const [state, action] = useActionState<ActionState, FormData>(addMember, {});
  const [result, setResult] = useState<ActionState>({});

  async function run(fn: () => Promise<ActionState>) {
    setResult(await fn());
    router.refresh();
  }

  return (
    <div className="grid gap-4">
      <section className="grid gap-2 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">สมาชิกในร้าน</h2>
        {result.message && <FormMessage state={result} />}
        {result.secret && <SecretBox email={result.secret.email} password={result.secret.password} />}
        {members.map((m) => (
          <div key={m.user_id} className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-2 text-sm">
            <div className="w-0 min-w-0 flex-1">
              <div className="truncate font-medium">{loginName(m.email)}{m.user_id === me ? " (คุณ)" : ""}</div>
              <div className="text-xs text-zinc-500">
                {ROLE[m.role]}
                {m.must_change_password ? " · ยังไม่ได้ตั้งรหัสผ่านเอง" : ""}
              </div>
            </div>
            {m.user_id !== me && (m.role !== "owner" || isAdmin) && (
              <div className="flex gap-2">
                <ConfirmButton
                  title={`รีเซ็ตรหัสผ่านของ ${loginName(m.email)}?`}
                  description="รหัสผ่านเดิมจะใช้ไม่ได้ทันที ระบบจะแสดงรหัสผ่านชั่วคราวใหม่ครั้งเดียวให้ส่งต่อ"
                  confirmLabel="รีเซ็ตรหัสผ่าน"
                  tone="brand"
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                  onConfirm={() => run(() => resetMemberPassword(slug, m.user_id))}
                >
                  รีเซ็ตรหัสผ่าน
                </ConfirmButton>
                <ConfirmButton
                  title={`นำ ${loginName(m.email)} ออกจากร้าน?`}
                  description="บัญชีนี้จะเข้าหลังร้านของร้านนี้ไม่ได้อีก จนกว่าจะเพิ่มกลับเข้ามาใหม่"
                  confirmLabel="นำออก"
                  className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-600 disabled:opacity-50"
                  onConfirm={() => run(() => removeMember(slug, m.user_id))}
                >
                  นำออก
                </ConfirmButton>
              </div>
            )}
          </div>
        ))}
      </section>

      <form action={action} className="grid gap-4 rounded-2xl bg-white p-4 shadow-sm">
        <input type="hidden" name="slug" value={slug} />
        <h2 className="font-semibold">เพิ่มสมาชิก</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ชื่อผู้ใช้" name="email" error={state.errors?.email} hint="ใช้ login เช่น nr.staff1 (หรือใส่อีเมลก็ได้)">
            <input id="email" name="email" type="text" autoCapitalize="none" spellCheck={false} required className={inputClass} />
          </Field>
          <Field label="หน้าที่" name="role" error={state.errors?.role}>
            <Select id="role" name="role" defaultValue={shopType === "food" ? "kitchen" : "staff"}>
              {shopType !== "food" && <option value="staff">{shopType === "event" ? "พนักงาน (ดูรายชื่อจอง เช็คอิน กำหนดโต๊ะ)" : "พนักงาน (ดูตารางนัด เปลี่ยนสถานะ เพิ่ม walk-in)"}</option>}
              {shopType !== "event" && <option value="kitchen">ครัว (หน้าจอครัว ปิดเมนูหมด)</option>}
              {isAdmin && <option value="owner">เจ้าของร้าน</option>}
            </Select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>เพิ่มและสร้างรหัสผ่าน</SubmitButton>
          <FormMessage state={state} />
        </div>
        {state.secret && <SecretBox email={state.secret.email} password={state.secret.password} />}
      </form>
    </div>
  );
}
