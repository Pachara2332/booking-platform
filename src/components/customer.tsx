"use client";

import type { ReactNode } from "react";

export function Choice({
  selected,
  disabled,
  onClick,
  children,
  aside,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-2xl border-2 bg-white p-4 text-left shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
        selected ? "border-[var(--brand)] bg-[color-mix(in_srgb,var(--brand)_6%,white)]" : "border-transparent"
      }`}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {aside}
    </button>
  );
}

export function Chip({ selected, disabled, onClick, children }: { selected: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-xl border-2 px-3 py-2 text-base font-semibold disabled:cursor-not-allowed disabled:border-transparent disabled:bg-zinc-100 disabled:text-zinc-400 disabled:line-through ${
        selected ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-zinc-200 bg-white"
      }`}
    >
      {children}
    </button>
  );
}

export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-4 mt-6 flex min-w-0 items-center gap-3 border-t border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      {children}
    </div>
  );
}

export function PrimaryButton({ children, disabled, onClick, type = "button" }: { children: ReactNode; disabled?: boolean; onClick?: () => void; type?: "button" | "submit" }) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="rounded-xl bg-[var(--brand)] px-5 py-3 font-semibold text-white disabled:bg-zinc-300"
    >
      {children}
    </button>
  );
}

export function ContactFields({
  values,
  errors,
  onChange,
}: {
  values: { name: string; phone: string; consent: boolean };
  errors?: Record<string, string>;
  onChange: (v: { name: string; phone: string; consent: boolean }) => void;
}) {
  const input = "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base";
  return (
    <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm">
      <label className="grid gap-1 text-base">
        <span className="font-medium">ชื่อ</span>
        <input className={input} autoComplete="name" value={values.name} onChange={(e) => onChange({ ...values, name: e.target.value })} />
        {errors?.name && <span className="text-base text-red-600">{errors.name}</span>}
      </label>
      <label className="grid gap-1 text-base">
        <span className="font-medium">เบอร์โทร</span>
        <input className={input} type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} aria-invalid={!!errors?.phone} value={values.phone} onChange={(e) => onChange({ ...values, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} />
        <span className="text-sm text-zinc-500">กรอกตัวเลข 10 หลัก</span>
        {errors?.phone && <span className="text-base text-red-600">{errors.phone}</span>}
      </label>
      <label className="flex items-start gap-2 text-base">
        <input type="checkbox" className="mt-1 size-4" checked={values.consent} onChange={(e) => onChange({ ...values, consent: e.target.checked })} />
        <span>ยินยอมให้ร้านเก็บชื่อและเบอร์โทร เพื่อใช้ติดต่อเรื่องการจอง/ออเดอร์นี้เท่านั้น</span>
      </label>
      {errors?.consent && <span className="text-base text-red-600">{errors.consent}</span>}
    </div>
  );
}
