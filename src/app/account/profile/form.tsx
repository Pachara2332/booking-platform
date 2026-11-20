"use client";

import Image from "next/image";
import { useActionState, useState, type ChangeEvent } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { updateProfile } from "./actions";
import { AvatarCrop, type CropSource } from "./avatar-crop";

export function ProfileForm({ name, login, avatarUrl }: { name: string; login: string; avatarUrl: string | null }) {
  const [state, action] = useActionState<ActionState, FormData>(updateProfile, {});
  const [source, setSource] = useState<CropSource | null>(null);
  const [cropped, setCropped] = useState<{ file: File; preview: string } | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.ok) setCropped(null);
  }
  const shown = cropped?.preview ?? avatarUrl;

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setPickError(null);
    if (!file) return;
    const url = URL.createObjectURL(file);
    const image = new window.Image();
    image.onload = () => setSource({ url, image });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      setPickError("เปิดรูปนี้ไม่ได้ ลองใช้ไฟล์ JPG, PNG หรือ WebP อื่น");
    };
    image.src = url;
  }

  function closeCrop() {
    if (source) URL.revokeObjectURL(source.url);
    setSource(null);
  }

  return (
    <form
      action={(formData) => {
        if (cropped) formData.set("avatar", cropped.file);
        action(formData);
      }}
      className="grid gap-4"
    >
      <div className="flex items-center gap-4">
        {shown ? <Image src={shown} alt="รูปโปรไฟล์" width={72} height={72} unoptimized className="size-18 rounded-full object-cover" /> : <span className="grid size-18 place-items-center rounded-full bg-brand text-2xl font-bold text-white">{(name || login).slice(0, 1).toUpperCase()}</span>}
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{name}</p>
          <p className="truncate text-sm text-zinc-500">{login}</p>
        </div>
      </div>
      <Field label="ชื่อที่แสดง" name="displayName" error={state.errors?.displayName} hint="ว่างไว้ = ใช้ชื่อผู้ใช้">
        <input id="displayName" name="displayName" maxLength={60} defaultValue={name === login ? "" : name} className={inputClass} />
      </Field>
      <Field label="รูปโปรไฟล์" name="avatar" error={pickError ?? state.errors?.avatar} hint={cropped ? "กดบันทึกโปรไฟล์เพื่อใช้รูปใหม่" : "JPG, PNG หรือ WebP"}>
        <input id="avatar" type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} className={`${inputClass} py-2`} />
      </Field>
      {source && (
        <AvatarCrop
          source={source}
          onCancel={closeCrop}
          onConfirm={(file, preview) => {
            setCropped({ file, preview });
            closeCrop();
          }}
        />
      )}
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
