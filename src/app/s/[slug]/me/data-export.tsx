export function CustomerDataExportLink({ slug }: { slug: string }) {
  return (
    <section className="grid gap-2 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <h2 className="text-lg font-bold">ดาวน์โหลดข้อมูลของฉัน</h2>
      <p className="text-base leading-6 text-zinc-600">รับสำเนาประวัติของคุณในร้านนี้ รวมรายการนัด ออเดอร์ การชำระเงิน และข้อความ LINE ที่เชื่อมกับบัญชีนี้ ลิงก์รูปอ้างอิงหมดอายุใน 1 ชั่วโมง</p>
      <a href={`/api/customer/data-export?slug=${encodeURIComponent(slug)}`} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 text-base font-semibold text-zinc-800 hover:bg-zinc-50">
        ดาวน์โหลดไฟล์ JSON
      </a>
    </section>
  );
}
