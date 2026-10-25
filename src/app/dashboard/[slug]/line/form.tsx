"use client";

import { useActionState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { updateLineChannel } from "./actions";

export function LineChannelForm({ slug, channelId, notifyUserId, hasToken, hasChannelSecret }: { slug: string; channelId: string | null; notifyUserId: string | null; hasToken: boolean; hasChannelSecret: boolean }) {
  const [state, action] = useActionState<ActionState, FormData>(updateLineChannel, {});
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <input type="hidden" name="slug" value={slug} />
      <div>
        <h1 className="text-2xl font-bold">เชื่อม LINE OA ของร้าน</h1>
        <p className="mt-1 text-base text-zinc-600">ร้านนี้เชื่อมได้ 1 OA ใช้ส่งแจ้งเตือนและตอบแชทลูกค้า ลูกค้าต้องเริ่มแชทหรือเพิ่มเพื่อน OA ก่อน</p>
      </div>
      <Field label="Messaging API channel ID" name="channelId" error={state.errors?.channelId}>
        <input id="channelId" name="channelId" inputMode="numeric" defaultValue={channelId ?? ""} required className={inputClass} />
      </Field>
      <Field label={hasChannelSecret ? "Channel secret ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "Channel secret"} name="channelSecret" error={state.errors?.channelSecret} hint="เก็บใน Vault และใช้ตรวจว่า webhook มาจาก LINE">
        <input id="channelSecret" name="channelSecret" type="password" autoComplete="new-password" required={!hasChannelSecret} className={inputClass} />
      </Field>
      <Field label={hasToken ? "Long-lived channel access token ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "Long-lived channel access token"} name="token" error={state.errors?.token}>
        <input id="token" name="token" type="password" autoComplete="off" required={!hasToken} className={inputClass} />
      </Field>
      <Field label="LINE user ID สำหรับแจ้งร้าน" name="notifyUserId" error={state.errors?.notifyUserId} hint="ดู user ID ของเจ้าของร้านใน LINE Developers Console">
        <input id="notifyUserId" name="notifyUserId" defaultValue={notifyUserId ?? ""} className={inputClass} />
      </Field>
      <div className="grid gap-2 rounded-xl bg-zinc-50 p-4 text-base text-zinc-700">
        <p className="font-semibold">Webhook สำหรับตั้งค่าใน LINE Developers</p>
        <code className="break-all rounded-lg bg-white p-3 text-sm">https://[โดเมนของระบบ]/api/line/webhook/{slug}</code>
        <p>เปิด Use webhook และ Webhook redelivery ใน Messaging API แล้วปิดข้อความตอบกลับอัตโนมัติใน LINE OA Manager เพื่อไม่ให้ข้อความซ้ำ</p>
        <p>ระบบเก็บข้อความแชท 180 วัน แล้วลบข้อความเก่าอัตโนมัติ</p>
      </div>
      <div className="flex flex-wrap items-center gap-3"><SubmitButton>บันทึกการเชื่อมต่อ</SubmitButton><FormMessage state={state} /></div>
    </form>
  );
}
