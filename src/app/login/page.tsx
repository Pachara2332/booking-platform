import { BrandMark } from "@/components/brand";
import { Icon, type IconName } from "@/components/icons";
import { LoginForm } from "./login-form";

const POINTS: [IconName, string][] = [
  ["calendar", "ตารางนัดแยกตามช่าง เห็นคิวว่างทันที"],
  ["chef", "หน้าจอครัวอัปเดตออเดอร์เอง"],
  ["wallet", "รับมัดจำผ่านพร้อมเพย์ ร้านตรวจสลิปและยืนยันยอดเอง"],
];

export default async function LoginPage(props: PageProps<"/login">) {
  const sp = await props.searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/dashboard";
  return (
    <main className="grid min-h-dvh flex-1 lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-gradient-to-br from-indigo-600 via-indigo-700 to-violet-800 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 size-80 rounded-full bg-white/10" />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-white/5" />
        <BrandMark className="relative text-lg [&>span:first-child]:bg-white [&>span:first-child]:text-indigo-700" />
        <div className="relative grid gap-6">
          <h2 className="text-4xl font-bold leading-tight">จัดการคิวและออเดอร์ของร้าน<br />ในที่เดียว</h2>
          <ul className="grid gap-3 text-indigo-100">
            {POINTS.map(([icon, text]) => (
              <li key={text} className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-xl bg-white/15"><Icon name={icon} /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-indigo-200">สำหรับร้านเสริมสวย บาร์เบอร์ และร้านอาหาร</p>
      </section>
      <section className="flex flex-col items-center justify-center gap-8 p-6">
        <BrandMark className="text-lg lg:hidden" />
        <div className="w-full max-w-sm">
          <div className="mb-6">
            <h1 className="text-2xl font-bold">เข้าสู่ระบบหลังร้าน</h1>
            <p className="mt-1 text-sm text-zinc-600">สำหรับเจ้าของร้าน พนักงาน และครัว</p>
          </div>
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
            <LoginForm next={next} />
          </div>
        </div>
      </section>
    </main>
  );
}

export const instant = false;
