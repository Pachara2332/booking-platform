"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { deleteOptionChoice, deleteOptionGroup, saveOptionChoice, saveOptionGroup } from "./actions";

export type MenuOptionGroup = {
  id: string;
  name: string;
  min_select: number;
  max_select: number;
  choices: { id: string; name: string; price_delta_satang: number; sold_out: boolean }[];
};

const baht = (satang: number) => String(satang / 100);

function useForm(action: (s: ActionState, f: FormData) => Promise<ActionState>) {
  return useActionState<ActionState, FormData>(action, {});
}

function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-base">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-5 accent-indigo-600" />
      {label}
    </label>
  );
}

function groupSummary(g: MenuOptionGroup) {
  return `${g.min_select > 0 ? "ต้องเลือก" : "ไม่บังคับ"} · ${g.max_select > 1 ? `เลือกได้สูงสุด ${g.max_select}` : "เลือกได้ 1 อย่าง"}`;
}

export function MenuOptions({ slug, itemId, groups }: { slug: string; itemId: string; groups: MenuOptionGroup[] }) {
  return (
    <details className="rounded-xl border border-zinc-200 bg-white p-4">
      <summary className="min-h-11 cursor-pointer content-center text-base font-semibold">ตัวเลือกเพิ่มเติม ({groups.length} กลุ่ม)</summary>
      <div className="mt-3 grid gap-4">
        {groups.map((g) => (
          <div key={g.id} className="grid gap-3 rounded-xl border border-zinc-200 p-3">
            <p className="text-sm text-zinc-600">{groupSummary(g)}</p>
            <GroupForm slug={slug} itemId={itemId} group={g} />
            <div className="grid gap-2">
              {g.choices.map((c) => (
                <div key={c.id} className="grid gap-2 border-t border-zinc-100 pt-3">
                  <ChoiceForm slug={slug} groupId={g.id} choice={c} />
                  <DeleteForm slug={slug} id={c.id} action={deleteOptionChoice} label={`ลบ ${c.name}`} />
                </div>
              ))}
              <div className="border-t border-zinc-100 pt-3">
                <ChoiceForm slug={slug} groupId={g.id} />
              </div>
            </div>
            <DeleteForm slug={slug} id={g.id} action={deleteOptionGroup} label={`ลบกลุ่ม ${g.name}`} />
          </div>
        ))}
        <GroupForm slug={slug} itemId={itemId} />
      </div>
    </details>
  );
}

function GroupForm({ slug, itemId, group }: { slug: string; itemId: string; group?: MenuOptionGroup }) {
  const [state, action] = useForm(saveOptionGroup);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="menuItemId" value={itemId} />
      {group && <input type="hidden" name="id" value={group.id} />}
      {!group && <h3 className="text-base font-semibold">เพิ่มกลุ่มตัวเลือก</h3>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="ชื่อกลุ่ม" name={`group-name-${group?.id ?? itemId}`} error={state.errors?.name} hint={group ? undefined : "เช่น ระดับความเผ็ด ขนาด หรือท็อปปิ้ง"}>
          <input id={`group-name-${group?.id ?? itemId}`} name="name" defaultValue={group?.name} required maxLength={60} className={inputClass} />
        </Field>
        <Field label="เลือกได้สูงสุด (อย่าง)" name={`group-max-${group?.id ?? itemId}`} error={state.errors?.maxSelect} hint="1 = เลือกได้อย่างเดียว">
          <input id={`group-max-${group?.id ?? itemId}`} name="maxSelect" type="number" min={1} max={20} defaultValue={group?.max_select ?? 1} className={inputClass} />
        </Field>
      </div>
      <Check name="required" label="ลูกค้าต้องเลือก" defaultChecked={(group?.min_select ?? 0) > 0} />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>{group ? "บันทึกกลุ่ม" : "เพิ่มกลุ่ม"}</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

function ChoiceForm({ slug, groupId, choice }: { slug: string; groupId: string; choice?: MenuOptionGroup["choices"][number] }) {
  const [state, action] = useForm(saveOptionChoice);
  const key = choice?.id ?? `new-${groupId}`;
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="groupId" value={groupId} />
      {choice && <input type="hidden" name="id" value={choice.id} />}
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
        <Field label={choice ? "ตัวเลือก" : "เพิ่มตัวเลือก"} name={`choice-name-${key}`} error={state.errors?.name}>
          <input id={`choice-name-${key}`} name="name" defaultValue={choice?.name} required maxLength={60} placeholder={choice ? undefined : "เช่น เพิ่มไข่ดาว"} className={inputClass} />
        </Field>
        <Field label="บวกราคา (บาท)" name={`choice-price-${key}`} error={state.errors?.price}>
          <input id={`choice-price-${key}`} name="price" type="number" min={0} step="0.01" defaultValue={choice ? baht(choice.price_delta_satang) : "0"} className={inputClass} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {choice && <Check name="soldOut" label="หมด" defaultChecked={choice.sold_out} />}
        <SubmitButton>{choice ? "บันทึก" : "เพิ่มตัวเลือก"}</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

function DeleteForm({ slug, id, action: remove, label }: { slug: string; id: string; action: (s: ActionState, f: FormData) => Promise<ActionState>; label: string }) {
  const [state, action] = useForm(remove);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={id} />
      <ConfirmButton title={`${label}?`} description="ออเดอร์เก่ายังแสดงตัวเลือกเดิมตามที่ลูกค้าสั่งไว้" confirmLabel="ลบ" className="min-h-11 rounded-xl border border-red-200 px-4 text-base font-semibold text-red-700 disabled:opacity-50">{label}</ConfirmButton>
      <FormMessage state={state} />
    </form>
  );
}
