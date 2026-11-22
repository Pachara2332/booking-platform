import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CONSENT_VERSION } from "@/lib/customer";
import { privacyEnv } from "@/lib/env";
import { getPublicShop } from "@/lib/shop-public";

export default async function ShopPrivacyPage(props: PageProps<"/s/[slug]/privacy">) {
  await connection();
  const { slug } = await props.params;
  const shop = await getPublicShop(slug);
  if (!shop) notFound();
  const { PRIVACY_OPERATOR_NAME: operator, PRIVACY_CONTACT_EMAIL: email } = privacyEnv();
  return (
    <main data-customer-ui className="mx-auto grid w-full max-w-md gap-4 px-4 py-4 text-base text-zinc-800">
      <h1 className="text-xl font-bold">ประกาศความเป็นส่วนตัว · {shop.name}</h1>
      <p className="text-sm text-zinc-500">ฉบับ {CONSENT_VERSION}</p>
      <h2 className="text-lg font-semibold">ผู้ควบคุมและผู้ประมวลผลข้อมูล</h2>
      <p>ผู้ควบคุมข้อมูล: {shop.name}{shop.address && ` · ${shop.address}`}{shop.phone && ` · ${shop.phone}`}</p>
      <p>ผู้ประมวลผลข้อมูล (ผู้ให้บริการระบบ): {operator} ติดต่อ <a href={`mailto:${email}`} className="underline">{email}</a></p>
      <h2 className="text-lg font-semibold">ข้อมูลที่เก็บ</h2>
      <p>ชื่อ เบอร์โทร ตัวตน LINE หรือ Messenger (ถ้าใช้หรือเชื่อมรับแจ้งเตือน) ประวัตินัดหรือออเดอร์{shop.type === "clinic" ? "" : " คำขอถึงช่าง รูปอ้างอิง"} สลิป ข้อความแชท LINE/Messenger และ cookie ระบุเครื่อง</p>
      <h2 className="text-lg font-semibold">วัตถุประสงค์และฐานทางกฎหมาย</h2>
      <ul className="list-disc pl-6">
        <li>ทำการจองหรือออเดอร์และติดต่อคุณ (การปฏิบัติตามสัญญา)</li>
        <li>ส่งแจ้งเตือนสถานะการจองทาง LINE หรือ Messenger เมื่อคุณเชื่อมบัญชี (ความยินยอม หยุดรับได้โดยปิดการแจ้งเตือนหรือบล็อกบัญชีร้าน)</li>
        <li>จำชื่อและเบอร์ไว้บนเครื่องนี้ และยืนยันเบอร์ด้วย OTP (ความยินยอม ถอนความยินยอมได้ทุกเมื่อ)</li>
        <li>ป้องกันการใช้งานผิดปกติ (ประโยชน์โดยชอบด้วยกฎหมาย)</li>
        <li>เอกสารบัญชีและภาษี (หน้าที่ตามกฎหมาย)</li>
      </ul>
      <h2 className="text-lg font-semibold">ผู้รับข้อมูล</h2>
      <p>Supabase (ฐานข้อมูล), Vercel (เว็บไซต์), LINE, Meta (Messenger) และ ThaiBulkSMS (SMS OTP) เซิร์ฟเวอร์ของผู้ให้บริการบางรายอาจอยู่นอกประเทศไทย</p>
      <h2 className="text-lg font-semibold">ระยะเวลาเก็บ</h2>
      <ul className="list-disc pl-6">
        <li>ข้อความแชท 180 วัน · สลิป 90 วัน{shop.type === "clinic" ? "" : " · รูปอ้างอิง 30 วันหลังจบนัด"}</li>
        <li>โปรไฟล์ลูกค้า 2 ปีนับจากการจองหรือออเดอร์ล่าสุด แล้วทำให้ระบุตัวตนไม่ได้</li>
        <li>cookie ระบุเครื่อง 1 ปี · cookie จำชื่อและเบอร์ 1 ปี (เมื่อเลือกให้จำ) · session LINE ไม่เกิน 1 ชั่วโมง</li>
      </ul>
      <h2 className="text-lg font-semibold">สิทธิ์ของคุณ</h2>
      <p>ขอสำเนาหรือลบข้อมูลได้เองที่ <a href={`/s/${slug}/me`} className="underline">หน้านัดของฉัน</a> ขอแก้ไขข้อมูล ถอนความยินยอมโดยไม่ติ๊กจำหรือกด &quot;ไม่ใช่ฉัน&quot; และร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล</p>
    </main>
  );
}

export const instant = false;
