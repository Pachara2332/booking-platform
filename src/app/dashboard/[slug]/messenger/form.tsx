"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import type { ShopType } from "@/lib/auth";
import { richMenuConfig } from "@/lib/line/rich-menu";
import { publishMessengerMenu, updateMessengerChannel } from "./actions";

export function MessengerChannelForm({ slug, pageId, hasToken, hasAppSecret, webhookUrl, verifyToken }: { slug: string; pageId: string | null; hasToken: boolean; hasAppSecret: boolean; webhookUrl: string; verifyToken: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(updateMessengerChannel, {});
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <input type="hidden" name="slug" value={slug} />
      <div>
        <h1 className="text-2xl font-bold">เชื่อมเพจ Facebook ของร้าน</h1>
        <p className="mt-1 text-base text-zinc-600">ร้านนี้เชื่อมได้ 1 เพจ ผ่าน Meta app ที่ร้านสร้างเอง ใช้รับแชท Messenger และให้บอตตอบการ์ดร้าน ตอบลูกค้าได้ภายใน 24 ชั่วโมงหลังลูกค้าทักล่าสุด</p>
      </div>
      <Field label="Facebook Page ID" name="pageId" error={state.errors?.pageId}>
        <input id="pageId" name="pageId" inputMode="numeric" defaultValue={pageId ?? ""} required className={inputClass} />
      </Field>
      <Field label={hasAppSecret ? "App secret ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "App secret"} name="appSecret" error={state.errors?.appSecret} hint="ดูใน Meta for Developers > App settings > Basic ใช้ตรวจว่า webhook มาจาก Facebook">
        <input id="appSecret" name="appSecret" type="password" autoComplete="new-password" required={!hasAppSecret} className={inputClass} />
      </Field>
      <Field label={hasToken ? "Page access token ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "Page access token"} name="token" error={state.errors?.token} hint="ใช้ token แบบไม่หมดอายุของเพจนี้ ระบบเก็บใน Vault">
        <input id="token" name="token" type="password" autoComplete="off" required={!hasToken} className={inputClass} />
      </Field>
      <div className="grid gap-2 rounded-xl bg-zinc-50 p-4 text-base text-zinc-700">
        <p className="font-semibold">ตั้งค่า Webhook ใน Meta for Developers (Messenger &gt; Settings)</p>
        <p>Callback URL</p>
        <code className="break-all rounded-lg bg-white p-3 text-sm">{webhookUrl}</code>
        <p>Verify token</p>
        <code className="break-all rounded-lg bg-white p-3 text-sm">{verifyToken ?? "บันทึกการเชื่อมเพจก่อน ระบบจะสร้างให้"}</code>
        <p>Webhook fields: messages, messaging_postbacks, messaging_referrals</p>
        <p>ลูกค้ากดรับแจ้งเตือนทาง Messenger ได้จากหน้ารายการของฉัน Meta ให้ส่งแจ้งเตือนได้เฉพาะภายใน 24 ชั่วโมงหลังลูกค้าทักเพจล่าสุด เกินนั้นระบบจะข้ามไป</p>
        <p>แอปที่ยังไม่ผ่าน App Review อาจรับแชทได้เฉพาะคนที่มีบทบาทในแอป ทดสอบกับบัญชีอื่นก่อนเปิดใช้จริง</p>
        <p>ระบบเก็บข้อความแชท 180 วัน แล้วลบข้อความเก่าอัตโนมัติ</p>
      </div>
      <div className="flex flex-wrap items-center gap-3"><SubmitButton>บันทึกการเชื่อมเพจ</SubmitButton><FormMessage state={state} /></div>
    </form>
  );
}

export function MessengerMenuForm({ slug, shopType }: { slug: string; shopType: ShopType }) {
  const [state, action] = useActionState<ActionState, FormData>(publishMessengerMenu, {});
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <input type="hidden" name="slug" value={slug} />
      <div>
        <h2 className="text-xl font-bold">เมนู Messenger</h2>
        <p className="mt-1 text-base text-zinc-600">ตั้งปุ่มเริ่มต้นใช้งานและเมนูถาวร 3 ปุ่มตามประเภทร้าน พร้อมเปิดรับแชทของเพจนี้</p>
      </div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {richMenuConfig(shopType).buttons.map((button) => (
          <li key={button.label} className="grid gap-1 rounded-xl border border-zinc-200 p-4">
            <span className="text-base font-semibold">{button.label}</span>
            <span className="text-sm text-zinc-600">{button.action.type === "booking" ? "เปิดหน้าร้าน" : "บอตตอบการ์ดร้าน"}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <ConfirmButton
          title="เผยแพร่เมนู Messenger?"
          description="ปุ่มเริ่มต้นใช้งานและเมนูถาวรของเพจจะถูกแทนที่ด้วยเมนูนี้"
          confirmLabel="เผยแพร่เมนู"
          tone="brand"
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-strong disabled:opacity-60"
        >
          เผยแพร่เมนู
        </ConfirmButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
