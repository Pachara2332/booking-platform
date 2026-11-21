"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/confirm-dialog";
import { inputClass } from "@/components/form";
import { formatBaht, parseBahtToSatang } from "@/lib/money";
import { recordBillCredit } from "../events/actions";

export function BillCredit({ slug, id, left, minSpend }: { slug: string; id: string; left: number; minSpend: number }) {
  const router = useRouter();
  const [text, setText] = useState(String(left / 100));
  const [message, setMessage] = useState<{ ok: boolean; message: string }>();
  const amount = parseBahtToSatang(text);
  const valid = amount !== null && amount > 0 && amount <= left;
  return (
    <div className="grid gap-2 rounded-xl bg-amber-50 p-3">
      <p className="text-base text-amber-900">ขั้นต่ำ {formatBaht(minSpend)} ต่อโต๊ะ · มัดจำหักบิลได้อีก <b>{formatBaht(left)}</b></p>
      {left > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium text-amber-900">
            ยอดที่หักจากบิล (บาท)
            <input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
          </label>
          <ConfirmButton
            title={`หักมัดจำจากบิล ${valid ? formatBaht(amount!) : ""}?`}
            description="บันทึกว่าใช้มัดจำนี้จ่ายค่าอาหารและเครื่องดื่มแล้ว ยอดที่เหลือใช้หักครั้งถัดไปได้"
            confirmLabel="บันทึกหักบิล"
            tone="brand"
            disabled={!valid}
            className="min-h-12 rounded-xl bg-brand px-4 font-semibold text-white disabled:opacity-50"
            onConfirm={async () => {
              setMessage(await recordBillCredit(slug, id, amount ?? 0));
              router.refresh();
            }}
          >
            หักจากบิล
          </ConfirmButton>
        </div>
      )}
      {message && <p role="status" className={`text-base font-medium ${message.ok ? "text-emerald-800" : "text-red-700"}`}>{message.message}</p>}
    </div>
  );
}
