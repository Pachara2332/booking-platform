"use server";

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getShopAccess } from "@/lib/auth";
import { canManageShop, isAppointmentShop } from "@/lib/shop-access";
import { dbErrorMessage, type ActionState } from "@/lib/action";
import {
  cancelPolicySchema,
  fieldErrors,
  liffSettingsSchema,
  menuItemSchema,
  openingHoursSchema,
  pickupSchema,
  serviceSchema,
  shopInfoSchema,
  staffSchema,
} from "@/lib/validation";
import { validateShopImage } from "@/lib/shop-image";
import { appointmentLabels } from "@/lib/format";

const idSchema = z.string().uuid().optional().or(z.literal("").transform(() => undefined));
const ownerStaffTitle = "เจ้าของร้าน · ช่าง";

async function owner(formData: FormData) {
  const access = await getShopAccess(String(formData.get("slug") ?? ""));
  if (!canManageShop(access.role)) return { denied: { message: "ไม่มีสิทธิ์จัดการร้านนี้" } as ActionState, access };
  return { denied: null, access };
}

function done(slug: string, message = "บันทึกแล้ว"): ActionState {
  revalidatePath(`/dashboard/${slug}`, "layout");
  return { ok: true, message };
}

function fields(formData: FormData) {
  return Object.fromEntries(formData) as Record<string, FormDataEntryValue>;
}

export async function updateShopLocation(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const parsed = z.object({
    contactName: z.string().trim().max(100).transform((value) => value || null),
    latitude: z.string().trim(),
    longitude: z.string().trim(),
  }).safeParse(fields(formData));
  if (!parsed.success) return { message: "ข้อมูลตำแหน่งร้านไม่ถูกต้อง" };
  const { latitude, longitude, contactName } = parsed.data;
  const lat = latitude === "" ? null : Number(latitude);
  const lng = longitude === "" ? null : Number(longitude);
  if ((lat === null) !== (lng === null) || (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) || (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180))) return { message: "กรุณาเลือกตำแหน่งร้านบนแผนที่" };
  const { error } = await access.supabase.from("shops").update({ contact_name: contactName, latitude: lat, longitude: lng }).eq("id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/s/${access.shop.slug}`);
  return done(access.shop.slug, "บันทึกตำแหน่งร้านแล้ว");
}

