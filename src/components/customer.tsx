"use client";

import { useState, type ReactNode } from "react";
import type { SavedContact } from "@/lib/customer";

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
      className="min-h-12 max-w-[65%] rounded-xl bg-[var(--brand)] px-5 py-3 font-semibold text-white disabled:bg-zinc-200 disabled:text-zinc-600"
    >
      {children}
    </button>
  );
}

export type ContactValues = { name: string; phone: string; consent: boolean; remember: boolean; useSaved: boolean };

export function emptyContact(saved: SavedContact | null): ContactValues {
  return { name: saved?.name ?? "", phone: "", consent: false, remember: Boolean(saved), useSaved: Boolean(saved) };
}

export function ContactFields({
  slug,
  saved,
  values,
  errors,
  onChange,
  forget,
}: {
  slug: string;
  saved: SavedContact | null;
  values: ContactValues;
  errors?: Record<string, string>;
  onChange: (v: ContactValues) => void;
  forget?: ReactNode;
}) {
  const [editName, setEditName] = useState(false);
  const input = "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base";
  const summary = saved && values.useSaved;
  const nameField = (
    <label className="grid gap-1 text-base">
      <span className="font-medium">ชื่อ</span>
      <input className={input} autoComplete="name" value={values.name} onChange={(e) => onChange({ ...values, name: e.target.value })} />
      {errors?.name && <span className="text-base text-red-600">{errors.name}</span>}
    </label>
  );
  return (
    <div className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm">
      {summary ? (
        <div className="grid gap-2">
          {editName ? nameField : <p className="text-base">จองในชื่อ <b>{values.name}</b></p>}
          <p className="text-base text-zinc-700">เบอร์โทร {saved.phoneMasked}{saved.phoneVerified && " · ยืนยันแล้ว"}</p>
          {editName && <p className="text-sm text-zinc-500">เบอร์ที่ยืนยันแล้วเปลี่ยนจากหน้านี้ไม่ได้</p>}
          {errors?.phone && <span className="text-base text-red-600">{errors.phone}</span>}
          <div className="flex flex-wrap gap-2">
            {!editName && (
              <button type="button" className="min-h-11 rounded-xl border border-zinc-300 px-4 text-base font-medium" onClick={() => (saved.phoneVerified ? setEditName(true) : onChange({ ...values, useSaved: false, phone: "" }))}>
                เปลี่ยน
              </button>
            )}
            {forget}
          </div>
        </div>
      ) : (
        <>
          {nameField}
          <label className="grid gap-1 text-base">
            <span className="font-medium">เบอร์โทร</span>
            <input className={input} type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} aria-invalid={!!errors?.phone} value={values.phone} onChange={(e) => onChange({ ...values, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} />
            <span className="text-sm text-zinc-500">กรอกตัวเลข 10 หลัก</span>
            {errors?.phone && <span className="text-base text-red-600">{errors.phone}</span>}
          </label>
        </>
      )}
      <label className="flex items-start gap-2 text-base">
        <input type="checkbox" name="rememberContact" className="mt-1 size-4" checked={values.remember} onChange={(e) => onChange({ ...values, remember: e.target.checked })} />
        <span>จำชื่อและเบอร์ไว้บนเครื่องนี้ ครั้งหน้าไม่ต้องกรอกใหม่</span>
      </label>
      <label className="flex items-start gap-2 text-base">
        <input type="checkbox" className="mt-1 size-4" checked={values.consent} onChange={(e) => onChange({ ...values, consent: e.target.checked })} />
        <span>
          ยินยอมให้ร้านเก็บชื่อและเบอร์โทร เพื่อติดต่อเรื่องการจอง/ออเดอร์และเก็บประวัติตาม{" "}
          <a href={`/s/${slug}/privacy`} target="_blank" rel="noreferrer" className="font-medium text-[var(--brand)] underline">ประกาศความเป็นส่วนตัว</a>
        </span>
      </label>
      {errors?.consent && <span className="text-base text-red-600">{errors.consent}</span>}
    </div>
  );
}
