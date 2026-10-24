import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { AdminHeader } from "@/components/admin-header";
import { Icon, type IconName } from "@/components/icons";
import { CreateShopForm } from "./create-shop-form";

const TYPE: Record<string, [string, IconName, string]> = {
  salon: ["ร้านเสริมสวย", "scissors", "bg-pink-50 text-pink-700"],
  barber: ["บาร์เบอร์", "scissors", "bg-blue-50 text-blue-700"],
  food: ["ร้านอาหาร", "utensils", "bg-orange-50 text-orange-700"],
};

export default async function AdminPage() {
  const { supabase } = await requireAdmin();
  const { data: shops } = await supabase.from("shops").select("id, slug, name, type, active, created_at").order("created_at", { ascending: false });
  const list = shops ?? [];

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <AdminHeader active="shops" />
      <main className="mx-auto grid w-full max-w-5xl gap-6 p-4 sm:p-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-zinc-200 bg-white p-4">
            <p className="text-sm text-zinc-500">ร้านทั้งหมด</p>
            <p className="text-2xl font-bold">{list.length}</p>
          </div>
          {Object.entries(TYPE).map(([type, [label, icon, cls]]) => (
            <div key={type} className="rounded-2xl border border-zinc-200 bg-white p-4">
              <p className="flex items-center gap-2 text-sm text-zinc-500"><span className={`grid size-6 place-items-center rounded-lg ${cls}`}><Icon name={icon} className="size-3.5" /></span>{label}</p>
              <p className="text-2xl font-bold">{list.filter((s) => s.type === type).length}</p>
            </div>
          ))}
        </div>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Icon name="plus" />สร้างร้านใหม่</h2>
          <p className="mb-4 text-sm text-zinc-500">ระบบสร้างบัญชีและรหัสผ่านชั่วคราวให้เจ้าของร้านทันที</p>
          <CreateShopForm />
        </section>

        <section className="grid gap-2">
          <h2 className="text-lg font-semibold">ร้านในระบบ</h2>
          {list.map((s) => {
            const [label, icon, cls] = TYPE[s.type] ?? ["", "store", ""];
            return (
              <div key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-4">
                <span className={`grid size-10 place-items-center rounded-xl ${cls}`}><Icon name={icon} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{s.name}</p>
                  <p className="text-xs text-zinc-500">{label} · /s/{s.slug} · {s.active ? "เปิดใช้งาน" : "ปิด"}</p>
                </div>
                <div className="flex flex-wrap gap-2 text-sm">
                  <Link href={`/dashboard/${s.slug}`} className="rounded-xl bg-brand px-3 py-2 font-semibold text-white">เปิดหลังร้าน</Link>
                  <Link href={`/dashboard/${s.slug}/team`} className="rounded-xl border border-zinc-300 px-3 py-2 font-medium">ทีม/รีเซ็ตรหัส</Link>
                  <a href={`/s/${s.slug}`} target="_blank" rel="noreferrer" className="rounded-xl border border-zinc-300 px-3 py-2 font-medium">หน้าลูกค้า</a>
                </div>
              </div>
            );
          })}
          {!list.length && <p className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center text-zinc-500">ยังไม่มีร้าน</p>}
        </section>
      </main>
    </div>
  );
}

export const instant = false;
