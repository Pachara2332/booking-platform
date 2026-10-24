"use client";

import { useActionState } from "react";
import { Field, FormMessage, PasswordInput, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { changePassword } from "./actions";

export function PasswordForm() {
  const [state, action] = useActionState<ActionState, FormData>(changePassword, {});
  return (
    <form action={action} className="grid gap-4">
      <Field label="รหัสผ่านใหม่" name="password" error={state.errors?.password} hint="อย่างน้อย 10 ตัว มีทั้งตัวอักษรและตัวเลข">
        <PasswordInput id="password" name="password" autoComplete="new-password" required />
      </Field>
      <Field label="ยืนยันรหัสผ่านใหม่" name="confirm" error={state.errors?.confirm}>
        <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required />
      </Field>
      <FormMessage state={state} />
      <SubmitButton>บันทึกรหัสผ่าน</SubmitButton>
    </form>
  );
}
