"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, Select, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { formatBaht } from "@/lib/money";
import type { ShopType } from "@/lib/auth";
import { appointmentLabels } from "@/lib/format";
import { refundPrepaid, saveProduct, sellPrepaid, setProductActive } from "./actions";
import { productLabel, type PrepaidProduct } from "./label";


function Status({ result }: { result?: { ok: boolean; message: string } }) {
  return result ? <p role="status" className={`text-base font-medium ${result.ok ? "text-emerald-800" : "text-red-700"}`}>{result.message}</p> : null;
}

export function ProductForm({ slug, shopType, services }: { slug: string; shopType: ShopType; services: { id: string; name: string }[] }) {
  const [state, action] = useActionState<ActionState, FormData>(saveProduct, {});
  const labels = appointmentLabels(shopType);
  const [kind, setKind] = useState<"credit" | "course">("credit");
  return (
    <form action={action} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="ประเภท" name="kind" error={state.errors?.kind}>
          <Select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as "credit" | "course")}>
            <option value="credit">บัตรเติมเงิน (เครดิตเป็นบาท)</option>
            <option value="course">คอร์ส (นับครั้ง)</option>
          </Select>
        </Field>
        <Field label="ชื่อที่ลูกค้าเห็น" name="name" error={state.errors?.name}>
          <input id="name" name="name" required maxLength={80} placeholder={kind === "credit" ? "เช่น เติม 1,000 ได้ 1,100" : "เช่น ทรีตเมนต์ 5 ครั้ง"} className={inputClass} />
        </Field>
        <Field label="ราคาขาย (บาท)" name="price" error={state.errors?.price}>
          <input id="price" name="price" type="number" min={1} step="0.01" required className={inputClass} />
        </Field>
        {kind === "credit" ? (
          <Field label="เครดิตที่ลูกค้าได้ (บาท)" name="credit" error={state.errors?.credit} hint="ใส่มากกว่าราคาขายได้ เช่น จ่าย 1,000 ได้ 1,100">
            <input id="credit" name="credit" type="number" min={1} step="0.01" required className={inputClass} />
          </Field>
        ) : (
          <>
            <Field label={labels.service} name="serviceId" error={state.errors?.serviceId}>
              <Select id="serviceId" name="serviceId" required defaultValue="">
                <option value="" disabled>เลือก{labels.service}</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label="จำนวนครั้ง" name="sessions" error={state.errors?.sessions}>
              <input id="sessions" name="sessions" type="number" min={1} max={200} required defaultValue={5} className={inputClass} />
            </Field>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton>เพิ่มแพ็กเกจ</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function ProductToggle({ slug, id, active }: { slug: string; id: string; active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string }>();
  return (
    <span className="flex items-center gap-2">
      <button type="button" disabled={pending} onClick={() => start(async () => { setResult(await setProductActive(slug, id, !active)); router.refresh(); })} className={`min-h-11 rounded-xl border px-3 text-base font-medium disabled:opacity-50 ${active ? "border-red-300 text-red-700" : "border-zinc-300"}`}>
        {active ? "ปิดขาย" : "เปิดขาย"}
      </button>
      {result && !result.ok && <Status result={result} />}
    </span>
  );
}

export function SellButtons({ slug, customerId, customerName, products }: { slug: string; customerId: string; customerName: string; products: PrepaidProduct[] }) {
  const router = useRouter();
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [result, setResult] = useState<{ ok: boolean; message: string }>();
  const product = products.find((p) => p.id === productId);
  if (!products.length) return <p className="text-sm text-zinc-500">ยังไม่มีแพ็กเกจที่เปิดขาย</p>;
  return (
    <div className="grid gap-2">
      <Select aria-label="แพ็กเกจที่จะขาย" value={productId} onChange={(e) => setProductId(e.target.value)}>
        {products.map((p) => <option key={p.id} value={p.id}>{p.name} · {productLabel(p)}</option>)}
      </Select>
      <div className="flex flex-wrap gap-2">
        {([["cash", "ขาย · รับเงินสด"], ["promptpay", "ขาย · รับพร้อมเพย์"]] as const).map(([method, label]) => (
          <ConfirmButton
            key={method}
            title={`ขาย ${product?.name ?? ""}?`}
            description={`${customerName} จ่าย ${product ? formatBaht(product.price_satang) : ""} ${method === "cash" ? "เป็นเงินสด" : "ทางพร้อมเพย์"} ระบบจะเพิ่ม${product?.kind === "credit" ? "เครดิต" : "จำนวนครั้ง"}ให้ทันที`}
            confirmLabel="บันทึกการขาย"
            tone="brand"
            disabled={!product}
            className="min-h-11 rounded-xl border border-zinc-300 bg-white px-4 text-base font-semibold disabled:opacity-50"
            onConfirm={async () => {
              setResult(await sellPrepaid(slug, productId, customerId, method));
              router.refresh();
            }}
          >
            {label}
          </ConfirmButton>
        ))}
      </div>
      <Status result={result} />
    </div>
  );
}

export function RefundButton({ slug, entryId, label }: { slug: string; entryId: string; label: string }) {
  const router = useRouter();
  const [result, setResult] = useState<{ ok: boolean; message: string }>();
  return (
    <span className="grid gap-1">
      <ConfirmButton
        title="ยกเลิกการขายนี้?"
        description={`${label} จะถูกหักออกจากยอดของลูกค้า ทำได้เฉพาะยอดที่ยังไม่ได้ใช้ และต้องคืนเงินลูกค้าเอง`}
        confirmLabel="ยกเลิกการขาย"
        className="min-h-11 rounded-xl border border-red-200 px-3 text-sm font-semibold text-red-700"
        onConfirm={async () => {
          setResult(await refundPrepaid(slug, entryId));
          router.refresh();
        }}
      >
        ยกเลิกการขาย
      </ConfirmButton>
      <Status result={result} />
    </span>
  );
}