export async function updateShopInfo(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const parsed = shopInfoSchema.safeParse(fields(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (parsed.data.depositsEnabled && !parsed.data.promptpayId && !access.shop.payment_qr_path) {
    return { errors: { promptpayId: "กรอกพร้อมเพย์หรืออัปโหลด QR รับเงินก่อนเปิดรับชำระ" } };
  }
  const { error } = await access.supabase
    .from("shops")
    .update({
      name: parsed.data.name,
      address: parsed.data.address,
      phone: parsed.data.phone,
      promptpay_id: parsed.data.promptpayId,
      cancel_before_hours: parsed.data.cancelBeforeHours,
      hold_minutes: parsed.data.holdMinutes,
      slot_step_min: parsed.data.slotStepMin,
      booking_lead_min: parsed.data.bookingLeadMin,
      booking_days_ahead: parsed.data.bookingDaysAhead,
      max_active_per_customer: parsed.data.maxActivePerCustomer,
      deposits_enabled: parsed.data.depositsEnabled,
    })
    .eq("id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/s/${access.shop.slug}`);
  return done(access.shop.slug);
}

export async function updateCancelPolicy(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const parsed = cancelPolicySchema.safeParse(fields(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { error } = await access.supabase.from("shops").update({ cancel_policy: parsed.data.cancelPolicy }).eq("id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  revalidatePath(`/s/${access.shop.slug}`, "layout");
  return done(access.shop.slug, "บันทึกนโยบายแล้ว");
}

const logoTypes = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

export async function uploadShopLogo(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const checked = await validateShopImage(formData.get("logo"), "logo");
  if (checked.error) return { errors: { logo: checked.error } };
  const file = checked.file;
  if (!file) return { errors: { logo: "เลือกรูปโลโก้ก่อน" } };
  const ext = logoTypes[file.type as keyof typeof logoTypes];
  const path = `${access.shop.id}/${randomUUID()}.${ext}`;
  const storage = access.supabase.storage.from("shop-logos");
  const { error: uploadError } = await storage.upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (uploadError) return { message: "อัปโหลดโลโก้ไม่สำเร็จ" };
  const { error } = await access.supabase.from("shops").update({ logo_path: path }).eq("id", access.shop.id);
  if (error) {
    await storage.remove([path]);
    return { message: dbErrorMessage(error) };
  }
  if (access.shop.logo_path) await storage.remove([access.shop.logo_path]);
  revalidatePath(`/dashboard/${access.shop.slug}`, "layout");
  revalidatePath(`/s/${access.shop.slug}`);
  return { ok: true, message: "อัปเดตโลโก้แล้ว" };
}

export async function uploadShopBanner(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const checked = await validateShopImage(formData.get("banner"), "banner");
  if (checked.error) return { errors: { banner: checked.error } };
  const file = checked.file;
  if (!file) return { errors: { banner: "เลือกภาพปกร้านก่อน" } };
  const ext = logoTypes[file.type as keyof typeof logoTypes];
  const path = `${access.shop.id}/${randomUUID()}.${ext}`;
  const storage = access.supabase.storage.from("shop-banners");
  const { error: uploadError } = await storage.upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (uploadError) return { message: "อัปโหลดภาพปกร้านไม่สำเร็จ" };
  const { error } = await access.supabase.from("shops").update({ banner_path: path }).eq("id", access.shop.id);
  if (error) {
    await storage.remove([path]);
    return { message: dbErrorMessage(error) };
  }
  if (access.shop.banner_path) await storage.remove([access.shop.banner_path]);
  revalidatePath(`/dashboard/${access.shop.slug}`, "layout");
  revalidatePath(`/s/${access.shop.slug}`);
  return { ok: true, message: "อัปเดตภาพปกร้านแล้ว" };
}

export async function removeShopLogo(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const { error } = await access.supabase.from("shops").update({ logo_path: null }).eq("id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  const { error: removeError } = access.shop.logo_path
    ? await access.supabase.storage.from("shop-logos").remove([access.shop.logo_path])
    : { error: null };
  revalidatePath(`/dashboard/${access.shop.slug}`, "layout");
  revalidatePath(`/s/${access.shop.slug}`);
  return { ok: true, message: removeError ? "ปิดการแสดงโลโก้แล้ว แต่ไฟล์เก่ายังลบไม่สำเร็จ" : "ลบโลโก้แล้ว" };
}

export async function removeShopBanner(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const { error } = await access.supabase.from("shops").update({ banner_path: null }).eq("id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  const { error: removeError } = access.shop.banner_path
    ? await access.supabase.storage.from("shop-banners").remove([access.shop.banner_path])
    : { error: null };
  revalidatePath(`/dashboard/${access.shop.slug}`, "layout");
  revalidatePath(`/s/${access.shop.slug}`);
  return { ok: true, message: removeError ? "ปิดการแสดงภาพปกแล้ว แต่ไฟล์เก่ายังลบไม่สำเร็จ" : "ลบภาพปกร้านแล้ว" };
}

export async function uploadShopPaymentQr(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const checked = await validateShopImage(formData.get("paymentQr"), "paymentQr");
  if (checked.error) return { errors: { paymentQr: checked.error } };
  const file = checked.file;
  if (!file) return { errors: { paymentQr: "เลือกรูป QR รับเงินก่อน" } };
  const ext = logoTypes[file.type as keyof typeof logoTypes];
  const path = `${access.shop.id}/${randomUUID()}.${ext}`;
  const storage = access.supabase.storage.from("shop-payment-qrs");
  const { error: uploadError } = await storage.upload(path, file, { contentType: file.type, cacheControl: "3600", upsert: false });
  if (uploadError) return { message: "อัปโหลด QR รับเงินไม่สำเร็จ" };
  const { error } = await access.supabase.from("shops").update({ payment_qr_path: path }).eq("id", access.shop.id);
  if (error) {
    await storage.remove([path]);
    return { message: dbErrorMessage(error) };
  }
  if (access.shop.payment_qr_path) await storage.remove([access.shop.payment_qr_path]);
  revalidatePath(`/dashboard/${access.shop.slug}`, "layout");
  revalidatePath(`/s/${access.shop.slug}`);
  return { ok: true, message: "อัปเดต QR รับเงินแล้ว" };
}

export async function removeShopPaymentQr(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  if (access.shop.deposits_enabled && !access.shop.promptpay_id) return { message: "เพิ่มพร้อมเพย์หรือปิดรับชำระก่อนเอา QR นี้ออก" };
  const { error } = await access.supabase.from("shops").update({ payment_qr_path: null }).eq("id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  const { error: removeError } = access.shop.payment_qr_path
    ? await access.supabase.storage.from("shop-payment-qrs").remove([access.shop.payment_qr_path])
    : { error: null };
  revalidatePath(`/dashboard/${access.shop.slug}`, "layout");
  revalidatePath(`/s/${access.shop.slug}`);
  return { ok: true, message: removeError ? "ปิดการแสดง QR แล้ว แต่ไฟล์เก่ายังลบไม่สำเร็จ" : "เอา QR รับเงินออกแล้ว" };
}

export async function updateLiffSettings(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const parsed = liffSettingsSchema.safeParse(fields(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  if (access.shop.liff_channel_id && access.shop.liff_channel_id !== parsed.data.liffChannelId) {
    return { errors: { liffChannelId: "เปลี่ยน LINE Login channel ID หลังเริ่มใช้งานไม่ได้" } };
  }
  const { error } = await access.supabase
    .from("shops")
    .update({ liff_id: parsed.data.liffId, liff_channel_id: parsed.data.liffChannelId })
    .eq("id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug);
}

export async function updateOpeningHours(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    weekday: d,
    open: formData.get(`open-${d}`) === "on",
    opens: formData.get(`is-24-hours-${d}`) === "on" ? "00:00" : String(formData.get(`opens-${d}`) ?? ""),
    closes: formData.get(`is-24-hours-${d}`) === "on" ? "00:00" : String(formData.get(`closes-${d}`) ?? ""),
    allDay: formData.get(`is-24-hours-${d}`) === "on",
  }));
  const parsed = openingHoursSchema.safeParse(days);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[`day-${String(issue.path[0])}`] = issue.message;
    return { errors };
  }
  if (isAppointmentShop(access.shop.type) && parsed.data.some((d) => d.open && (d.allDay || d.closes < d.opens))) {
    return { message: "เวลาเปิดข้ามคืนรองรับเฉพาะร้านอาหารและร้านจองโต๊ะในขณะนี้" };
  }
  const open = parsed.data.filter((d) => d.open).map(({ weekday, opens, closes, allDay }) => ({ weekday, opens, closes, is_24_hours: allDay }));
  const { error } = await access.supabase.rpc("set_opening_hours", { p_shop: access.shop.id, p_days: open });
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug);
}

export async function saveStaff(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = idSchema.safeParse(formData.get("id") ?? undefined);
  const parsed = staffSchema.safeParse(fields(formData));
  if (!id.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const labels = appointmentLabels(access.shop.type);
  const row = { name: parsed.data.name, title: parsed.data.title, active: parsed.data.active };
  if (id.data) {
    const { data: existing, error: existingError } = await access.supabase
      .from("staff")
      .select("title")
      .eq("id", id.data)
      .eq("shop_id", access.shop.id)
      .maybeSingle<{ title: string | null }>();
    if (existingError) return { message: dbErrorMessage(existingError) };
    if (existing?.title === ownerStaffTitle) row.title = ownerStaffTitle;
    else if (parsed.data.title === ownerStaffTitle) return { errors: { title: `บทบาทนี้สงวนไว้สำหรับโปรไฟล์${labels.staff}ของเจ้าของร้าน` } };
  } else if (parsed.data.title === ownerStaffTitle) {
    return { errors: { title: `บทบาทนี้สงวนไว้สำหรับโปรไฟล์${labels.staff}ของเจ้าของร้าน` } };
  }
  const { error } = id.data
    ? await access.supabase.from("staff").update(row).eq("id", id.data).eq("shop_id", access.shop.id)
    : await access.supabase.from("staff").insert({ ...row, shop_id: access.shop.id });
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug, id.data ? "บันทึกแล้ว" : `เพิ่ม${labels.staff}แล้ว`);
}

export async function saveOwnerBarberServices(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const labels = appointmentLabels(access.shop.type);
  if (!isAppointmentShop(access.shop.type)) return { message: "ร้านประเภทนี้ไม่สามารถสร้างโปรไฟล์ผู้ให้บริการได้" };
  const staffId = idSchema.safeParse(formData.get("staffId") ?? undefined);
  if (!staffId.success) return { message: "ข้อมูลโปรไฟล์ไม่ถูกต้อง" };
  if (!staffId.data) {
    const parsedStaff = staffSchema.safeParse({ name: formData.get("name"), title: ownerStaffTitle, active: true });
    if (!parsedStaff.success) return { errors: fieldErrors(parsedStaff.error) };
  }
  const serviceIds = z.array(z.string().uuid()).safeParse(formData.getAll("serviceId"));
  if (!serviceIds.success || (!staffId.data && serviceIds.data.length === 0)) return { message: `เลือก${labels.service}ที่คุณรับทำอย่างน้อยหนึ่งรายการ` };
  const uniqueServiceIds = [...new Set(serviceIds.data)];
  if (uniqueServiceIds.length !== serviceIds.data.length) return { message: "มีบริการที่เลือกซ้ำ กรุณาลองใหม่" };
  if (staffId.data) {
    const { data: profile, error: profileError } = await access.supabase.from("staff").select("id, title").eq("id", staffId.data).eq("shop_id", access.shop.id).maybeSingle<{ id: string; title: string | null }>();
    if (profileError) return { message: dbErrorMessage(profileError) };
    if (profile?.title !== ownerStaffTitle) return { message: `ไม่พบโปรไฟล์${labels.staff}ของเจ้าของร้าน` };
  } else {
    const { data: existing, error: existingError } = await access.supabase
      .from("staff")
      .select("id")
      .eq("shop_id", access.shop.id)
      .eq("title", ownerStaffTitle)
      .limit(1);
    if (existingError) return { message: dbErrorMessage(existingError) };
    if (existing?.length) return { message: `ร้านมีโปรไฟล์${labels.staff}แล้ว ใช้หรือแก้ไขโปรไฟล์เดิมเพื่อป้องกันรายชื่อซ้ำ` };
  }
  if (uniqueServiceIds.length) {
    const { data: services, error: servicesError } = await access.supabase
      .from("services")
      .select("id")
      .eq("shop_id", access.shop.id)
      .eq("active", true)
      .in("id", uniqueServiceIds);
    if (servicesError) return { message: dbErrorMessage(servicesError) };
    if (services?.length !== uniqueServiceIds.length) return { message: "บริการบางรายการปิดรับจองหรือไม่อยู่ในร้านนี้ กรุณาโหลดหน้าใหม่" };
  }
  let targetStaffId = staffId.data;
  if (!targetStaffId) {
    const parsedStaff = staffSchema.safeParse({ name: formData.get("name"), title: ownerStaffTitle, active: true });
    if (!parsedStaff.success) return { errors: fieldErrors(parsedStaff.error) };
    const { data: staff, error: staffError } = await access.supabase
      .from("staff")
      .insert({ shop_id: access.shop.id, name: parsedStaff.data.name, title: ownerStaffTitle, active: true })
      .select("id")
      .single<{ id: string }>();
    if (staffError || !staff) return { message: dbErrorMessage(staffError) };
    targetStaffId = staff.id;
  }
  const { error: assignmentError } = uniqueServiceIds.length ? await access.supabase.from("staff_services").upsert(
    uniqueServiceIds.map((serviceId) => ({ shop_id: access.shop.id, staff_id: targetStaffId, service_id: serviceId })),
    { onConflict: "staff_id,service_id", ignoreDuplicates: true },
  ) : { error: null };
  if (assignmentError) {
    if (!staffId.data) {
      const { error: cleanupError } = await access.supabase.from("staff").delete().eq("id", targetStaffId).eq("shop_id", access.shop.id);
      if (cleanupError) return { message: `สร้างโปรไฟล์แล้ว แต่จับคู่${labels.service}ไม่สำเร็จ โปรดเปิดหน้า${labels.staff}เพื่อตรวจสอบ` };
    }
    return { message: dbErrorMessage(assignmentError) };
  }
  const deleteAssignments = access.supabase.from("staff_services").delete().eq("shop_id", access.shop.id).eq("staff_id", targetStaffId);
  const { error: deleteError } = uniqueServiceIds.length ? await deleteAssignments.not("service_id", "in", `(${uniqueServiceIds.join(",")})`) : await deleteAssignments;
  if (deleteError) return { message: dbErrorMessage(deleteError) };
  return done(access.shop.slug, staffId.data ? "อัปเดตบริการที่เจ้าของรับทำแล้ว" : "เพิ่มโปรไฟล์เจ้าของที่รับงานเองและจับคู่บริการแล้ว");
}

export async function saveStaffHours(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const staffId = z.string().uuid().safeParse(formData.get("staffId"));
  if (!staffId.success) return { message: `ข้อมูล${appointmentLabels(access.shop.type).staff}ไม่ถูกต้อง` };
  const days = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday,
    open: formData.get(`open-${weekday}`) === "on",
    opens: String(formData.get(`opens-${weekday}`) ?? ""),
    closes: String(formData.get(`closes-${weekday}`) ?? ""),
  }));
  const parsed = openingHoursSchema.safeParse(days);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[`day-${String(issue.path[0])}`] = issue.message;
    return { errors };
  }
  const enabled = formData.get("enabled") === "on";
  const openDays = parsed.data.filter((day) => day.open).map(({ weekday, opens, closes }) => ({ weekday, opens, closes }));
  if (enabled && !openDays.length) return { errors: { schedule: "เลือกวันทำงานอย่างน้อย 1 วัน หรือปิดการใช้ตารางเวร" } };
  const { error } = await access.supabase.rpc("set_staff_weekly_hours", {
    p_staff: staffId.data,
    p_enabled: enabled,
    p_days: openDays,
  });
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug, enabled ? "บันทึกตารางเวรแล้ว" : "กลับไปใช้เวลาเปิดร้านแล้ว");
}

export async function saveService(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = idSchema.safeParse(formData.get("id") ?? undefined);
  const parsed = serviceSchema.safeParse({ ...fields(formData), staffIds: formData.getAll("staffIds") });
  if (!id.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { error: photoSettingError } = await access.supabase.from("services").select("accepts_reference_photo").limit(1);
  if (photoSettingError && parsed.data.acceptsReferencePhoto) return { message: "ระบบยังไม่พร้อมรับรูปอ้างอิง กรุณาลองใหม่ภายหลัง" };
  const row = {
    name: parsed.data.name,
    description: parsed.data.description,
    duration_min: parsed.data.durationMin,
    price_satang: parsed.data.price,
    deposit_satang: parsed.data.deposit,
    active: parsed.data.active,
    ...(photoSettingError ? {} : { accepts_reference_photo: access.shop.type === "clinic" ? false : parsed.data.acceptsReferencePhoto }),
  };
  const saved = id.data
    ? await access.supabase.from("services").update(row).eq("id", id.data).eq("shop_id", access.shop.id).select("id").single()
    : await access.supabase.from("services").insert({ ...row, shop_id: access.shop.id }).select("id").single();
  if (saved.error) return { message: dbErrorMessage(saved.error) };
  const { error } = await access.supabase.rpc("set_service_staff", { p_service: saved.data.id, p_staff: parsed.data.staffIds });
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug, id.data ? "บันทึกแล้ว" : "เพิ่มบริการแล้ว");
}

export async function deleteService(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!id.success) return { message: "ข้อมูลบริการไม่ถูกต้อง" };
  const { data: photo } = await access.supabase.from("services").select("photo_path").eq("id", id.data).eq("shop_id", access.shop.id).maybeSingle<{ photo_path: string | null }>();
  const { error } = await access.supabase.from("services").delete().eq("id", id.data).eq("shop_id", access.shop.id);
  if (error) {
    if (error.code === "23503") {
      const archived = await access.supabase.from("services").update({ active: false }).eq("id", id.data).eq("shop_id", access.shop.id);
      if (archived.error) return { message: dbErrorMessage(archived.error) };
      return done(access.shop.slug, "นำบริการออกจากรายการจองแล้ว โดยเก็บประวัติการนัดเดิมไว้");
    }
    return { message: dbErrorMessage(error) };
  }
  if (photo?.photo_path) await access.supabase.storage.from("item-photos").remove([photo.photo_path]);
  return done(access.shop.slug, "ลบบริการแล้ว");
}

export async function saveMenuItem(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const id = idSchema.safeParse(formData.get("id") ?? undefined);
  const parsed = menuItemSchema.safeParse(fields(formData));
  if (!id.success) return { message: "ข้อมูลไม่ถูกต้อง" };
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const row = {
    name: parsed.data.name,
    description: parsed.data.description,
    price_satang: parsed.data.price,
    active: parsed.data.active,
    sold_out: parsed.data.soldOut,
  };
  const { error } = id.data
    ? await access.supabase.from("menu_items").update(row).eq("id", id.data).eq("shop_id", access.shop.id)
    : await access.supabase.from("menu_items").insert({ ...row, shop_id: access.shop.id });
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug, id.data ? "บันทึกแล้ว" : "เพิ่มเมนูแล้ว");
}

