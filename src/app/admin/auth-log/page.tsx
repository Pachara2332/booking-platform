import { AdminHeader } from "@/components/admin-header";
import { requireAdmin } from "@/lib/auth";
import { emailHash } from "@/lib/auth-log";
import { formatDate, formatTime } from "@/lib/format";

const EVENT: Record<string, [string, string]> = {
  code_requested: ["ส่งรหัสแล้ว", "bg-zinc-100 text-zinc-700"],
  code_failed: ["ส่งรหัสไม่สำเร็จ", "bg-red-100 text-red-700"],
  code_blocked: ["ขอรหัสถี่เกิน", "bg-amber-100 text-amber-800"],
  login_success: ["เข้าระบบสำเร็จ", "bg-green-100 text-green-800"],
  login_failed: ["รหัสผิด/หมดอายุ", "bg-red-100 text-red-700"],
  login_blocked: ["ใส่รหัสผิดถี่เกิน", "bg-amber-100 text-amber-800"],
  logout: ["ออกจากระบบ", "bg-zinc-100 text-zinc-700"],
};

export default async function AuthLogPage(props: PageProps<"/admin/auth-log">) {
  const { supabase } = await requireAdmin();
  const sp = await props.searchParams;
  const email = typeof sp.email === "string" ? sp.email.trim() : "";
  let query = supabase
    .from("auth_events")
    .select("id, created_at, event, email_masked, error_code, error_message, ip_hash")
    .order("created_at", { ascending: false })
    .limit(200);
  if (email) query = query.eq("email_hash", emailHash(email));
  const { data } = await query;

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
    <AdminHeader active="log" />
    <main className="mx-auto grid w-full max-w-5xl gap-4 p-4 sm:p-6">
      <h1 className="text-2xl font-bold">ประวัติการเข้าระบบ</h1>
      <form className="flex gap-2">
        <input name="email" type="email" defaultValue={email} placeholder="ค้นด้วยอีเมล" className="h-11 flex-1 rounded-xl border border-zinc-300 bg-white px-3.5" />
        <button className="h-11 rounded-xl bg-brand px-5 font-semibold text-white">ค้นหา</button>
      </form>
      <p className="text-xs text-zinc-500">เก็บอีเมลแบบ hash + ปิดบังบางส่วน ไม่เก็บตัวรหัส · IP เก็บแบบ hash</p>
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-zinc-500">
            <tr>
              <th className="px-3 py-2 font-medium">เวลา</th>
              <th className="px-3 py-2 font-medium">อีเมล</th>
              <th className="px-3 py-2 font-medium">เหตุการณ์</th>
              <th className="px-3 py-2 font-medium">รายละเอียด</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((e) => {
              const [label, cls] = EVENT[e.event] ?? [e.event, "bg-zinc-100"];
              return (
                <tr key={e.id} className="border-t border-zinc-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2">{formatDate(e.created_at, "Asia/Bangkok")} {formatTime(e.created_at, "Asia/Bangkok")}</td>
                  <td className="px-3 py-2">{e.email_masked}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{label}</span></td>
                  <td className="px-3 py-2 text-xs text-zinc-600">
                    {e.error_code && <div className="font-mono">{e.error_code}</div>}
                    {e.error_message && <div>{e.error_message}</div>}
                    <div className="text-zinc-400">IP {e.ip_hash?.slice(0, 8)}</div>
                  </td>
                </tr>
              );
            })}
            {!data?.length && (
              <tr><td colSpan={4} className="px-3 py-6 text-center text-zinc-500">ยังไม่มีข้อมูล</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
    </div>
  );
}

export const instant = false;
