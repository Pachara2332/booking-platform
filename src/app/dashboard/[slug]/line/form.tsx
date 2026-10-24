"use client";

import { useActionState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { updateLineChannel } from "./actions";

export function LineChannelForm({ slug, channelId, notifyUserId, hasToken }: { slug: string; channelId: string | null; notifyUserId: string | null; hasToken: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(updateLineChannel, {});
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <input type="hidden" name="slug" value={slug} />
      <div>
        <h1 className="text-lg font-semibold">LINE OA สำหรับแจ้งเตือน</h1>
        <p className="text-sm text-zinc-600">ใช้ Messaging API channel ใน provider เดียวกับ LINE Login ของร้าน ลูกค้าต้องเพิ่มเพื่อนกับ OA จึงจะรับข้อความได้</p>
      </div>
      <Field label="Messaging API channel ID" name="channelId" error={state.errors?.channelId}>
        <input id="channelId" name="channelId" inputMode="numeric" defaultValue={channelId ?? ""} required className={inputClass} />
      </Field>
      <Field label={hasToken ? "Long-lived channel access token ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "Long-lived channel access token"} name="token" error={state.errors?.token}>
        <input id="token" name="token" type="password" autoComplete="off" required={!hasToken} className={inputClass} />
      </Field>
      <Field label="LINE user ID สำหรับแจ้งร้าน" name="notifyUserId" error={state.errors?.notifyUserId} hint="ดู user ID ของเจ้าของร้านใน LINE Developers Console">
        <input id="notifyUserId" name="notifyUserId" defaultValue={notifyUserId ?? ""} className={inputClass} />
      </Field>
      <div className="flex flex-wrap items-center gap-3"><SubmitButton>บันทึก</SubmitButton><FormMessage state={state} /></div>
    </form>
  );
}
