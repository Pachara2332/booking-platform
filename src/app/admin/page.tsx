import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { AdminShell } from "@/components/admin-header";
import { Icon, type IconName } from "@/components/icons";
import { CreateShopForm } from "./create-shop-form";

const TYPE: Record<string, [string, IconName, string]> = {
  salon: ["ร้านเสริมสวย", "scissors", "bg-pink-50 text-pink-700"],
  barber: ["บาร์เบอร์", "scissors", "bg-blue-50 text-blue-700"],
  food: ["ร้านอาหาร", "utensils", "bg-orange-50 text-orange-700"],
  event: ["จองโต๊ะ/อีเวนต์", "calendar", "bg-emerald-50 text-emerald-700"],
};

export default async function AdminPage(props: PageProps<"/admin">) {
  const { supabase } = await requireAdmin();
  const search = await props.searchParams;
  const query = typeof search.q === "string" ? search.q.trim().slice(0, 100) : "";
  const selectedType = ["salon", "barber", "food", "event"].includes(String(search.type)) ? String(search.type) : "";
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
    <AdminShell active="shops">
      <div className="grid gap-6">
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

        <section className="grid gap-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">ร้านในระบบ</h2>
            </div>
            <p className="rounded-full bg-zinc-100 px-3 py-1 text-sm font-medium text-zinc-700">แสดง {filtered.length.toLocaleString("th-TH")} จาก {list.length.toLocaleString("th-TH")} ร้าน</p>
          </div>
          <form method="get" className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5 lg:grid-cols-[minmax(0,1fr)_11rem_11rem_auto_auto] lg:items-end">
            <label className="grid min-w-0 gap-1.5 text-sm font-medium text-zinc-700 sm:col-span-2 lg:col-span-1">
              ค้นหาร้าน
              <input name="q" type="search" maxLength={100} defaultValue={query} placeholder="ชื่อร้านหรือ slug" className="h-12 min-w-0 rounded-xl border border-zinc-300 px-3 text-base outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20" />
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-zinc-700">
              ประเภทร้าน
              <select name="type" defaultValue={selectedType} className="h-12 rounded-xl border border-zinc-300 bg-white px-3 text-base outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20">
                <option value="">ทุกประเภท</option>
                <option value="salon">ร้านเสริมสวย</option>
                <option value="barber">บาร์เบอร์</option>
                <option value="food">ร้านอาหาร</option>
                <option value="event">จองโต๊ะ/งานอีเวนต์</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-zinc-700">
              สถานะร้าน
              <select name="status" defaultValue={selectedStatus} className="h-12 rounded-xl border border-zinc-300 bg-white px-3 text-base outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20">
                <option value="">ทุกสถานะ</option>
                <option value="active">เปิดใช้งาน</option>
                <option value="inactive">ปิดใช้งาน</option>
              </select>
            </label>
            <button className="h-12 rounded-xl bg-brand px-5 font-semibold text-white transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">ค้นหาร้าน</button>
            {(query || selectedType || selectedStatus) && <Link href="/admin" className="inline-flex h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium text-zinc-700 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">ล้างตัวกรอง</Link>}
          </form>
          {filtered.map((s) => {
            const [label, icon, cls] = TYPE[s.type] ?? ["", "store", ""];
            return (
              <article key={s.id} className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm transition hover:border-zinc-300 sm:flex sm:items-center sm:justify-between sm:p-5">
                <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                  <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${cls}`}><Icon name={icon} className="size-5" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-semibold text-zinc-900">{s.name}</p>
                    <p className="mt-0.5 truncate text-sm text-zinc-500">/s/{s.slug}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${cls}`}>{label}</span>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${s.active ? "bg-green-50 text-green-800" : "bg-zinc-100 text-zinc-600"}`}>{s.active ? "เปิดใช้งาน" : "ปิดใช้งาน"}</span>
                    </div>
                  </div>
                </div>
                <div className="grid gap-2 sm:flex sm:flex-wrap sm:justify-end sm:text-sm">
                  <Link href={`/dashboard/${s.slug}`} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand px-4 font-semibold text-white transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">เปิดหลังร้าน</Link>
                  <Link href={`/dashboard/${s.slug}/team`} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium text-zinc-800 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">จัดการทีม / รีเซ็ตรหัส</Link>
                  <Link href={`/admin/shops/${s.id}`} className="inline-flex min-h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium text-zinc-800 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">สีแบรนด์</Link>
                  <a href={`/s/${s.slug}`} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 font-medium text-zinc-800 transition hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">ดูหน้าลูกค้า</a>
                </div>
              </article>
            );
          })}
          {!list.length && <p className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center text-zinc-500">ยังไม่มีร้าน</p>}
          {list.length > 0 && !filtered.length && <p className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center text-zinc-500">ไม่พบร้านที่ตรงกับตัวกรอง ลองเปลี่ยนคำค้นหรือกดล้างตัวกรอง</p>}
        </section>
      </div>
    </AdminShell>
  );
}

export const instant = false;
