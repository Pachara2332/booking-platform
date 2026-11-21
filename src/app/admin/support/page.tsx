import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { AdminShell } from "@/components/admin-header";
import { formatDate, formatTime } from "@/lib/format";

type Thread = { shop_id: string; shop_name: string; shop_slug: string; last_body: string; last_at: string; last_from_admin: boolean; unread: number };

export default async function AdminSupportPage() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.rpc("admin_support_inbox");
  const threads = (data ?? []) as Thread[];
  return (
    <AdminShell active="support">
      <div className="grid max-w-2xl gap-4">
        <h1 className="text-xl font-bold">ข้อความจากร้าน</h1>
        {threads.length === 0 && <p className="rounded-xl bg-zinc-50 p-4 text-base text-zinc-600">ยังไม่มีร้านส่งข้อความมา</p>}
        <ul className="grid gap-2">
          {threads.map((t) => (
            <li key={t.shop_id}>
              <Link href={`/admin/support/${t.shop_id}`} className="grid gap-1 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{t.shop_name} <span className="text-sm font-normal text-zinc-500">/{t.shop_slug}</span></span>
                  {Number(t.unread) > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-sm font-semibold text-white">ใหม่ {Number(t.unread)}</span>}
                </span>
                <span className="line-clamp-1 text-base text-zinc-700">{t.last_from_admin ? "คุณ: " : ""}{t.last_body}</span>
                <span className="text-sm text-zinc-500">{formatDate(t.last_at, "Asia/Bangkok")} {formatTime(t.last_at, "Asia/Bangkok")}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </AdminShell>
  );
}

export const instant = false;
