"use client";

import { useActionState, useState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { CANCEL_POLICY_MAX } from "@/lib/validation";
import { updateCancelPolicy } from "../actions";

export function CancelPolicyForm({ slug, rule, policy }: { slug: string; rule: string; policy: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(updateCancelPolicy, {});
  const [text, setText] = useState(policy ?? "");
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-1 rounded-xl bg-zinc-50 p-3">
        <p className="text-sm font-medium text-zinc-800">กติกาที่ระบบใช้ตอนนี้</p>
        <p className="text-sm text-zinc-600">{rule}</p>
      </div>
      <Field label="นโยบายการยกเลิกและคืนเงิน (ไม่บังคับ)" name="cancelPolicy" error={state.errors?.cancelPolicy} hint={`ลูกค้าเห็นก่อนยืนยันการจองและในหน้าของฉัน · ข้อความล้วน · ${text.length}/${CANCEL_POLICY_MAX}`}>
        <textarea id="cancelPolicy" name="cancelPolicy" rows={4} maxLength={CANCEL_POLICY_MAX} value={text} onChange={(event) => setText(event.target.value)} placeholder="เช่น ยกเลิกก่อน 24 ชม. คืนมัดจำเต็มจำนวน ยกเลิกหลังจากนั้นหรือไม่มาตามนัดไม่คืนมัดจำ" className={inputClass} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>บันทึก</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