const itemPhotoTables = { service: "services", menu: "menu_items" } as const;

async function itemPhotoTarget(formData: FormData) {
  const { denied, access } = await owner(formData);
  if (denied) return { denied };
  const kind = z.enum(["service", "menu"]).safeParse(formData.get("kind"));
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!kind.success || !id.success) return { denied: { message: "ข้อมูลไม่ถูกต้อง" } };
  const table = itemPhotoTables[kind.data];
  const { data, error } = await access.supabase.from(table).select("photo_path").eq("id", id.data).eq("shop_id", access.shop.id).maybeSingle<{ photo_path: string | null }>();
  if (error || !data) return { denied: { message: "ไม่พบรายการนี้" } };
  return { access, table, id: id.data, current: data.photo_path };
}

export async function uploadItemPhoto(_: ActionState, formData: FormData): Promise<ActionState> {
  const target = await itemPhotoTarget(formData);
  if (target.denied) return target.denied;
  const { access, table, id, current } = target;
  const checked = await validateShopImage(formData.get("photo"), "itemPhoto");
  if (checked.error) return { errors: { photo: checked.error } };
  const file = checked.file;
  if (!file) return { errors: { photo: "เลือกรูปก่อน" } };
  const ext = logoTypes[file.type as keyof typeof logoTypes];
  const path = `${access.shop.id}/${randomUUID()}.${ext}`;
  const storage = access.supabase.storage.from("item-photos");
  const { error: uploadError } = await storage.upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (uploadError) return { message: "อัปโหลดรูปไม่สำเร็จ" };
  const { error } = await access.supabase.from(table).update({ photo_path: path }).eq("id", id).eq("shop_id", access.shop.id);
  if (error) {
    await storage.remove([path]);
    return { message: dbErrorMessage(error) };
  }
  if (current) await storage.remove([current]);
  revalidatePath(`/s/${access.shop.slug}`);
  return done(access.shop.slug, "อัปเดตรูปแล้ว");
}

