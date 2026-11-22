"use client";

import { useActionState, useState } from "react";
import Image from "next/image";
import { ConfirmButton } from "@/components/confirm-dialog";
import { Field, FormMessage, inputClass, Select, SubmitButton } from "@/components/form";
import type { ActionState } from "@/lib/action";
import type { ShopType } from "@/lib/auth";
import { appointmentLabels } from "@/lib/format";
import { removeItemPhoto, removeShopBanner, removeShopLogo, removeShopPaymentQr, saveMenuItem, saveService, saveStaff, updateLiffSettings, updateOpeningHours, updatePickup, updateShopInfo, uploadItemPhoto, uploadShopBanner, uploadShopLogo, uploadShopPaymentQr } from "./actions";

const WEEKDAYS = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const card = "grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm";
const baht = (satang: number) => String(satang / 100);

function useForm(action: (s: ActionState, f: FormData) => Promise<ActionState>) {
  return useActionState<ActionState, FormData>(action, {});
}

function Footer({ state, label = "บันทึก" }: { state: ActionState; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SubmitButton>{label}</SubmitButton>
      <FormMessage state={state} />
    </div>
  );
}

function Check({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-base">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-5 accent-indigo-600" />
      {label}
    </label>
  );
}

export function ShopInfoForm({
  slug,
  shop,
}: {
  slug: string;
  shop: {
    name: string;
    address: string | null;
    phone: string | null;
    promptpay_id: string | null;
    cancel_before_hours: number;
    hold_minutes: number;
    type: string;
    slot_step_min: number;
    booking_lead_min: number;
    booking_days_ahead: number;
    max_active_per_customer: number;
    deposits_enabled: boolean;
  };
}) {
  const [state, action] = useForm(updateShopInfo);
  const [promptpayId, setPromptpayId] = useState(() => shop.promptpay_id?.replace(/\D/g, "").slice(0, 13) ?? "");
  return (
    <form action={action} className={card}>
      <input type="hidden" name="slug" value={slug} />
      <Field label="ชื่อร้าน" name="name" error={state.errors?.name}>
        <input id="name" name="name" defaultValue={shop.name} required className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="ที่อยู่ร้าน" name="address" error={state.errors?.address} hint="ลูกค้าจะเห็นที่อยู่นี้และกดเปิดแผนที่ได้">
          <textarea id="address" name="address" rows={2} maxLength={300} defaultValue={shop.address ?? ""} className={inputClass} />
        </Field>
        <Field label="เบอร์โทรร้าน" name="phone" error={state.errors?.phone} hint="ลูกค้ากดโทรหาร้านได้ทันที">
          <input id="phone" name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={30} defaultValue={shop.phone ?? ""} className={inputClass} />
        </Field>
      </div>
      <Field label="พร้อมเพย์สำหรับสร้าง QR ตามยอด (ไม่บังคับถ้าอัปโหลด QR รับเงิน)" name="promptpayId" error={state.errors?.promptpayId} hint={`กรอกตัวเลขเท่านั้น · ${promptpayId.length}/13 · เบอร์มือถือ 10 หลัก หรือเลขบัตร/เลขภาษี 13 หลักที่ถูกต้อง`}>
        <input id="promptpayId" name="promptpayId" type="text" inputMode="numeric" pattern="[0-9]*" maxLength={13} value={promptpayId} aria-invalid={!!state.errors?.promptpayId} onChange={(event) => setPromptpayId(event.target.value.replace(/\D/g, "").slice(0, 13))} className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={shop.type === "food" ? "ยกเลิกออเดอร์ได้ก่อนเวลารับ (ชม.)" : shop.type === "event" ? "ยกเลิกการจองโต๊ะได้ก่อนเริ่มงาน (ชม.)" : "เลื่อน/ยกเลิกนัดได้ก่อนเวลานัด (ชม.)"} name="cancelBeforeHours" error={state.errors?.cancelBeforeHours}>
          <input id="cancelBeforeHours" name="cancelBeforeHours" type="number" min={0} max={168} defaultValue={shop.cancel_before_hours} className={inputClass} />
        </Field>
        <Field label="เวลาให้โอนมัดจำ/ชำระก่อน (นาที)" name="holdMinutes" error={state.errors?.holdMinutes} hint={shop.type === "event" ? "เกินเวลานี้ระบบปล่อยโต๊ะคืน" : "เกินเวลานี้ระบบปล่อยคิวคืน"}>
          <input id="holdMinutes" name="holdMinutes" type="number" min={5} max={120} defaultValue={shop.hold_minutes} className={inputClass} />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {shop.type === "food" || shop.type === "event" ? (
          <input type="hidden" name="slotStepMin" value={shop.slot_step_min} />
        ) : (
          <Field label="รอบเวลาให้จอง (นาที)" name="slotStepMin" error={state.errors?.slotStepMin} hint="นับจากเวลาเปิดร้าน">
            <Select id="slotStepMin" name="slotStepMin" defaultValue={shop.slot_step_min}>
              {[5, 10, 15, 20, 30, 60].map((n) => (
                <option key={n} value={n}>
                  ทุก {n} นาที
                </option>
              ))}
            </Select>
          </Field>
        )}
        {shop.type === "food" || shop.type === "event" ? (
          <input type="hidden" name="bookingLeadMin" value={shop.booking_lead_min} />
        ) : (
          <Field label="ต้องจองล่วงหน้าอย่างน้อย (นาที)" name="bookingLeadMin" error={state.errors?.bookingLeadMin}>
            <input id="bookingLeadMin" name="bookingLeadMin" type="number" min={0} max={1440} defaultValue={shop.booking_lead_min} className={inputClass} />
          </Field>
        )}
        {shop.type === "event" ? (
          <input type="hidden" name="bookingDaysAhead" value={shop.booking_days_ahead} />
        ) : (
          <Field label={shop.type === "food" ? "สั่งล่วงหน้าได้ไกลสุด (วัน)" : "จองล่วงหน้าได้ไกลสุด (วัน)"} name="bookingDaysAhead" error={state.errors?.bookingDaysAhead}>
            <input id="bookingDaysAhead" name="bookingDaysAhead" type="number" min={1} max={180} defaultValue={shop.booking_days_ahead} className={inputClass} />
          </Field>
        )}
        <Field label={shop.type === "food" ? "ออเดอร์ค้างได้ต่อลูกค้า" : shop.type === "event" ? "จองโต๊ะงานที่ยังไม่เริ่มได้ต่อลูกค้า" : "นัดล่วงหน้าได้ต่อลูกค้า"} name="maxActivePerCustomer" error={state.errors?.maxActivePerCustomer} hint="กันคนจองกั๊กคิว">
          <input id="maxActivePerCustomer" name="maxActivePerCustomer" type="number" min={1} max={50} defaultValue={shop.max_active_per_customer} className={inputClass} />
        </Field>
      </div>
      <div className="grid gap-1 rounded-xl bg-zinc-50 p-3">
        <Check
          name="depositsEnabled"
          label={shop.type === "food" ? "รับออเดอร์เมื่อชำระเต็มจำนวนผ่าน QR" : shop.type === "event" ? "เก็บมัดจำจองโต๊ะผ่าน QR ร้าน" : "เก็บมัดจำและให้ลูกค้าชำระผ่าน QR ร้าน"}
          defaultChecked={shop.deposits_enabled}
        />
        <p className="text-xs text-zinc-500">{shop.type === "food" ? "ตั้งค่าพร้อมเพย์หรืออัปโหลด QR ด้านบนก่อนเปิดรับออเดอร์ · ลูกค้าต้องชำระเต็มจำนวนและร้านตรวจสลิปก่อนส่งเข้าครัว · ปิดตัวเลือกนี้แล้วลูกค้าจะสั่งผ่านระบบไม่ได้" : "ตั้งค่าพร้อมเพย์หรืออัปโหลด QR รับเงินด้านบนก่อนเปิดใช้ · ร้านตรวจสลิปและยืนยันยอดเอง · ยกเลิกทันเวลาระบบจะขึ้นรายการรอคืนเงินในหน้าการชำระเงิน"}</p>
      </div>
      <Footer state={state} />
    </form>
  );
}

