"use client";

import { useActionState } from "react";
import { Field, FormMessage, inputClass, Select, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { BILLING_LABEL, type BillingPlan } from "@/lib/billing";
import { setShopBilling } from "../../actions";

export function ShopBillingForm({ shopId, plan, monthly, booking }: { shopId: string; plan: BillingPlan; monthly: number; booking: number }) {
  const [state, action] = useActionState<ActionState, FormData>(setShopBilling, {});
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-3">
      <input type="hidden" name="shopId" value={shopId} />
      <Field label="แพ็กเกจ" name="plan" error={state.errors?.plan}>
        <Select id="plan" name="plan" defaultValue={plan}>
          {(Object.keys(BILLING_LABEL) as BillingPlan[]).map((p) => <option key={p} value={p}>{BILLING_LABEL[p]}</option>)}
        </Select>
      </Field>
      <Field label="ค่ารายเดือน (บาท)" name="monthly" error={state.errors?.monthly}>
        <input id="monthly" name="monthly" inputMode="decimal" defaultValue={(monthly / 100).toString()} className={inputClass} />
      </Field>
      <Field label="ต่อการจอง (บาท)" name="booking" error={state.errors?.booking} hint="นับการจอง ออเดอร์ และการจองโต๊ะที่ไม่ถูกยกเลิก">
        <input id="booking" name="booking" inputMode="decimal" defaultValue={(booking / 100).toString()} className={inputClass} />
      </Field>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
        <SubmitButton>บันทึกค่าบริการ</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
