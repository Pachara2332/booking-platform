"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { redeemLoyaltyReward, saveLoyaltyCard } from "./actions";

export type LoyaltySettings = { enabled: boolean; stamps_required: number; reward: string };

export function LoyaltyCardForm({ slug, card }: { slug: string; card: LoyaltySettings }) {
  const [state, action] = useActionState<ActionState, FormData>(saveLoyaltyCard, {});
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <input type="hidden" name="slug" value={slug} />
      <label className="flex min-h-11 items-center gap-3 text-base font-medium">
        <input type="checkbox" name="enabled" defaultChecked={card.enabled} className="size-5 accent-indigo-600" />
        เปิดใช้บัตรสะสมแต้ม
      </label>
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <Field label="ครบกี่แสตมป์" name="stampsRequired" error={state.errors?.stampsRequired}>
          <input id="stampsRequired" name="stampsRequired" type="number" min={2} max={20} required defaultValue={card.stamps_required} className={inputClass} />
        </Field>
        <Field label="รางวัลที่ได้" name="reward" error={state.errors?.reward} hint="เช่น เครื่องดื่มฟรี 1 แก้ว หรือ ส่วนลด 50 บาท">
          <input id="reward" name="reward" required maxLength={100} defaultValue={card.reward} className={inputClass} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>บันทึก</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function RedeemButton({ slug, customerId, name, reward }: { slug: string; customerId: string; name: string; reward: string }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; message: string }>();
  return (
    <div className="grid gap-2">
      <ConfirmButton
        title="แลกรางวัล?"
        description={`${name} รับ ${reward} แสตมป์ที่ใช้แลกจะถูกหักออกจากบัตร`}
        confirmLabel="แลกรางวัล"
        tone="brand"
        className="min-h-11 rounded-xl bg-brand px-4 font-semibold text-white disabled:opacity-60"
        onConfirm={async () => {
          setMessage(await redeemLoyaltyReward(slug, customerId));
          router.refresh();
        }}
      >
        แลกรางวัล
      </ConfirmButton>
      {message && <p role="status" className={`text-base font-medium ${message.ok ? "text-emerald-800" : "text-red-700"}`}>{message.message}</p>}
    </div>
  );
}
