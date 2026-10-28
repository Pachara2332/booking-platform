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

export default async function AdminPage(props: PageProps<"/admin">) {
  const { supabase } = await requireAdmin();
  const search = await props.searchParams;
  const query = typeof search.q === "string" ? search.q.trim().slice(0, 100) : "";
  const selectedType = ["salon", "barber", "food"].includes(String(search.type)) ? String(search.type) : "";
  const selectedStatus = search.status === "active" || search.status === "inactive" ? search.status : "";
  const { data: shops } = await supabase.from("shops").select("id, slug, name, type, active, created_at").order("created_at", { ascending: false });
  const list = shops ?? [];
  const searchTerm = query.toLocaleLowerCase("th-TH");
  const filtered = list.filter((shop) => {
    const matchesText = !searchTerm || shop.name.toLocaleLowerCase("th-TH").includes(searchTerm) || shop.slug.toLocaleLowerCase("th-TH").includes(searchTerm);
    const matchesType = !selectedType || shop.type === selectedType;
    const matchesStatus = !selectedStatus || shop.active === (selectedStatus === "active");
    return matchesText && matchesType && matchesStatus;
  });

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
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">ร้านในระบบ</h2>
              <p className="text-sm text-zinc-500">แสดง {filtered.length.toLocaleString("th-TH")} จาก {list.length.toLocaleString("th-TH")} ร้าน</p>
            </div>
          </div>
          <form method="get" className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_11rem_11rem_auto_auto] lg:items-end">
            <label className="grid gap-1 text-sm font-medium text-zinc-700 sm:col-span-2 lg:col-span-1">
              ค้นหาร้าน
              <input name="q" type="search" maxLength={100} defaultValue={query} placeholder="ชื่อร้านหรือ slug" className="h-11 min-w-0 rounded-xl border border-zinc-300 px-3" />
            </label>
            <label className="grid gap-1 text-sm font-medium text-zinc-700">
              ประเภทร้าน
              <select name="type" defaultValue={selectedType} className="h-11 rounded-xl border border-zinc-300 bg-white px-3">
                <option value="">ทุกประเภท</option>
                <option value="salon">ร้านเสริมสวย</option>
                <option value="barber">บาร์เบอร์</option>
                <option value="food">ร้านอาหาร</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium text-zinc-700">
              สถานะร้าน
              <select name="status" defaultValue={selectedStatus} className="h-11 rounded-xl border border-zinc-300 bg-white px-3">
                <option value="">ทุกสถานะ</option>
                <option value="active">เปิดใช้งาน</option>
                <option value="inactive">ปิดใช้งาน</option>
              </select>
            </label>
            <button className="h-11 rounded-xl bg-brand px-5 font-semibold text-white">ค้นหา</button>
            <Link href="/admin" className="inline-flex h-11 items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium text-zinc-700">ล้างตัวกรอง</Link>
          </form>
          {filtered.map((s) => {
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
          {list.length > 0 && !filtered.length && <p className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center text-zinc-500">ไม่พบร้านที่ตรงกับตัวกรอง ลองเปลี่ยนคำค้นหรือกดล้างตัวกรอง</p>}
        </section>
      </main>
    </div>
  );
}

export const instant = false;
