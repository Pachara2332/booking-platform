import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-3 p-6">
      <h1 className="text-2xl font-bold">Booking Platform</h1>
      <p className="text-zinc-600">ระบบจองคิวและสั่งล่วงหน้าสำหรับร้านค้า · กำลังพัฒนา</p>
      <Link href="/login" className="w-fit rounded-xl bg-zinc-900 px-4 py-2 font-semibold text-white">
        เข้าสู่ระบบหลังร้าน
      </Link>
    </main>
  );
}