export function ShopPaymentQrForm({ slug, qrUrl }: { slug: string; qrUrl: string | null }) {
  const [state, action] = useForm(uploadShopPaymentQr);
  const [removeState, removeAction] = useForm(removeShopPaymentQr);
  return (
    <section className={card}>
      <div>
        <h2 className="font-semibold">QR รับเงินของร้าน</h2>
        <p className="text-sm leading-6 text-zinc-600">อัปโหลด QR รับเงินแบบไม่ระบุยอดจากแอปธนาคาร ลูกค้าจะกรอกยอดตามรายการ · JPG, PNG หรือ WebP ไม่เกิน 1 MB</p>
      </div>
      {qrUrl && <Image src={qrUrl} alt="QR รับเงินของร้าน" width={280} height={280} unoptimized className="size-56 rounded-xl border border-zinc-200 bg-white object-contain p-2" />}
      <form action={action} className="grid gap-3">
        <input type="hidden" name="slug" value={slug} />
        <Field label={qrUrl ? "เลือกรูป QR ใหม่เพื่อแทนที่" : "เลือกรูป QR จากธนาคาร"} name="paymentQr" error={state.errors?.paymentQr}>
          <input id="paymentQr" name="paymentQr" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:font-medium" />
        </Field>
        <Footer state={state} label="บันทึก QR รับเงิน" />
      </form>
      {qrUrl && <form action={removeAction} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="slug" value={slug} />
        <ConfirmButton title="เอา QR รับเงินออก?" description="ลูกค้าจะชำระเงินออนไลน์ไม่ได้จนกว่าจะตั้ง QR หรือพร้อมเพย์ใหม่" confirmLabel="เอา QR ออก" className="min-h-11 rounded-xl border border-red-200 px-4 text-base font-semibold text-red-700 disabled:opacity-50">เอา QR ออก</ConfirmButton>
        <FormMessage state={removeState} />
      </form>}
      <p className="text-xs text-zinc-500">รูป QR นี้จะแสดงให้ลูกค้าเห็นเพื่อโอนเงิน การอ่าน QR/OCR ไม่ยืนยันว่าเงินเข้าบัญชี ร้านต้องตรวจรายการในแอปธนาคารก่อนกดยืนยัน</p>
    </section>
  );
}

