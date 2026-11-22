"use client";

import { useActionState } from "react";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import type { ShopType } from "@/lib/auth";
import { appointmentLabels } from "@/lib/format";
import { saveOwnerBarberServices } from "../actions";

export function OwnerBarberProfile({ slug, shopType, services, staffId, selectedServiceIds = [] }: { slug: string; shopType: ShopType; services: { id: string; name: string }[]; staffId?: string; selectedServiceIds?: string[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveOwnerBarberServices, {});
  const labels = appointmentLabels(shopType);
  return (
    <section className="grid gap-4 rounded-2xl border-2 border-brand/20 bg-white p-5 shadow-sm">
      <header className="grid gap-1">
        <h2 className="text-xl font-bold">{staffId ? "บริการที่เจ้าของรับทำ" : "เจ้าของรับงานเองด้วย?"}</h2>
        <p className="text-base leading-7 text-zinc-600">{staffId ? "เลือกบริการที่ลูกค้าจองกับคุณได้ ใช้บัญชีเจ้าของร้านเดิม ไม่ต้องสร้างบัญชีพนักงานเพิ่ม" : `สร้างโปรไฟล์${labels.staff}ที่ลูกค้าเห็นและเลือกบริการที่คุณรับทำได้ในครั้งเดียว ใช้บัญชีเจ้าของร้านเดิม ไม่ต้องสร้างบัญชีพนักงานเพิ่ม`}</p>
        {!staffId && <p className="text-sm leading-6 text-zinc-500">เวลาเริ่มต้นจะใช้เวลาเปิดร้าน คุณปรับตารางเวรของตัวเองภายหลังได้</p>}
      </header>
      <form action={action} className="grid gap-4">
        <input type="hidden" name="slug" value={slug} />
        {staffId ? <input type="hidden" name="staffId" value={staffId} /> : (
          <Field label="ชื่อที่ลูกค้าจะเห็น" name="owner-barber-name" error={state.errors?.name}>
            <input id="owner-barber-name" name="name" autoComplete="name" required maxLength={60} className={inputClass} />
          </Field>
        )}
        <fieldset className="grid gap-2">
          <legend className="font-semibold">บริการที่คุณรับทำ</legend>
          {staffId && <p className="text-sm text-zinc-600">ยกเลิกทุกบริการเพื่อหยุดรับคิวชั่วคราว โดยไม่ลบโปรไฟล์หรือประวัตินัด</p>}
          {services.map((service) => (
            <label key={service.id} className="flex min-h-12 items-center gap-3 rounded-xl border border-zinc-200 px-3 py-2 text-base">
              <input type="checkbox" name="serviceId" value={service.id} defaultChecked={selectedServiceIds.includes(service.id)} className="size-5 accent-indigo-600" />
              <span>{service.name}</span>
            </label>
          ))}
        </fieldset>
        <FormMessage state={state} />
        <SubmitButton className="w-fit">{staffId ? "บันทึกบริการที่รับทำ" : "สร้างโปรไฟล์และเปิดรับบริการที่เลือก"}</SubmitButton>
      </form>
    </section>
  );
}
