"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { FormMessage } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { deleteService } from "../actions";
import { ItemPhotoForm, ServiceForm } from "../forms";
import Link from "next/link";
import type { ShopType } from "@/lib/auth";
import { appointmentLabels } from "@/lib/format";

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
  staffNames: string[];
  photoUrl: string | null;
};

export function ServiceItem({ slug, shopType, allStaff, service }: { slug: string; shopType: ShopType; allStaff: { id: string; name: string }[]; service: Service }) {
  const [state, action] = useActionState<ActionState, FormData>(deleteService, {});
  const labels = appointmentLabels(shopType);
  return (
    <article className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <details>
        <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <span className="min-w-0">
            <span className="block truncate text-lg font-semibold text-zinc-900">{service.name}</span>
            <span className="block text-base text-zinc-600">{service.category ? `${service.category} · ` : ""}{service.duration_min} นาที · ฿{(service.price_satang / 100).toLocaleString("th-TH")} · {service.active ? "เปิดรับจอง" : "ปิดรับจอง"}</span>
            <span className={`mt-1 block text-sm ${service.active && !service.staffNames.length ? "font-semibold text-red-700" : "text-zinc-500"}`}>
              {service.staffNames.length ? `รับโดย ${service.staffNames.join(", ")}` : service.active ? `ยังไม่มี${labels.staff}รับ${labels.service}นี้` : "ปิดรับจองอยู่"}
            </span>
          </span>
          <span className="shrink-0 rounded-lg bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-700">แก้ไข</span>
        </summary>
        <div className="grid gap-3 border-t border-zinc-100 p-3 sm:p-5">
          <ServiceForm slug={slug} shopType={shopType} allStaff={allStaff} service={service} />
          <ItemPhotoForm slug={slug} kind="service" id={service.id} photoUrl={service.photoUrl} />
          <form action={action} className="flex flex-wrap items-center gap-3 rounded-xl border border-red-100 bg-red-50/50 p-3">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="id" value={service.id} />
            <ConfirmButton
              title={`นำบริการ “${service.name}” ออก?`}
              description="ถ้ามีนัดเก่า ระบบจะเก็บประวัติไว้และปิดรับจอง"
              confirmLabel="นำบริการออก"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-red-700 px-5 text-base font-semibold text-white shadow-sm transition hover:bg-red-800 disabled:opacity-60"
            >
              นำบริการออก
            </ConfirmButton>
            <FormMessage state={state} />
          </form>
        </div>
      </details>
      {service.active && !service.staffNames.length && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800 sm:px-5">
          <span>ลูกค้ายังจองบริการนี้ไม่ได้จนกว่าจะมีผู้รับทำ</span>
          <Link href={`/dashboard/${slug}/staff`} className="min-h-10 rounded-lg px-3 py-2 font-semibold underline">กำหนด{labels.staff}</Link>
        </div>
      )}
    </article>
  );
}