export function ShopBrandForm({ slug, logoUrl, bannerUrl }: { slug: string; logoUrl: string | null; bannerUrl: string | null }) {
  const [state, action] = useForm(uploadShopLogo);
  const [removeState, removeAction] = useForm(removeShopLogo);
  const [bannerState, bannerAction] = useForm(uploadShopBanner);
  const [removeBannerState, removeBannerAction] = useForm(removeShopBanner);
  return (
    <section className={card}>
      <div>
        <h2 className="font-semibold">ข้อมูลที่ลูกค้าเห็น</h2>
        <p className="text-sm text-zinc-500">เพิ่มโลโก้และภาพปกให้หน้าร้านเป็นของคุณ · JPG, PNG หรือ WebP</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="grid content-start gap-3 rounded-xl border border-zinc-200 p-4">
          <div className="flex min-h-20 items-center gap-3">
            {logoUrl ? <Image src={logoUrl} alt="โลโก้ร้าน" width={80} height={80} unoptimized className="size-20 rounded-2xl border border-zinc-200 bg-white p-1 object-contain" /> : <div className="grid size-20 place-items-center rounded-2xl bg-zinc-100 text-sm text-zinc-500">ยังไม่มีโลโก้</div>}
            <p className="text-sm text-zinc-600">โลโก้ · ไม่เกิน 2 MB</p>
          </div>
          <form action={action} className="grid gap-3">
            <input type="hidden" name="slug" value={slug} />
            <Field label="ไฟล์โลโก้" name="logo" error={state.errors?.logo}>
              <input id="logo" name="logo" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:font-medium" />
            </Field>
            <Footer state={state} label="อัปโหลดโลโก้" />
          </form>
          {logoUrl && <form action={removeAction} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="slug" value={slug} />
            <ConfirmButton title="เอาโลโก้ร้านออก?" confirmLabel="เอาโลโก้ออก" className="min-h-11 rounded-xl border border-red-200 px-4 text-base font-semibold text-red-700 disabled:opacity-50">เอาโลโก้ออก</ConfirmButton>
            <FormMessage state={removeState} />
          </form>}
        </div>
        <div className="grid content-start gap-3 rounded-xl border border-zinc-200 p-4">
          {bannerUrl ? <Image src={bannerUrl} alt="ภาพปกร้าน" width={640} height={160} unoptimized className="h-28 w-full rounded-xl object-cover" /> : <div className="grid h-28 place-items-center rounded-xl bg-zinc-100 text-sm text-zinc-500">ยังไม่มีภาพปกร้าน</div>}
          <p className="text-sm text-zinc-600">ภาพปกแนวนอน · ไม่เกิน 1 MB</p>
          <form action={bannerAction} className="grid gap-3">
            <input type="hidden" name="slug" value={slug} />
            <Field label="ไฟล์ภาพปก" name="banner" error={bannerState.errors?.banner}>
              <input id="banner" name="banner" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:font-medium" />
            </Field>
            <Footer state={bannerState} label="อัปโหลดภาพปก" />
          </form>
          {bannerUrl && <form action={removeBannerAction} className="flex flex-wrap items-center gap-3">
            <input type="hidden" name="slug" value={slug} />
            <ConfirmButton title="เอาภาพปกร้านออก?" confirmLabel="เอาภาพปกออก" className="min-h-11 rounded-xl border border-red-200 px-4 text-base font-semibold text-red-700 disabled:opacity-50">เอาภาพปกออก</ConfirmButton>
            <FormMessage state={removeBannerState} />
          </form>}
        </div>
      </div>
    </section>
  );
}

