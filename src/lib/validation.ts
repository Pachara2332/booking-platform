import { z } from "zod";
import { parseBahtToSatang } from "./money";
import { loginId } from "./login-id";

const text = (max: number) => z.string().trim().min(1, "กรุณากรอก").max(max, `ยาวไม่เกิน ${max} ตัวอักษร`);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `ยาวไม่เกิน ${max} ตัวอักษร`)
    .transform((v) => (v === "" ? null : v));
const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const intIn = (min: number, max: number) =>
  z.coerce.number({ message: "ต้องเป็นตัวเลข" }).int("ต้องเป็นจำนวนเต็ม").min(min, `ต่ำสุด ${min}`).max(max, `สูงสุด ${max}`);
const baht = z
  .string()
  .trim()
  .refine((value) => {
    const satang = parseBahtToSatang(value);
    return satang !== null && satang <= 100_000_000;
  }, "กรอกจำนวนเงินไม่เกิน 2 ตำแหน่งทศนิยมและไม่เกิน 1,000,000 บาท")
  .transform((value) => parseBahtToSatang(value)!);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "รูปแบบเวลาไม่ถูกต้อง");

function isValidThaiId(value: string) {
  const sum = [...value.slice(0, 12)].reduce((total, digit, index) => total + Number(digit) * (13 - index), 0);
  return (11 - sum % 11) % 10 === Number(value[12]);
}

export const loginSchema = z.object({
  email: loginId("กรอกชื่อผู้ใช้หรืออีเมลให้ถูกต้อง"),
  password: z.string().min(1, "กรอกรหัสผ่าน").max(72),
});

export const createShopSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, "ใช้ a-z 0-9 และ - ยาว 3–40 ตัว ไม่ขึ้นต้น/ลงท้ายด้วย -"),
  type: z.enum(["salon", "barber", "clinic", "food", "event"], { message: "เลือกประเภทร้าน" }),
  name: text(100),
  ownerEmail: loginId("ชื่อผู้ใช้ a-z 0-9 . _ - ยาว 3–32 ตัว หรือใส่อีเมล"),
});

export const shopInfoSchema = z.object({
  name: text(100),
  address: optionalText(300),
  phone: z.string().trim().max(30).refine((v) => v === "" || (/^\+?[0-9][0-9 ().-]*$/.test(v) && (v.match(/\d/g)?.length ?? 0) >= 6 && (v.match(/\d/g)?.length ?? 0) <= 15), "เบอร์โทรร้านไม่ถูกต้อง").transform((v) => (v === "" ? null : v)),
  promptpayId: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s-]/g, ""))
    .refine((v) => v === "" || /^0[689]\d{8}$/.test(v) || (/^\d{13}$/.test(v) && isValidThaiId(v)), "พร้อมเพย์ต้องเป็นเบอร์มือถือไทย 10 หลัก หรือเลขบัตร/ภาษี 13 หลักที่ถูกต้อง")
    .transform((v) => (v === "" ? null : v)),
  cancelBeforeHours: intIn(0, 168),
  holdMinutes: intIn(5, 120),
  slotStepMin: z.coerce.number().pipe(z.union([5, 10, 15, 20, 30, 60].map((n) => z.literal(n)) as [z.ZodLiteral<number>, z.ZodLiteral<number>, ...z.ZodLiteral<number>[]], { message: "เลือกรอบเวลา" })),
  bookingLeadMin: intIn(0, 1440),
  bookingDaysAhead: intIn(1, 180),
  maxActivePerCustomer: intIn(1, 50),
  depositsEnabled: checkbox,
});

export const CANCEL_POLICY_MAX = 500;

export const cancelPolicySchema = z.object({
  cancelPolicy: z
    .string()
    .transform((v) => v.replace(/\r\n?/g, "\n").trim())
    .pipe(z.string().max(CANCEL_POLICY_MAX, `ยาวไม่เกิน ${CANCEL_POLICY_MAX} ตัวอักษร`).refine((v) => !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v), "มีอักขระที่ใช้ไม่ได้"))
    .transform((v) => (v === "" ? null : v)),
});

export const liffSettingsSchema = z.object({
  liffId: z.string().trim().regex(/^\d{8,20}-[A-Za-z0-9]{8,}$/, "LIFF ID ไม่ถูกต้อง"),
  liffChannelId: z.string().trim().regex(/^\d{8,20}$/, "LINE Login channel ID ไม่ถูกต้อง"),
});

export const openingHoursSchema = z
  .array(
    z
      .object({ weekday: intIn(0, 6), open: z.boolean(), opens: time, closes: time, allDay: z.boolean().default(false) })
      .refine((d) => !d.open || (d.allDay ? d.opens === "00:00" && d.closes === "00:00" : d.opens !== d.closes), { message: "กำหนดเวลาเปิดและปิดไม่ถูกต้อง", path: ["closes"] }),
  )
  .length(7);

export const staffSchema = z.object({
  name: text(60),
  title: optionalText(80),
  active: checkbox,
});

export const serviceSchema = z
  .object({
    name: text(80),
    category: z.preprocess((value) => value ?? "", optionalText(60)),
    description: optionalText(300),
    durationMin: intIn(5, 600),
    price: baht,
    deposit: baht,
    active: checkbox,
    acceptsReferencePhoto: checkbox,
    staffIds: z.array(z.string().uuid()).default([]),
  })
  .refine((d) => d.deposit <= d.price, { message: "มัดจำต้องไม่เกินราคา", path: ["deposit"] });

export const menuItemSchema = z.object({
  name: text(80),
  description: optionalText(300),
  price: baht,
  active: checkbox,
  soldOut: checkbox,
});

export const menuOptionGroupSchema = z.object({
  name: text(60),
  required: checkbox,
  maxSelect: intIn(1, 20),
});

