"use client";

import Image from "next/image";
import { useActionState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { updateProfile } from "./actions";

export function ProfileForm({ name, login, avatarUrl }: { name: string; login: string; avatarUrl: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(updateProfile, {});
  return (
    <form action={action} className="grid gap-4">
      <div className="flex items-center gap-4">
        {avatarUrl ? <Image src={avatarUrl} alt="รูปโปรไฟล์" width={72} height={72} unoptimized className="size-18 rounded-full object-cover" /> : <span className="grid size-18 place-items-center rounded-full bg-brand text-2xl font-bold text-white">{(name || login).slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{name}</p>
          <p className="truncate text-sm text-zinc-500">{login}</p>
        </div>
      </div>
      <Field label="ชื่อที่แสดง" name="displayName" error={state.errors?.displayName} hint="ว่างไว้ = ใช้ชื่อผู้ใช้">
        <input id="displayName" name="displayName" maxLength={60} defaultValue={name === login ? "" : name} className={inputClass} />
      </Field>
      <Field label="รูปโปรไฟล์" name="avatar" error={state.errors?.avatar} hint="JPG, PNG หรือ WebP ไม่เกิน 1 MB">
        <input id="avatar" name="avatar" type="file" accept="image/jpeg,image/png,image/webp" className={`${inputClass} py-2`} />
      </Field>
      {avatarUrl && (
        <label className="flex min-h-11 items-center gap-3 text-base">
          <input type="checkbox" name="removeAvatar" className="size-5 accent-indigo-600" />
          ลบรูปโปรไฟล์
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>บันทึกโปรไฟล์</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
