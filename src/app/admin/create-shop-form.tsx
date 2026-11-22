"use client";

import { useActionState } from "react";
import { Field, FormMessage, inputClass, Select, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { SecretBox } from "@/components/secret";
import { createShop } from "./actions";

export function CreateShopForm() {
  const [state, action] = useActionState<ActionState, FormData>(createShop, {});
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <Field label="ชื่อร้าน" name="name" error={state.errors?.name}>
        <input id="name" name="name" required className={inputClass} />
      </Field>
      <Field label="ประเภทร้าน" name="type" error={state.errors?.type}>
        <Select id="type" name="type" required defaultValue="">
          <option value="" disabled>
            เลือก
          </option>
          <option value="salon">ร้านเสริมสวย</option>
          <option value="barber">บาร์เบอร์</option>
          <option value="clinic">คลินิก</option>
          <option value="food">ร้านอาหารสั่งล่วงหน้า</option>
          <option value="event">จองโต๊ะ/งานอีเวนต์</option>
        </Select>
      </Field>
      <Field label="slug (ใช้ในลิงก์ร้าน)" name="slug" error={state.errors?.slug} hint="เช่น mali-hair → /s/mali-hair">
        <input id="slug" name="slug" required pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]" className={inputClass} />
      </Field>
      <Field label="ชื่อผู้ใช้เจ้าของร้าน" name="ownerEmail" error={state.errors?.ownerEmail} hint="ใช้ login เช่น mali.owner (หรือใส่อีเมลก็ได้) ระบบสร้างรหัสผ่านชั่วคราวให้ แสดงครั้งเดียวหลังกดสร้าง">
        <input id="ownerEmail" name="ownerEmail" type="text" autoCapitalize="none" spellCheck={false} required className={inputClass} />
      </Field>
      <Field label="โลโก้ร้าน (ไม่บังคับ)" name="logo" error={state.errors?.logo} hint="JPG, PNG หรือ WebP · ไม่เกิน 2 MB">
        <input id="logo" name="logo" type="file" accept="image/jpeg,image/png,image/webp" className={inputClass} />
      </Field>
      <Field label="ภาพปกร้าน (ไม่บังคับ)" name="banner" error={state.errors?.banner} hint="ภาพแนวนอน JPG, PNG หรือ WebP · ไม่เกิน 1 MB">
        <input id="banner" name="banner" type="file" accept="image/jpeg,image/png,image/webp" className={inputClass} />
      </Field>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <SubmitButton>สร้างร้าน</SubmitButton>
        <FormMessage state={state} />
      </div>
      {state.secret && (
        <div className="sm:col-span-2">
          <SecretBox email={state.secret.email} password={state.secret.password} />
        </div>
      )}
    </form>
  );
}
