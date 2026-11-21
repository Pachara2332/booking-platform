import { supabaseAdmin } from "@/lib/supabase/admin";
import { formatBaht } from "@/lib/money";

export async function PrepaidCard({ shopId, customerId }: { shopId: string; customerId: string }) {
  const { data } = await supabaseAdmin().rpc("prepaid_balance", { p_shop: shopId, p_customer: customerId }).single<{ credit_satang: number; courses: { service_id: string; name: string; sessions: number }[] }>();
  if (!data || (data.credit_satang <= 0 && !data.courses.length)) return null;
  return (
    <section className="grid gap-2 rounded-2xl border border-hairline bg-white p-4">
      <h2 className="text-lg font-bold">เครดิตและคอร์สของฉัน</h2>
      {data.credit_satang > 0 && <p className="flex justify-between gap-3 text-base"><span>เครดิตคงเหลือ</span><b>{formatBaht(data.credit_satang)}</b></p>}
      {data.courses.map((c) => <p key={c.service_id} className="flex justify-between gap-3 text-base"><span>{c.name}</span><b>เหลือ {c.sessions} ครั้ง</b></p>)}
      <p className="text-sm text-stone">ใช้ได้ที่ร้านหลังรับบริการ บอกพนักงานให้หักจากยอดนี้</p>
    </section>
  );
}
