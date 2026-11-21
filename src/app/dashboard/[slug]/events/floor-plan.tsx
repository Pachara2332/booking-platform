"use client";

import { useActionState, useState, useTransition, type MouseEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, Select, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import { addTablePin, copyFloorPlan, deleteTablePin, removeFloorPlan, uploadFloorPlan } from "./actions";

export type PlanPin = { id: string; zone_id: string; label: string; x: number; y: number; taken: boolean };

const PIN_COLORS = ["#2563eb", "#db2777", "#16a34a", "#ea580c", "#7c3aed", "#0891b2"];
const card = "grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm";

function nextLabel(pins: PlanPin[], zoneId: string) {
  const used = new Set(pins.map((p) => p.label));
  const numbered = pins.filter((p) => p.zone_id === zoneId).map((p) => /^(.*?)(\d+)$/.exec(p.label)).filter((m) => m !== null);
  const prefix = numbered.at(-1)?.[1] ?? "";
  let n = numbered.length ? Math.max(...numbered.filter((m) => m[1] === prefix).map((m) => Number(m[2]))) + 1 : pins.length + 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

export function FloorPlanEditor({ slug, eventId, planUrl, zones, pins, sources }: { slug: string; eventId: string; planUrl: string | null; zones: { id: string; name: string }[]; pins: PlanPin[]; sources: { id: string; title: string }[] }) {
  const router = useRouter();
  const [state, upload] = useActionState<ActionState, FormData>(uploadFloorPlan, {});
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [source, setSource] = useState(sources[0]?.id ?? "");
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();
  const colorOf = (zone: string) => PIN_COLORS[Math.max(zones.findIndex((z) => z.id === zone), 0) % PIN_COLORS.length];
  const picked = pins.find((p) => p.id === selected);

  function place(e: MouseEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    setSelected(null);
    setMessage(undefined);
    setLabel(nextLabel(pins, zoneId));
    setDraft({ x: Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100)), y: Math.min(100, Math.max(0, ((e.clientY - box.top) / box.height) * 100)) });
  }

  function run(task: () => Promise<{ ok: boolean; message?: string }>, after?: () => void) {
    start(async () => {
      const r = await task();
      setMessage(r.ok ? undefined : r.message);
      if (r.ok) after?.();
      router.refresh();
    });
  }

  return (
    <div className={card}>
      <p className="text-base text-zinc-600">อัปโหลดรูปแผนผังร้าน แล้วแตะบนรูปเพื่อวางโต๊ะทีละตัว ลูกค้าจะเห็นแผนผังนี้และแตะเลือกโต๊ะที่ว่างได้ ถ้าลูกค้าไม่เลือก ทีมงานจัดโต๊ะให้ภายหลังได้เหมือนเดิม</p>
      {!zones.length && <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">เพิ่มโซนแบบโต๊ะก่อน แล้วค่อยวางโต๊ะบนแผนผัง</p>}
      {planUrl ? (
        <>
          <div className="relative w-full cursor-crosshair touch-manipulation overflow-hidden rounded-xl border border-zinc-200" onClick={place}>
            <Image unoptimized src={planUrl} alt="แผนผังร้าน" width={1200} height={800} className="pointer-events-none h-auto w-full select-none" />
            {pins.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-label={`โต๊ะ ${p.label}`}
                aria-pressed={p.id === selected}
                onClick={(e) => {
                  e.stopPropagation();
                  setDraft(null);
                  setSelected(p.id === selected ? null : p.id);
                }}
                style={{ left: `${p.x}%`, top: `${p.y}%`, backgroundColor: colorOf(p.zone_id) }}
                className="absolute grid min-h-8 min-w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white px-1.5 text-sm font-bold text-white shadow-md aria-pressed:ring-4 aria-pressed:ring-zinc-900/40"
              >
                {p.label}
              </button>
            ))}
            {draft && <span style={{ left: `${draft.x}%`, top: `${draft.y}%` }} className="pointer-events-none absolute size-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-zinc-900 bg-white/70" />}
          </div>
          {zones.length > 0 && (
            <ul className="flex flex-wrap gap-3 text-sm">
              {zones.map((z) => (
                <li key={z.id} className="flex items-center gap-1.5"><span className="size-3 rounded-full" style={{ backgroundColor: colorOf(z.id) }} />{z.name} ({pins.filter((p) => p.zone_id === z.id).length})</li>
              ))}
            </ul>
          )}
          {draft && zones.length > 0 && (
            <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
              <label className="grid gap-1 text-base font-medium">โซน<Select value={zoneId} onChange={(e) => { setZoneId(e.target.value); setLabel(nextLabel(pins, e.target.value)); }}>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</Select></label>
              <label className="grid gap-1 text-base font-medium">เลขโต๊ะ<input value={label} maxLength={20} onChange={(e) => setLabel(e.target.value)} className={inputClass} /></label>
              <div className="flex gap-2">
                <button type="button" disabled={pending || !label.trim() || !zoneId} onClick={() => run(() => addTablePin(slug, { eventId, zoneId, label, x: draft.x, y: draft.y }), () => setDraft(null))} className="min-h-12 flex-1 rounded-xl bg-brand px-4 font-semibold text-white disabled:opacity-50">วางโต๊ะ</button>
                <button type="button" onClick={() => setDraft(null)} className="min-h-12 rounded-xl border border-zinc-300 bg-white px-4 font-medium">ยกเลิก</button>
              </div>
            </div>
          )}
          {picked && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
              <span className="text-base">โต๊ะ <b>{picked.label}</b> · {zones.find((z) => z.id === picked.zone_id)?.name}{picked.taken ? " · มีคนจองแล้ว" : ""}</span>
              <button type="button" disabled={pending} onClick={() => run(() => deleteTablePin(slug, picked.id), () => setSelected(null))} className="min-h-11 rounded-xl border border-red-300 px-3 font-medium text-red-700 disabled:opacity-50">เอาโต๊ะนี้ออก</button>
            </div>
          )}
          {!draft && !picked && <p className="text-sm text-zinc-500">แตะจุดว่างบนรูปเพื่อวางโต๊ะ แตะเลขโต๊ะเพื่อเอาออก</p>}
          {message && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-base font-medium text-red-700">{message}</p>}
          <ConfirmButton title="ลบแผนผังนี้?" description="โต๊ะที่วางไว้ทั้งหมดจะถูกลบ การจองเดิมยังเก็บเลขโต๊ะไว้" confirmLabel="ลบแผนผัง" onConfirm={() => run(() => removeFloorPlan(slug, eventId))} className="justify-self-start min-h-11 rounded-xl border border-red-300 px-3 text-base font-medium text-red-700">ลบแผนผัง</ConfirmButton>
        </>
      ) : (
        <>
          <form action={upload} className="grid gap-3">
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="eventId" value={eventId} />
            <Field label="รูปแผนผังร้าน" name="plan" error={state.errors?.plan} hint="JPG, PNG หรือ WebP ไม่เกิน 2 MB · ภาพที่เห็นโต๊ะชัดเจน">
              <input id="plan" name="plan" type="file" accept="image/jpeg,image/png,image/webp" className="text-base" />
            </Field>
            <SubmitButton className="justify-self-start">อัปโหลดแผนผัง</SubmitButton>
            <FormMessage state={state} />
          </form>
          {sources.length > 0 && (
            <div className="grid gap-2 border-t border-zinc-100 pt-3">
              <span className="text-base font-medium">หรือคัดลอกจากงานก่อน (โต๊ะจะตามมาเฉพาะโซนที่ชื่อตรงกัน)</span>
              <div className="flex flex-wrap gap-2">
                <div className="min-w-0 flex-1"><Select value={source} onChange={(e) => setSource(e.target.value)}>{sources.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</Select></div>
                <button type="button" disabled={pending || !source} onClick={() => run(() => copyFloorPlan(slug, source, eventId))} className="min-h-12 rounded-xl border border-zinc-300 bg-white px-4 font-semibold disabled:opacity-50">คัดลอก</button>
              </div>
              {message && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-base font-medium text-red-700">{message}</p>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
