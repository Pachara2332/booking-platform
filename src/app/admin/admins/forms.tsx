"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import { SecretBox } from "@/components/secret";
import type { ActionState } from "@/lib/action";
import { addPlatformAdmin, removePlatformAdmin } from "../actions";

export function AddAdminForm() {
  const [state, action] = useActionState<ActionState, FormData>(addPlatformAdmin, {});
  return (
    <form action={action} className="grid gap-4">
      <Field label="ชื่อผู้ใช้หรืออีเมล" name="login" error={state.errors?.login} hint="ถ้ายังไม่มีบัญชี ระบบสร้างให้พร้อมรหัสผ่านชั่วคราว (แสดงครั้งเดียว)">
        <input id="login" name="login" required autoCapitalize="none" spellCheck={false} className={inputClass} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>เพิ่มผู้ดูแลระบบ</SubmitButton>
        <FormMessage state={state} />
      </div>
      {state.secret && <SecretBox email={state.secret.email} password={state.secret.password} />}
    </form>
  );
}

export function RemoveAdminButton({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const [message, setMessage] = useState<string>();
  return (
    <span className="flex flex-wrap items-center gap-2">
      <ConfirmButton
        title={`ถอดสิทธิ์ผู้ดูแลระบบของ ${name}?`}
        description="บัญชีนี้จะเข้าหน้าผู้ดูแลระบบไม่ได้อีก จนกว่าจะเพิ่มสิทธิ์ให้ใหม่"
        confirmLabel="ถอดสิทธิ์"
        className="min-h-11 rounded-xl border border-red-300 px-3 text-sm font-medium text-red-600 disabled:opacity-50"
        onConfirm={async () => {
          const r = await removePlatformAdmin(userId);
          setMessage(r.ok ? undefined : r.message);
          router.refresh();
        }}
      >
        ถอดสิทธิ์
      </ConfirmButton>
      {message && <span className="text-sm text-red-600">{message}</span>}
    </span>
  );
}