export async function removeItemPhoto(_: ActionState, formData: FormData): Promise<ActionState> {
  const target = await itemPhotoTarget(formData);
  if (target.denied) return target.denied;
  const { access, table, id, current } = target;
  const { error } = await access.supabase.from(table).update({ photo_path: null }).eq("id", id).eq("shop_id", access.shop.id);
  if (error) return { message: dbErrorMessage(error) };
  const { error: removeError } = current ? await access.supabase.storage.from("item-photos").remove([current]) : { error: null };
  revalidatePath(`/s/${access.shop.slug}`);
  return done(access.shop.slug, removeError ? "เอารูปออกแล้ว แต่ไฟล์เก่ายังลบไม่สำเร็จ" : "เอารูปออกแล้ว");
}

export async function updatePickup(_: ActionState, formData: FormData): Promise<ActionState> {
  const { denied, access } = await owner(formData);
  if (denied) return denied;
  const parsed = pickupSchema.safeParse(fields(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { error } = await access.supabase.from("pickup_settings").upsert({
    shop_id: access.shop.id,
    interval_min: parsed.data.intervalMin,
    capacity: parsed.data.capacity,
    lead_min: parsed.data.leadMin,
  });
  if (error) return { message: dbErrorMessage(error) };
  return done(access.shop.slug);
}