export const menuOptionChoiceSchema = z.object({
  name: text(60),
  price: baht.refine((v) => v <= 10_000_000, "เพิ่มราคาได้ไม่เกิน 100,000 บาท"),
  soldOut: checkbox,
});

export const prepaidProductSchema = z
  .object({
    kind: z.enum(["credit", "course"]),
    name: text(80),
    price: baht.refine((v) => v > 0, "ต้องมากกว่า 0"),
    credit: z.string().trim().optional().default(""),
    serviceId: z.string().optional().default(""),
    sessions: z.string().trim().optional().default(""),
  })
  .transform((d, ctx) => {
    if (d.kind === "credit") {
      const credit = parseBahtToSatang(d.credit);
      if (credit === null || credit <= 0 || credit > 100_000_000) ctx.addIssue({ code: "custom", path: ["credit"], message: "กรอกมูลค่าเครดิตที่ลูกค้าได้" });
      return { kind: d.kind, name: d.name, price: d.price, credit: credit ?? 0, serviceId: null, sessions: null };
    }
    const sessions = Number(d.sessions);
    if (!/^[0-9a-f-]{36}$/.test(d.serviceId)) ctx.addIssue({ code: "custom", path: ["serviceId"], message: "เลือกบริการ" });
    if (!Number.isInteger(sessions) || sessions < 1 || sessions > 200) ctx.addIssue({ code: "custom", path: ["sessions"], message: "1–200 ครั้ง" });
    return { kind: d.kind, name: d.name, price: d.price, credit: null, serviceId: d.serviceId, sessions };
  });

export const pickupSchema = z.object({
  intervalMin: intIn(5, 120),
  capacity: intIn(1, 500),
  leadMin: intIn(0, 1440),
});

export const ITEM_NOTE_MAX = 140;

export const contactSchema = z.object({
  name: text(60),
  phone: z
    .string()
    .trim()
    .refine((v) => /^\d{10}$/.test(v), "กรุณากรอกตัวเลข 10 หลัก"),
  consent: z.literal(true, { message: "กรุณายอมรับเงื่อนไขการใช้ข้อมูล" }),
});

export const bookSchema = contactSchema.extend({
  serviceId: z.string().uuid(),
  staffId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
});

export const orderSchema = contactSchema.extend({
  pickupAt: z.string().datetime({ offset: true }),
  notes: z.array(z.string().trim().min(1).max(ITEM_NOTE_MAX, `หมายเหตุยาวไม่เกิน ${ITEM_NOTE_MAX} ตัวอักษร`)).max(1).default([]),
  items: z
    .array(
      z.object({
        menuItemId: z.string().uuid(),
        qty: z.number().int().min(1).max(50),
        choiceIds: z.array(z.string().uuid()).max(60).default([]),
        note: z.string().trim().max(ITEM_NOTE_MAX, `หมายเหตุยาวไม่เกิน ${ITEM_NOTE_MAX} ตัวอักษร`).default(""),
      }),
    )
    .min(1, "เลือกอย่างน้อย 1 เมนู")
    .max(30),
});

export const eventSchema = z.object({
  title: text(120),
  description: optionalText(2000),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "เลือกวันที่"),
  startTime: time,
  doorsOpen: z.union([time, z.literal("").transform(() => null)]),
  bookingOpens: z.preprocess((v) => v ?? "", z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "เลือกวันและเวลา"), z.literal("").transform(() => null)])),
  bookingCloses: z.preprocess((v) => v ?? "", z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "เลือกวันและเวลา"), z.literal("").transform(() => null)])),
  venueName: z.preprocess((v) => v ?? "", optionalText(120)),
  venueAddress: z.preprocess((v) => v ?? "", optionalText(300)),
  venueMapUrl: z.preprocess(
    (v) => v ?? "",
    z.string().trim().max(500, "ยาวไม่เกิน 500 ตัวอักษร").refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "ใส่ลิงก์ที่ขึ้นต้นด้วย https://").transform((v) => (v === "" ? null : v)),
  ),
  active: checkbox,
});

export const eventZoneSchema = z
  .object({
    zoneName: text(60),
    kind: z.enum(["table", "ticket"]).default("table"),
    tableCount: intIn(1, 5000),
    maxPartySize: intIn(1, 50),
    deposit: baht,
    minSpend: baht.optional().default(0),
  })
  .refine((d) => d.kind === "ticket" || d.tableCount <= 500, { path: ["tableCount"], message: "สูงสุด 500 โต๊ะ" })
  .refine((d) => d.kind === "table" || d.deposit * d.maxPartySize <= 100_000_000, { path: ["deposit"], message: "ค่าบัตรรวมต่อการจองต้องไม่เกิน 1,000,000 บาท" });

export const reserveTableSchema = contactSchema.extend({
  eventId: z.string().uuid(),
  zoneId: z.string().uuid(),
  partySize: z.number().int().min(1, "อย่างน้อย 1 คน").max(50, "สูงสุด 50 คน"),
  discountCode: z.string().trim().toUpperCase().max(20, "โค้ดยาวไม่เกิน 20 ตัว").optional().default(""),
  tableId: z.string().uuid().nullable().optional().default(null),
});

export const discountCodeSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/, "ใช้ A-Z 0-9 และ - ยาว 3–20 ตัว"),
  kind: z.enum(["percent", "amount"]),
  value: z.coerce.number().positive("ต้องมากกว่า 0"),
  maxUses: z.union([z.literal("").transform(() => null), z.coerce.number().int().min(1, "อย่างน้อย 1 ครั้ง").max(100000)]),
  expires: z.union([z.literal("").transform(() => null), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "เลือกวันและเวลา")]),
});

export type FieldErrors = Record<string, string>;

export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
