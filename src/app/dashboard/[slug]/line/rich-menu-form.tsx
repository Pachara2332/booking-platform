"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import type { ShopType } from "@/lib/auth";
import { richMenuConfig } from "@/lib/line/rich-menu";
import { publishRichMenuAction, restoreRichMenuAction } from "./rich-menu-actions";
import { RichMenuImage } from "./rich-menu-image";

export function RichMenuForm({ slug, shopType, phone, activeMenuId, previousMenuId }: {
  slug: string;
  shopType: ShopType;
  phone: string | null;
  activeMenuId: string | null;
  previousMenuId: string | null;
}) {
  const [state, action] = useActionState<ActionState, FormData>(publishRichMenuAction, {});
  const [restoreState, restoreAction] = useActionState<ActionState, FormData>(restoreRichMenuAction, {});
  const labels = richMenuConfig(shopType).buttons.map((button) => button.label);

  return (
    <section className="grid gap-5 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="grid gap-1">
        <h2 className="text-2xl font-bold">Rich Menu ของ LINE OA</h2>
        <p className="text-base text-zinc-600">เมนู 3 ปุ่มตามประเภทร้าน: {labels.join(" · ")}</p>
      </div>
      <div className="grid gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-base text-amber-950">
        <p>เมนูที่สร้างใน LINE OA Manager นำเข้าหรือแก้จากที่นี่ไม่ได้ การเผยแพร่จะแทนที่เมนูเริ่มต้นของ OA ด้วยเมนูนี้ ลูกค้าจะเห็นการเปลี่ยนแปลงเมื่อเปิดแชทใหม่</p>
        <p>{activeMenuId ? "มีเมนูจากระบบนี้เผยแพร่อยู่" : "ยังไม่มีเมนูจากระบบนี้เผยแพร่"}{previousMenuId ? " · กู้คืนเมนูก่อนหน้าได้" : ""}</p>
      </div>
      <form action={action} className="grid gap-5">
        <input type="hidden" name="slug" value={slug} />
        <RichMenuImage shopType={shopType} />
        <p className="text-base text-zinc-600">{labels[0]} และ {labels[1]} เปิดหน้าร้าน · {labels[2]} {phone ? `โทรหาร้านที่ ${phone}` : "เปิดหน้าร้าน (ยังไม่ได้ตั้งเบอร์โทรร้าน)"}</p>
        <label className="flex items-start gap-3 rounded-xl border border-zinc-200 p-4 text-base">
          <input type="checkbox" name="confirmReplace" value="yes" className="mt-1 size-5 accent-brand" />
          <span>ยืนยันเผยแพร่และแทนที่ Rich Menu เริ่มต้นของ LINE OA ร้านนี้</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton className="bg-brand-strong">เผยแพร่เมนู</SubmitButton>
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
