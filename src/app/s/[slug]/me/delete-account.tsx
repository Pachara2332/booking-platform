"use client";

import { useState, useTransition } from "react";
import { deleteCustomerAccountData } from "./delete-account-action";

export function DeleteCustomerAccount({ slug }: { slug: string }) {
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function remove() {
    if (!window.confirm("ลบข้อมูลติดต่อ ประวัติการเชื่อมต่อ LINE และไฟล์แนบของคุณหรือไม่? รายการนัดหรือออเดอร์ที่ยังไม่เสร็จต้องจัดการก่อน")) return;
    startTransition(async () => {
      const result = await deleteCustomerAccountData(slug);
      if (!result.ok) setMessage(result.message);
    });
  }

  return (
    <section className="grid gap-2 rounded-2xl border border-red-200 bg-white p-4 shadow-sm">
      <h2 className="text-base font-bold text-zinc-900">ลบข้อมูลลูกค้า</h2>
      <p className="text-sm text-zinc-600">ลบข้อมูลติดต่อ การเชื่อมต่อ LINE ข้อความแชท และไฟล์แนบของคุณ ประวัติการจองและชำระเงินที่ร้านต้องใช้เก็บรักษาจะคงอยู่โดยไม่ผูกกับข้อมูลติดต่อ</p>
      <button type="button" disabled={pending} onClick={remove} className="min-h-11 justify-self-start rounded-xl border border-red-300 px-4 font-semibold text-red-700 disabled:opacity-50">
        {pending ? "กำลังลบข้อมูล…" : "ส่งคำขอลบข้อมูล"}
      </button>
      {message && <p role="status" className="text-sm text-zinc-700">{message}</p>}
    </section>
  );
}
