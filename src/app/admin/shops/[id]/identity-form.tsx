"use client";

import { useActionState, useState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { updateShopIdentity } from "../../actions";

export function ShopIdentityForm({ shopId, slug, active }: { shopId: string; slug: string; active: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(updateShopIdentity, {});
  const [value, setValue] = useState(slug);
  const changed = value.trim().toLowerCase() !== slug;
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="shopId" value={shopId} />
      <Field label="slug (ลิงก์ร้าน)" name="slug" error={state.errors?.slug} hint={`ลิงก์ร้าน /s/${value.trim().toLowerCase() || "…"}`}>
        <input id="slug" name="slug" value={value} onChange={(e) => setValue(e.target.value)} required pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]" autoComplete="off" spellCheck={false} className={inputClass} />
      </Field>
      {changed && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          ลูกค้าที่เปิดลิงก์เดิม /s/{slug} หรือสแกน QR ที่พิมพ์ไว้และ QR ตั๋วงานจะถูกพาไปลิงก์ใหม่อัตโนมัติ แต่ต้องตั้ง LINE webhook, Messenger webhook และ LIFF endpoint ใหม่ แล้วกดเผยแพร่ Rich Menu และเมนู Messenger ใหม่ ถ้าภายหลังมีร้านอื่นใช้ slug {slug} ลิงก์เดิมจะไปร้านนั้นแทน
        </p>
      )}
      <label className="flex min-h-11 items-center gap-3 text-base">
        <input type="checkbox" name="active" defaultChecked={active} className="size-5 accent-indigo-600" />
        เปิดใช้งานร้าน (ปิดแล้วลูกค้าเข้าหน้าร้านไม่ได้)
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>บันทึก</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
