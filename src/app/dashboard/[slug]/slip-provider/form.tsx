"use client";

import { useActionState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { updateSlipProvider } from "./actions";

export function SlipProviderForm({ slug, bankNumber, hasToken }: { slug: string; bankNumber: string | null; hasToken: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(updateSlipProvider, {});
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <input type="hidden" name="slug" value={slug} />
      <div>
        <h1 className="text-lg font-semibold">ตรวจสลิปด้วย EasySlip</h1>
        <p className="text-sm text-zinc-600">สร้าง API branch แยกสำหรับร้านนี้ใน EasySlip แล้วผูกบัญชีธนาคารที่รับเงินจากพร้อมเพย์ของร้านเพียงบัญชีเดียว</p>
      </div>
      <Field label="เลขบัญชีธนาคารที่รับเงิน" name="bankNumber" error={state.errors?.bankNumber}>
        <input id="bankNumber" name="bankNumber" inputMode="numeric" defaultValue={bankNumber ?? ""} required className={inputClass} />
      </Field>
      <Field label={hasToken ? "EasySlip API key ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "EasySlip API key"} name="token" error={state.errors?.token}>
        <input id="token" name="token" type="password" autoComplete="off" required={!hasToken} className={inputClass} />
      </Field>
      <div className="flex flex-wrap items-center gap-3"><SubmitButton>บันทึก</SubmitButton><FormMessage state={state} /></div>
    </form>
  );
}
