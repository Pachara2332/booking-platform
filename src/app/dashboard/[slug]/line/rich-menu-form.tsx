"use client";

import { useMemo, useState, useActionState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import type { RichMenuConfig } from "@/lib/line/rich-menu";
import { restoreRichMenuAction, saveOrPublishRichMenu } from "./rich-menu-actions";
import { RichMenuImage } from "./rich-menu-image";

const defaultConfig: RichMenuConfig = {
  buttons: [
    { label: "จองบริการ", action: { type: "booking" } },
    { label: "ดูบริการ", action: { type: "booking" } },
    { label: "นัดของฉัน", action: { type: "appointments" } },
    { label: "เมนูร้าน", action: { type: "booking" } },
    { label: "ติดต่อร้าน", action: { type: "booking" } },
    { label: "โปรโมชั่น", action: { type: "booking" } },
  ],
};

export function RichMenuForm({ slug, shopName, accent, draft, activeMenuId, previousMenuId }: {
  slug: string;
  shopName: string;
  accent: string;
  draft: RichMenuConfig | null;
  activeMenuId: string | null;
  previousMenuId: string | null;
}) {
  const [config, setConfig] = useState<RichMenuConfig>(draft?.buttons?.length === 6 ? draft : defaultConfig);
  const [state, action] = useActionState<ActionState, FormData>(saveOrPublishRichMenu, {});
  const [restoreState, restoreAction] = useActionState<ActionState, FormData>(restoreRichMenuAction, {});
  const labels = useMemo(() => config.buttons.map((button) => button.label), [config]);
  const updateButton = (index: number, update: (button: RichMenuConfig["buttons"][number]) => RichMenuConfig["buttons"][number]) => {
    setConfig((current) => ({ buttons: current.buttons.map((button, buttonIndex) => buttonIndex === index ? update(button) : button) }));
  };

  return (
    <section className="grid gap-5 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="grid gap-1">
        <h2 className="text-2xl font-bold">Rich Menu ของ LINE OA</h2>
        <p className="text-base text-zinc-600">ตั้งปุ่มทางลัด 6 ปุ่มให้ลูกค้าเปิดหน้าจอง นัดหมาย หรือเว็บไซต์ร้านจากแชท LINE</p>
      </div>
      <div className="grid gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-base text-amber-950">
        <p>เมนูที่สร้างใน LINE OA Manager นำเข้าหรือแก้จากที่นี่ไม่ได้ การเผยแพร่จะแทนที่เมนูเริ่มต้นของ OA ด้วยเมนูนี้ ลูกค้าจะเห็นการเปลี่ยนแปลงเมื่อเปิดแชทใหม่</p>
        <p>{activeMenuId ? "มีเมนูจากระบบนี้เผยแพร่อยู่" : "ยังไม่มีเมนูจากระบบนี้เผยแพร่"}{previousMenuId ? " · กู้คืนเมนูก่อนหน้าได้" : ""}</p>
      </div>
      <form action={action} className="grid gap-5">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="config" value={JSON.stringify(config)} />
        <div className="grid gap-4 lg:grid-cols-2">
          {config.buttons.map((button, index) => (
            <fieldset key={index} className="grid gap-3 rounded-xl border border-zinc-200 p-4">
              <legend className="px-1 text-base font-semibold">ปุ่ม {index + 1}</legend>
              <Field label="ข้อความบนปุ่ม" name={`rich-menu-label-${index}`} hint="ไม่เกิน 20 ตัวอักษร">
                <input id={`rich-menu-label-${index}`} value={button.label} maxLength={20} onChange={(event) => updateButton(index, (current) => ({ ...current, label: event.target.value }))} className={inputClass} />
              </Field>
              <Field label="เปิดไปที่" name={`rich-menu-action-${index}`}>
                <select id={`rich-menu-action-${index}`} value={button.action.type} onChange={(event) => updateButton(index, (current) => ({ ...current, action: event.target.value === "appointments" ? { type: "appointments" } : event.target.value === "url" ? { type: "url", url: "https://" } : { type: "booking" } }))} className={inputClass}>
                  <option value="booking">หน้าร้านและบริการ</option>
                  <option value="appointments">นัดหมายของฉัน</option>
                  <option value="url">เว็บไซต์ร้าน (HTTPS)</option>
                </select>
              </Field>
              {button.action.type === "url" && <Field label="ลิงก์ HTTPS" name={`rich-menu-url-${index}`}>
                <input id={`rich-menu-url-${index}`} type="url" inputMode="url" value={button.action.url} onChange={(event) => updateButton(index, (current) => current.action.type === "url" ? { ...current, action: { type: "url", url: event.target.value } } : current)} className={inputClass} />
              </Field>}
            </fieldset>
          ))}
        </div>
        <RichMenuImage shopName={shopName} accent={accent} labels={labels} />
        <label className="flex items-start gap-3 rounded-xl border border-zinc-200 p-4 text-base">
          <input type="checkbox" name="confirmReplace" value="yes" className="mt-1 size-5 accent-brand" />
          <span>ยืนยันเผยแพร่และแทนที่ Rich Menu เริ่มต้นของ LINE OA ร้านนี้</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" name="mode" value="draft" className="min-h-12 rounded-xl border border-zinc-300 px-5 text-base font-semibold text-zinc-800">บันทึกร่าง</button>
          <SubmitButton name="mode" value="publish" className="bg-brand-strong">เผยแพร่เมนู</SubmitButton>
          <FormMessage state={state} />
        </div>
      </form>
      {previousMenuId && <form action={restoreAction} className="grid gap-3 rounded-xl border border-zinc-200 p-4">
        <input type="hidden" name="slug" value={slug} />
        <label className="flex items-start gap-3 text-base">
          <input type="checkbox" name="confirmReplace" value="yes" className="mt-1 size-5 accent-brand" />
          <span>ฉันเข้าใจว่าการกู้คืนจะเปลี่ยนเมนูเริ่มต้นของ LINE OA</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>กู้คืนเมนูก่อนหน้า</SubmitButton>
          <FormMessage state={restoreState} />
        </div>
      </form>}
    </section>
  );
}
