"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { FormMessage } from "@/components/form";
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
        <p className="text-base text-zinc-600">ปุ่มจองเปิดหน้าร้าน · ปุ่มบริการและติดต่อส่งการ์ดข้อมูลในแชท{phone ? ` · เบอร์ร้าน ${phone}` : " · ยังไม่ได้ตั้งเบอร์โทรร้าน"}</p>
        <div className="flex flex-wrap items-center gap-3">
          <ConfirmButton
            title="เผยแพร่ Rich Menu?"
            description="เมนูนี้จะแทนที่ Rich Menu เริ่มต้นของ LINE OA ร้านนี้ ลูกค้าจะเห็นเมื่อเปิดแชทใหม่"
            confirmLabel="เผยแพร่เมนู"
            tone="brand"
            name="confirmReplace"
            value="yes"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-strong px-5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-strong disabled:opacity-60"
          >
            เผยแพร่เมนู
          </ConfirmButton>
          <FormMessage state={state} />
        </div>
      </form>
      {previousMenuId && <form action={restoreAction} className="grid gap-3 rounded-xl border border-zinc-200 p-4">
        <input type="hidden" name="slug" value={slug} />
        <div className="flex flex-wrap items-center gap-3">
          <ConfirmButton
            title="กู้คืนเมนูก่อนหน้า?"
            description="เมนูเริ่มต้นของ LINE OA ร้านนี้จะเปลี่ยนกลับเป็นเมนูก่อนหน้า"
            confirmLabel="กู้คืนเมนู"
            tone="brand"
            name="confirmReplace"
            value="yes"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-base font-semibold text-white shadow-sm transition hover:bg-brand-strong disabled:opacity-60"
          >
            กู้คืนเมนูก่อนหน้า
          </ConfirmButton>
          <FormMessage state={restoreState} />
        </div>
      </form>}
    </section>
  );
}
