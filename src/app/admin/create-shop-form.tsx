"use client";

import { useActionState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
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
        <select id="type" name="type" required className={inputClass} defaultValue="">
          <option value="" disabled>
            เลือก
          </option>
          <option value="salon">ร้านเสริมสวย</option>
          <option value="barber">บาร์เบอร์</option>
          <option value="food">ร้านอาหารสั่งล่วงหน้า</option>
        </select>
      </Field>
      <Field label="slug (ใช้ในลิงก์ร้าน)" name="slug" error={state.errors?.slug} hint="เช่น mali-hair → /s/mali-hair">
        <input id="slug" name="slug" required pattern="[a-z0-9][a-z0-9-]{1,38}[a-z0-9]" className={inputClass} />
      </Field>
      <Field label="อีเมลเจ้าของร้าน" name="ownerEmail" error={state.errors?.ownerEmail} hint="ระบบสร้างรหัสผ่านชั่วคราวให้ แสดงครั้งเดียวหลังกดสร้าง">
        <input id="ownerEmail" name="ownerEmail" type="email" required className={inputClass} />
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
