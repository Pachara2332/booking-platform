import { requireAdmin } from "@/lib/auth";
import { AdminShell } from "@/components/admin-header";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/format";
import { loginName } from "@/lib/login-id";
import { AddAdminForm, RemoveAdminButton } from "./forms";

export default async function AdminsPage() {
  const { user } = await requireAdmin();
  const { data } = await supabaseAdmin().rpc("admin_list_platform_admins", { p_actor: user.id });
  const admins = (data ?? []) as { user_id: string; email: string; created_at: string }[];
  return (
    <AdminShell active="admins">
      <div className="grid gap-6">
        <header>
          <h1 className="text-2xl font-bold text-zinc-900">ผู้ดูแลระบบ</h1>
          <p className="mt-0.5 text-sm text-zinc-500">ผู้ดูแลระบบทุกคนเข้าได้ทุกร้าน สร้างร้าน ตั้งค่าบริการ และเพิ่มหรือถอดผู้ดูแลคนอื่นได้ ให้เฉพาะคนที่ไว้ใจได้</p>
        </header>
        <section className="grid gap-2">
          {admins.map((a) => (
            <div key={a.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
              <span className="min-w-0">
                <span className="block truncate font-semibold text-zinc-900">{loginName(a.email)}{a.user_id === user.id ? " (คุณ)" : ""}</span>
                <span className="text-sm text-zinc-500">เพิ่มเมื่อ {formatDate(a.created_at, "Asia/Bangkok")}</span>
              </span>
              {a.user_id !== user.id && admins.length > 1 && <RemoveAdminButton userId={a.user_id} name={loginName(a.email)} />}
            </div>
          ))}
        </section>
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold">เพิ่มผู้ดูแลระบบ</h2>
          <AddAdminForm />
        </section>
      </div>
    </AdminShell>
  );
}

export const instant = false;