export function LiffSettingsForm({ slug, shop }: { slug: string; shop: { liff_id: string | null; liff_channel_id: string | null } }) {
  const [state, action] = useForm(updateLiffSettings);
  return (
    <form action={action} className={card}>
      <input type="hidden" name="slug" value={slug} />
      <div>
        <h2 className="font-semibold">LINE Login สำหรับลูกค้า</h2>
        <p className="text-sm text-zinc-500">ใช้ LIFF สำหรับลูกค้าที่เข้าจาก LINE ลูกค้าที่เข้าเว็บเบราว์เซอร์ยังจองได้ด้วย guest และเชื่อมประวัติด้วยเบอร์ OTP</p>
      </div>
      <Field label="LIFF ID" name="liffId" error={state.errors?.liffId}>
        <input id="liffId" name="liffId" defaultValue={shop.liff_id ?? ""} required className={inputClass} />
      </Field>
      <Field label="LINE Login channel ID" name="liffChannelId" error={state.errors?.liffChannelId}>
        <input id="liffChannelId" name="liffChannelId" inputMode="numeric" defaultValue={shop.liff_channel_id ?? ""} readOnly={Boolean(shop.liff_channel_id)} required className={inputClass} />
      </Field>
      <Footer state={state} />
    </form>
  );
}

