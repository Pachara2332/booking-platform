"use client";

import { useState, type ReactNode } from "react";
import type { SavedContact } from "@/lib/customer";
import { Icon } from "@/components/icons";

export function Choice({
  selected,
  disabled,
  onClick,
  children,
  aside,
  media,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  aside?: ReactNode;
  media?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`-mx-4 flex w-[calc(100%+2rem)] items-center gap-3 border-b border-hairline px-4 py-4 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${
        selected ? "bg-[color-mix(in_srgb,var(--brand)_9%,transparent)]" : ""
      }`}
    >
      {media}
      <div className="min-w-0 flex-1">{children}</div>
      {aside}
      <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full ${selected ? "bg-[var(--brand)] text-white" : "border border-zinc-300"}`}>
        {selected && <Icon name="check" className="size-4" />}
      </span>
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
      className={`min-h-11 rounded-full border px-4 py-2 text-base font-medium disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent disabled:text-zinc-400 disabled:line-through ${
        selected ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-zinc-300 bg-white"
      }`}
    >
      {children}
    </button>
  );
}

export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <>
      <div aria-hidden="true" className="h-24" />
      <div className="fixed inset-x-0 bottom-0 z-20 mx-auto flex w-full max-w-md min-w-0 items-center gap-3 bg-night px-4 py-3 text-white pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {children}
      </div>
    </>
  );
}

export function PrimaryButton({ children, disabled, onClick, type = "button" }: { children: ReactNode; disabled?: boolean; onClick?: () => void; type?: "button" | "submit" }) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="min-h-12 max-w-[65%] shrink-0 rounded-full bg-white px-6 py-3 font-semibold text-night disabled:bg-white/20 disabled:text-white/60"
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
  const input = "h-12 w-full rounded-xl border border-zinc-300 bg-white px-3 text-base focus:border-[var(--brand)] focus:outline-none";
  const summary = saved && values.useSaved;
  const nameField = (
    <label className="grid gap-1 text-base">
      <span className="font-medium">ชื่อ</span>
      <input className={input} autoComplete="name" value={values.name} onChange={(e) => onChange({ ...values, name: e.target.value })} />
      {errors?.name && <span className="text-base text-red-600">{errors.name}</span>}
    </label>
  );
  return (
    <div className="grid gap-4 rounded-2xl border border-hairline bg-white p-4">
      {summary ? (
        <div className="grid gap-2">
          {editName ? nameField : <p className="text-base">จองในชื่อ <b>{values.name}</b></p>}
          <p className="text-base text-stone">เบอร์โทร {saved.phoneMasked}{saved.phoneVerified && " · ยืนยันแล้ว"}</p>
          {editName && <p className="text-sm text-zinc-500">เบอร์ที่ยืนยันแล้วเปลี่ยนจากหน้านี้ไม่ได้</p>}
          {errors?.phone && <span className="text-base text-red-600">{errors.phone}</span>}
          <div className="flex flex-wrap gap-2">
            {!editName && (
              <button type="button" className="min-h-11 rounded-full border border-zinc-300 px-4 text-base font-medium" onClick={() => (saved.phoneVerified ? setEditName(true) : onChange({ ...values, useSaved: false, phone: "" }))}>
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
            <input className={input} placeholder="08x xxx xxxx" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} aria-invalid={!!errors?.phone} value={values.phone} onChange={(e) => onChange({ ...values, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} />
            {errors?.phone && <span className="text-base text-red-600">{errors.phone}</span>}
          </label>
        </>
      )}
      <label className="flex items-start gap-3 text-base">
        <input type="checkbox" name="rememberContact" className="mt-1 size-4 accent-[var(--brand)]" checked={values.remember} onChange={(e) => onChange({ ...values, remember: e.target.checked })} />
        <span>จำชื่อและเบอร์ไว้บนเครื่องนี้</span>
      </label>
      <label className="flex items-start gap-3 text-sm text-stone">
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--brand)]" checked={values.consent} onChange={(e) => onChange({ ...values, consent: e.target.checked })} />
        <span>
          ยินยอมให้ร้านเก็บชื่อและเบอร์โทรไว้ติดต่อและเก็บประวัติ ตาม{" "}
          <a href={`/s/${slug}/privacy`} target="_blank" rel="noreferrer" className="font-medium text-[var(--brand)] underline">ประกาศความเป็นส่วนตัว</a>
        </span>
      </label>
      {errors?.consent && <span className="text-base text-red-600">{errors.consent}</span>}
    </div>
  );
}
