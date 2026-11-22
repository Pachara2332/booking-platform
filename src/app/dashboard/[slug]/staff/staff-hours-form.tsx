"use client";

import { useActionState } from "react";
import { FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import type { ShopType } from "@/lib/auth";
import { appointmentLabels } from "@/lib/format";
import { saveStaffHours } from "../actions";

const weekdays = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];

function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-4 accent-indigo-600" />
      {label}
    </label>
  );
}

export function StaffHoursForm({
  slug,
  shopType,
  staff,
  hours,
  shopHours,
}: {
  slug: string;
  shopType: ShopType;
  staff: { id: string; name: string; weekly_hours_enabled: boolean };
  hours: { weekday: number; opens: string; closes: string }[];
  shopHours: { weekday: number; opens: string; closes: string }[];
}) {
  const [state, action] = useActionState<ActionState, FormData>(saveStaffHours, {});
  const labels = appointmentLabels(shopType);
  return (
    <form action={action} className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="staffId" value={staff.id} />
      <div className="grid gap-1">
        <h3 className="font-semibold">ตารางเวร · {staff.name}</h3>
        <p className="text-xs text-zinc-500">{staff.weekly_hours_enabled ? `ใช้เวลาเวรรายสัปดาห์ของ${labels.staff}คนนี้` : "ยังใช้เวลาเปิดร้าน · เปิดใช้ตารางเวรเพื่อกำหนดวันหยุดหรือเวลาเฉพาะ"}</p>
      </div>
      <Check name="enabled" label={`กำหนดเวลาเวรของ${labels.staff}คนนี้`} defaultChecked={staff.weekly_hours_enabled} />
      <div className="grid gap-2">
        {weekdays.map((label, weekday) => {
          const hour = hours.find((item) => item.weekday === weekday) ?? shopHours.find((item) => item.weekday === weekday);
          const error = state.errors?.[`day-${weekday}`];
          return (
            <div key={weekday} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 border-b border-zinc-200 pb-2 sm:grid-cols-[140px_1fr_1fr]">
              <Check name={`open-${weekday}`} label={label} defaultChecked={!!hour} />
              <div className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-2">
                <input aria-label={`${label} เริ่มเวร`} type="time" name={`opens-${weekday}`} defaultValue={hour?.opens.slice(0, 5) ?? "10:00"} className={inputClass} />
                <input aria-label={`${label} จบเวร`} type="time" name={`closes-${weekday}`} defaultValue={hour?.closes.slice(0, 5) ?? "19:00"} className={inputClass} />
              </div>
              {error && <p className="col-span-full text-xs font-medium text-red-600">{error}</p>}
            </div>
          );
        })}
      </div>
      {state.errors?.schedule && <p className="text-sm text-red-600">{state.errors.schedule}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>บันทึก</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
