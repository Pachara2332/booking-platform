"use client";

import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-dialog";
import { deleteCustomerAccountData } from "./delete-account-action";

export function DeleteCustomerAccount({ slug }: { slug: string }) {
  const [message, setMessage] = useState("");

  async function remove() {
    const result = await deleteCustomerAccountData(slug);
    if (!result.ok) setMessage(result.message);
  }

  return (
    <section className="grid gap-2 rounded-2xl border border-red-200 bg-white p-4 shadow-sm">
      <h2 className="text-base font-bold text-night">ลบข้อมูลลูกค้า</h2>
      <p className="text-sm text-stone">ลบข้อมูลติดต่อ การเชื่อมต่อ LINE ข้อความแชท และไฟล์แนบของคุณ ประวัติการจองและชำระเงินที่ร้านต้องใช้เก็บรักษาจะคงอยู่โดยไม่ผูกกับข้อมูลติดต่อ</p>
      <ConfirmButton
        title="ลบข้อมูลของคุณ?"
        description="ลบข้อมูลติดต่อ ประวัติการเชื่อมต่อ LINE และไฟล์แนบของคุณ ทำแล้วย้อนกลับไม่ได้ รายการนัดหรือออเดอร์ที่ยังไม่เสร็จต้องจัดการก่อน"
        confirmLabel="ลบข้อมูล"
        onConfirm={remove}
        className="min-h-11 justify-self-start rounded-full border border-red-300 px-4 font-semibold text-red-700 disabled:opacity-50"
      >
        ส่งคำขอลบข้อมูล
      </ConfirmButton>
      {message && <p role="status" className="text-sm text-stone">{message}</p>}
    </section>
  );
}
