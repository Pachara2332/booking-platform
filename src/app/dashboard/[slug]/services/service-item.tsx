"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { deleteService } from "../actions";
import { ServiceForm } from "../forms";

type Service = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  duration_min: number;
  price_satang: number;
  deposit_satang: number;
  active: boolean;
  accepts_reference_photo: boolean;
  staffIds: string[];
};

export function ServiceItem({ slug, allStaff, service }: { slug: string; allStaff: { id: string; name: string }[]; service: Service }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteService, {});
  return (
    <article className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <details>
        <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <span className="min-w-0">
            <span className="block truncate text-lg font-semibold text-zinc-900">{service.name}</span>
            <span className="block text-base text-zinc-600">{service.category ? `${service.category} · ` : ""}{service.duration_min} นาที · ฿{(service.price_satang / 100).toLocaleString("th-TH")} · {service.active ? "เปิดรับจอง" : "ปิดรับจอง"}</span>
          </span>
          <span className="shrink-0 rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-700">แก้ไข</span>
        </summary>
        <div className="grid gap-3 border-t border-zinc-100 p-3 sm:p-5">
          <ServiceForm slug={slug} allStaff={allStaff} service={service} />
          <form action={action} onSubmit={(event) => {
            if (!window.confirm(`นำบริการ “${service.name}” ออกจากรายการจองหรือไม่? ถ้ามีนัดเก่า ระบบจะเก็บประวัติไว้และปิดรับจอง`)) event.preventDefault();
          }} className="flex flex-wrap items-center gap-3 rounded-xl border border-red-100 bg-red-50/50 p-3">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="id" value={service.id} />
            <SubmitButton className="bg-red-700 hover:bg-red-800">นำบริการออก</SubmitButton>
            <FormMessage state={state} />
          </form>
        </div>
      </details>
    </article>
  );
}
