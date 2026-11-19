"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field, FormMessage, inputClass, PasswordInput, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { signIn } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState<ActionState, FormData>(signIn, {});
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <Field label="ชื่อผู้ใช้หรืออีเมล" name="email" error={state.errors?.email}>
        <input id="email" name="email" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required className={inputClass} />
      </Field>
      <Field label="รหัสผ่าน" name="password" error={state.errors?.password}>
        <PasswordInput id="password" name="password" autoComplete="current-password" required />
      </Field>
      <label className="flex items-start gap-3 text-base">
        <input type="checkbox" name="remember" defaultChecked className="mt-1 size-5 shrink-0 accent-brand" />
        <span>
          <span className="font-medium text-zinc-800">จดจำฉันไว้บนเครื่องนี้</span>
          <span className="block text-sm text-zinc-600">เอาติ๊กออกถ้าใช้เครื่องร่วมกับคนอื่น ระบบจะออกเองเมื่อไม่ได้ใช้ 12 ชั่วโมง</span>
        </span>
      </label>
      <FormMessage state={state} />
      <SubmitButton>เข้าสู่ระบบ</SubmitButton>
      <p className="text-xs text-zinc-500">ลืมรหัสผ่าน: พนักงานติดต่อเจ้าของร้าน · เจ้าของร้านติดต่อผู้ดูแลระบบ เพื่อรีเซ็ตรหัสผ่าน</p>
      <p className="flex gap-3 text-xs font-medium text-zinc-600"><Link href="/privacy" className="inline-flex min-h-11 items-center underline">ประกาศความเป็นส่วนตัว</Link><Link href="/terms" className="inline-flex min-h-11 items-center underline">เงื่อนไขการใช้บริการ</Link></p>
    </form>
  );
}
