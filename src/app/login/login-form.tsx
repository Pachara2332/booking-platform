"use client";

import { useActionState } from "react";
import { Field, FormMessage, inputClass, PasswordInput, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { signIn } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState<ActionState, FormData>(signIn, {});
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      <Field label="อีเมล" name="email" error={state.errors?.email}>
        <input id="email" name="email" type="email" autoComplete="username" required className={inputClass} />
      </Field>
      <Field label="รหัสผ่าน" name="password" error={state.errors?.password}>
        <PasswordInput id="password" name="password" autoComplete="current-password" required />
      </Field>
      <FormMessage state={state} />
      <SubmitButton>เข้าสู่ระบบ</SubmitButton>
      <p className="text-xs text-zinc-500">ลืมรหัสผ่าน: พนักงานติดต่อเจ้าของร้าน · เจ้าของร้านติดต่อผู้ดูแลระบบ เพื่อรีเซ็ตรหัสผ่าน</p>
    </form>
  );
}