export function HoursForm({ slug, shopType, hours }: { slug: string; shopType: ShopType; hours: { weekday: number; opens: string; closes: string; is_24_hours: boolean }[] }) {
  const [state, action] = useForm(updateOpeningHours);
  const [allDay, setAllDay] = useState(() => new Set(hours.filter((h) => h.is_24_hours).map((h) => h.weekday)));
  return (
    <form action={action} className={card}>
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-2">
        {WEEKDAYS.map((label, d) => {
          const h = hours.find((x) => x.weekday === d);
          const error = state.errors?.[`day-${d}`];
          return (
            <div key={d} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 border-b border-zinc-100 pb-2 sm:grid-cols-[140px_1fr_1fr]">
              <Check name={`open-${d}`} label={label} defaultChecked={!!h} />
              <div className="col-span-2 grid gap-2 sm:col-span-2">
                {(shopType === "food" || shopType === "event") && <label className="flex min-h-10 items-center gap-2 text-sm text-zinc-700">
                  <input type="checkbox" name={`is-24-hours-${d}`} defaultChecked={h?.is_24_hours ?? false} onChange={(event) => setAllDay((days) => {
                    const next = new Set(days);
                    if (event.target.checked) next.add(d);
                    else next.delete(d);
                    return next;
                  })} className="size-5 accent-indigo-600" />
                  เปิด 24 ชั่วโมง
                </label>}
                <div className="grid grid-cols-2 gap-2">
                  <input aria-label={`${label} เปิด`} type="time" name={`opens-${d}`} defaultValue={h?.opens.slice(0, 5) ?? "10:00"} disabled={allDay.has(d)} className={inputClass} />
                  <input aria-label={`${label} ปิด`} type="time" name={`closes-${d}`} defaultValue={h?.closes.slice(0, 5) ?? "19:00"} disabled={allDay.has(d)} className={inputClass} />
                </div>
              </div>
              {error && <p className="col-span-full text-xs font-medium text-red-600">{error}</p>}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-zinc-500">ไม่ติ๊ก = วันหยุด{shopType === "food" || shopType === "event" ? " · เวลาปิดก่อนเวลาเปิดหมายถึงปิดวันถัดไป" : ""}</p>
      <Footer state={state} />
    </form>
  );
}

export function StaffForm({ slug, shopType, staff, ownerProfile = false }: { slug: string; shopType: ShopType; staff?: { id: string; name: string; title: string | null; active: boolean }; ownerProfile?: boolean }) {
  const [state, action] = useForm(saveStaff);
  const labels = appointmentLabels(shopType);
  return (
    <form action={action} className={card}>
      <input type="hidden" name="slug" value={slug} />
      {staff && <input type="hidden" name="id" value={staff.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`ชื่อ${labels.staff}`} name="name" error={state.errors?.name}>
          <input name="name" defaultValue={staff?.name} required className={inputClass} />
        </Field>
        {ownerProfile ? (
          <div className="grid content-start gap-1">
            <input type="hidden" name="title" value="เจ้าของร้าน · ช่าง" />
            <span className="text-base font-medium text-zinc-800">บทบาท</span>
            <p className="text-base text-zinc-600">เจ้าของร้าน · {labels.staff}</p>
          </div>
        ) : (
          <Field label="ความถนัด" name="title" error={state.errors?.title}>
            <input name="title" defaultValue={staff?.title ?? ""} placeholder="เช่น ถนัดทำสี" className={inputClass} />
          </Field>
        )}
      </div>
      <Check name="active" label="รับคิว" defaultChecked={staff?.active ?? true} />
      <Footer state={state} label={staff ? "บันทึก" : `เพิ่ม${labels.staff}`} />
    </form>
  );
}

export function ServiceForm({
  slug,
  shopType,
  allStaff,
  service,
}: {
  slug: string;
  shopType: ShopType;
  allStaff: { id: string; name: string }[];
  service?: {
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
}) {
  const [state, action] = useForm(saveService);
  const labels = appointmentLabels(shopType);
  return (
    <form action={action} className={card}>
      <input type="hidden" name="slug" value={slug} />
      {service && <input type="hidden" name="id" value={service.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`ชื่อ${labels.service}`} name="name" error={state.errors?.name}>
          <input name="name" defaultValue={service?.name} required className={inputClass} />
        </Field>
        <Field label="หมวดบริการ (ไม่บังคับ)" name="category" error={state.errors?.category} hint={shopType === "clinic" ? "เช่น ความงาม ทันตกรรม หรือกายภาพ" : "เช่น ตัดผม ทำสี หรือทรีตเมนต์"}>
          <input name="category" defaultValue={service?.category ?? ""} maxLength={60} className={inputClass} />
        </Field>
        <Field label="ระยะเวลา (นาที)" name="durationMin" error={state.errors?.durationMin}>
          <input name="durationMin" type="number" min={5} max={600} step={5} defaultValue={service?.duration_min ?? 60} className={inputClass} />
        </Field>
        <Field label="ราคา (บาท)" name="price" error={state.errors?.price}>
          <input name="price" type="number" min={0} step="0.01" defaultValue={service ? baht(service.price_satang) : ""} required className={inputClass} />
        </Field>
        <Field label="มัดจำ (บาท)" name="deposit" error={state.errors?.deposit} hint="0 = ไม่เก็บมัดจำ">
          <input name="deposit" type="number" min={0} step="0.01" defaultValue={service ? baht(service.deposit_satang) : "0"} className={inputClass} />
        </Field>
      </div>
      <Field label="รายละเอียด" name="description" error={state.errors?.description}>
        <textarea name="description" rows={2} defaultValue={service?.description ?? ""} className={inputClass} />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-base font-medium text-zinc-700">{labels.staff}ที่ทำ{labels.service}นี้ได้</legend>
        <div className="flex flex-wrap gap-3">
          {allStaff.map((s) => (
            <label key={s.id} className="flex min-h-11 items-center gap-3 text-base">
              <input type="checkbox" name="staffIds" value={s.id} defaultChecked={service ? service.staffIds.includes(s.id) : true} className="size-5 accent-indigo-600" />
              {s.name}
            </label>
          ))}
          {!allStaff.length && <span className="text-base text-zinc-500">ยังไม่มี{labels.staff} เพิ่มที่หน้า{labels.staff}ก่อน</span>}
        </div>
      </fieldset>
      <Check name="active" label="เปิดให้จอง" defaultChecked={service?.active ?? true} />
      {shopType !== "clinic" && <Check name="acceptsReferencePhoto" label="ลูกค้าแนบรูปทรงผมหรือภาพอ้างอิงได้" defaultChecked={service?.accepts_reference_photo ?? false} />}
      <Footer state={state} label={service ? "บันทึก" : "เพิ่มบริการ"} />
    </form>
  );
}

export function MenuForm({
  slug,
  item,
}: {
  slug: string;
  item?: { id: string; name: string; description: string | null; price_satang: number; active: boolean; sold_out: boolean };
}) {
  const [state, action] = useForm(saveMenuItem);
  return (
    <form action={action} className={card}>
      <input type="hidden" name="slug" value={slug} />
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="ชื่อเมนู" name="name" error={state.errors?.name}>
          <input name="name" defaultValue={item?.name} required className={inputClass} />
        </Field>
        <Field label="ราคา (บาท)" name="price" error={state.errors?.price}>
          <input name="price" type="number" min={0} step="0.01" defaultValue={item ? baht(item.price_satang) : ""} required className={inputClass} />
        </Field>
      </div>
      <Field label="รายละเอียด" name="description" error={state.errors?.description}>
        <textarea name="description" rows={2} defaultValue={item?.description ?? ""} className={inputClass} />
      </Field>
      <div className="flex flex-wrap gap-4">
        <Check name="active" label="แสดงในเมนู" defaultChecked={item?.active ?? true} />
        <Check name="soldOut" label="หมดวันนี้" defaultChecked={item?.sold_out ?? false} />
      </div>
      <Footer state={state} label={item ? "บันทึก" : "เพิ่มเมนู"} />
    </form>
  );
}

export function ItemPhotoForm({ slug, kind, id, photoUrl }: { slug: string; kind: "service" | "menu"; id: string; photoUrl: string | null }) {
  const [state, action] = useForm(uploadItemPhoto);
  const [removeState, removeAction] = useForm(removeItemPhoto);
  return (
    <div className="flex flex-wrap items-start gap-4 rounded-xl border border-zinc-200 p-4">
      {photoUrl ? <Image src={photoUrl} alt="รูปที่ลูกค้าเห็น" width={96} height={96} unoptimized className="size-24 shrink-0 rounded-xl object-cover" /> : <div className="grid size-24 shrink-0 place-items-center rounded-xl bg-zinc-100 text-center text-sm text-zinc-500">ยังไม่มีรูป</div>}
      <div className="grid min-w-0 flex-1 gap-3">
        <form action={action} className="grid gap-3">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <Field label="รูปที่ลูกค้าเห็น · JPG, PNG หรือ WebP ไม่เกิน 1 MB" name="photo" error={state.errors?.photo}>
            <input id={`photo-${id}`} name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:font-medium" />
          </Field>
          <Footer state={state} label="อัปโหลดรูป" />
        </form>
        {photoUrl && <form action={removeAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <ConfirmButton title="เอารูปเมนูนี้ออก?" confirmLabel="เอารูปออก" className="min-h-11 rounded-xl border border-red-200 px-4 text-base font-semibold text-red-700 disabled:opacity-50">เอารูปออก</ConfirmButton>
          <FormMessage state={removeState} />
        </form>}
      </div>
    </div>
  );
}

export function PickupForm({ slug, settings }: { slug: string; settings: { interval_min: number; capacity: number; lead_min: number } }) {
  const [state, action] = useForm(updatePickup);
  return (
    <form action={action} className={card}>
      <input type="hidden" name="slug" value={slug} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="ช่วงเวลารับ ทุก (นาที)" name="intervalMin" error={state.errors?.intervalMin}>
          <input name="intervalMin" type="number" min={5} max={120} defaultValue={settings.interval_min} className={inputClass} />
        </Field>
        <Field label="รับได้ต่อช่วง (ออเดอร์)" name="capacity" error={state.errors?.capacity}>
          <input name="capacity" type="number" min={1} max={500} defaultValue={settings.capacity} className={inputClass} />
        </Field>
        <Field label="สั่งล่วงหน้าอย่างน้อย (นาที)" name="leadMin" error={state.errors?.leadMin}>
          <input name="leadMin" type="number" min={0} max={1440} defaultValue={settings.lead_min} className={inputClass} />
        </Field>
      </div>
      <Footer state={state} />
    </form>
  );
}
