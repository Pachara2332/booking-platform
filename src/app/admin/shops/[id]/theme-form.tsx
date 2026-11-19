"use client";

import { useActionState, useState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { contrastWithWhite } from "@/lib/format";
import { setShopTheme } from "../../actions";

export function ShopThemeForm({ shopId, current, fallback }: { shopId: string; current: string | null; fallback: string }) {
  const [state, action] = useActionState<ActionState, FormData>(setShopTheme, {});
  const [color, setColor] = useState(current ?? fallback);
  const hex = color.trim().toLowerCase();
  const valid = /^#[0-9a-f]{6}$/.test(hex);
  const preview = valid ? hex : fallback;
  const ratio = contrastWithWhite(preview);
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="shopId" value={shopId} />
      <Field label="สีแบรนด์" name="brand" error={state.errors?.brand} hint="เลือกจากจานสีหรือพิมพ์รหัส hex เช่น #db2777">
        <div className="flex items-center gap-3">
          <input type="color" aria-label="เลือกสีแบรนด์" value={preview} onChange={(e) => setColor(e.target.value)} className="h-12 w-16 shrink-0 cursor-pointer rounded-xl border border-zinc-300 bg-white p-1" />
          <input id="brand" name="brand" value={color} onChange={(e) => setColor(e.target.value)} maxLength={7} autoComplete="off" spellCheck={false} className={inputClass} />
        </div>
      </Field>
      <div className="grid gap-2 rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
        <p className="text-sm font-medium text-zinc-600">ตัวอย่างปุ่มหน้าลูกค้า</p>
        <span className="inline-flex min-h-12 w-fit items-center rounded-xl px-5 font-semibold text-white" style={{ background: preview }}>จองคิว</span>
        <span className="text-base font-medium underline" style={{ color: preview }}>นัดของฉัน</span>
        <p className={`text-sm ${ratio < 4.5 ? "font-medium text-amber-800" : "text-zinc-600"}`}>
          ความต่างของสีกับตัวอักษรขาว {ratio.toFixed(2)}:1{ratio < 4.5 ? " · ต่ำกว่า 4.5:1 ลูกค้าอาจอ่านตัวอักษรบนปุ่มได้ยาก ลองใช้สีเข้มขึ้น" : ""}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton name="intent" value="save">บันทึกสี</SubmitButton>
        <button type="submit" name="intent" value="reset" onClick={() => setColor(fallback)} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium text-zinc-800 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">
          ใช้สีเริ่มต้นตามประเภทร้าน
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
