import Link from "next/link";
import { connection } from "next/server";
import { privacyEnv } from "@/lib/env";

export default async function PrivacyPage() {
  await connection();
  const { PRIVACY_OPERATOR_NAME: operator, PRIVACY_CONTACT_EMAIL: email } = privacyEnv();
  return (
    <main className="mx-auto grid w-full max-w-2xl gap-4 p-6 text-base text-zinc-800">
      <h1 className="text-2xl font-bold">ประกาศความเป็นส่วนตัว สำหรับบัญชีหลังร้าน</h1>
      <p>ผู้ควบคุมข้อมูล: {operator} ติดต่อ <a href={`mailto:${email}`} className="underline">{email}</a></p>
      <h2 className="text-lg font-semibold">ข้อมูลที่เก็บ</h2>
      <ul className="list-disc pl-6">
        <li>อีเมล บทบาท และร้านที่สังกัด</li>
        <li>บันทึกการเข้าระบบ: อีเมลแบบเข้ารหัสทางเดียวและแบบปิดบางส่วน, IP แบบเข้ารหัสทางเดียว และผลการเข้าระบบ</li>
        <li>cookie การเข้าระบบ อายุ 400 วัน หรือ 12 ชั่วโมงนับจากใช้งานล่าสุดเมื่อไม่ได้เลือกจดจำ</li>
      </ul>
      <h2 className="text-lg font-semibold">วัตถุประสงค์</h2>
      <p>ให้เข้าใช้งานระบบหลังร้าน และรักษาความปลอดภัยของบัญชี</p>
      <h2 className="text-lg font-semibold">ระยะเวลาเก็บ</h2>
      <p>เก็บบันทึกการเข้าระบบ 1 ปี แล้วลบอัตโนมัติ</p>
      <h2 className="text-lg font-semibold">สิทธิ์ของคุณ</h2>
      <p>ขอเข้าถึง แก้ไข หรือลบข้อมูล และร้องเรียนต่อสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล ติดต่อ <a href={`mailto:${email}`} className="underline">{email}</a></p>
      <p className="text-sm"><Link href="/terms" className="underline">เงื่อนไขการใช้บริการ</Link></p>
    </main>
  );
}

export const instant = false;
