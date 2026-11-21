import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { canManageShop } from "@/lib/shop-access";
import { inputClass } from "@/components/form";
import { LoyaltyCardForm, RedeemButton, type LoyaltySettings } from "./forms";

type Match = { id: string; display_name: string | null; phone: string | null };

const EARN: Record<string, string> = {
  food: "ลูกค้าได้ 1 แสตมป์ทุกครั้งที่รับอาหารจากออเดอร์ออนไลน์ (ขายหน้าร้านไม่นับ)",
  event: "ลูกค้าได้ 1 แสตมป์ทุกครั้งที่เช็คอินเข้างาน",
};

export default async function LoyaltyPage(props: PageProps<"/dashboard/[slug]/loyalty">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (role === "kitchen") notFound();
  const { data } = await supabase.from("loyalty_cards").select("enabled, stamps_required, reward").eq("shop_id", shop.id).maybeSingle<LoyaltySettings>();
  const card = data ?? { enabled: false, stamps_required: 10, reward: "" };
  const typed = typeof search.q === "string" ? search.q.trim() : "";
  const term = typed.replace(/[,()%*\\:."']/g, "").trim();
  const digits = /^[\d\s+-]+$/.test(term) ? term.replace(/\D/g, "").replace(/^(66|0)/, "") : "";
  const { data: found } = data && term.length >= 2
    ? await supabase
        .from("customers")
        .select("id, display_name, phone")
        .eq("shop_id", shop.id)
        .not("line_user_id", "like", "deleted:%")
        .or(digits.length >= 3 ? `phone.like.%${digits}%` : `display_name.ilike.%${term}%`)
        .order("display_name")
        .limit(20)
    : { data: null };
  const matches = (found ?? []) as Match[];
  const { data: stampRows } = matches.length
    ? await supabase.from("loyalty_stamps").select("customer_id").eq("shop_id", shop.id).is("redemption_id", null).in("customer_id", matches.map((m) => m.id))
    : { data: null };
  const stamps = new Map<string, number>();
  for (const row of (stampRows ?? []) as { customer_id: string }[]) stamps.set(row.customer_id, (stamps.get(row.customer_id) ?? 0) + 1);

  return (
    <div className="grid max-w-xl gap-4">
      <h1 className="text-xl font-bold">บัตรสะสมแต้ม</h1>
      <p className="text-base text-zinc-600">{EARN[shop.type] ?? "ลูกค้าได้ 1 แสตมป์ทุกครั้งที่นัดเสร็จ (สถานะเสร็จแล้ว)"} สะสมครบแล้วกดแลกรางวัลให้ลูกค้าจากหน้านี้</p>
      {canManageShop(role) ? (
        <LoyaltyCardForm slug={slug} card={card} />
      ) : (
        <p className="rounded-2xl border border-zinc-200 bg-white p-5 text-base shadow-sm">
          {data ? `${card.enabled ? "เปิดใช้อยู่" : "ปิดอยู่"} · ครบ ${card.stamps_required} แสตมป์ รับ ${card.reward}` : "เจ้าของร้านยังไม่ได้ตั้งบัตรสะสมแต้ม"}
        </p>
      )}
      {data && (
        <section className="grid gap-3">
          <h2 className="text-lg font-bold">แลกรางวัล</h2>
          <form className="flex flex-wrap gap-2" action={`/dashboard/${slug}/loyalty`}>
            <label htmlFor="q" className="sr-only">ชื่อหรือเบอร์ลูกค้า</label>
            <input id="q" name="q" defaultValue={typed} autoComplete="off" maxLength={40} placeholder="ชื่อหรือเบอร์ลูกค้า" className={`${inputClass} min-w-0 flex-1`} />
            <button className="h-12 rounded-xl bg-brand px-5 font-semibold text-white">ค้นหา</button>
          </form>
          {term.length >= 2 && (matches.length ? (
            <ul className="grid gap-2">
              {matches.map((m) => {
                const count = stamps.get(m.id) ?? 0;
                const name = m.display_name ?? "ไม่ระบุชื่อ";
                return (
                  <li key={m.id} className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:grid-cols-[1fr_auto] sm:items-center">
                    <div className="grid min-w-0 gap-1">
                      <span className="truncate font-semibold">{name}{m.phone ? ` · ${m.phone.slice(-4)}` : ""}</span>
                      <span className={`text-base ${count >= card.stamps_required ? "font-semibold text-emerald-800" : "text-zinc-600"}`}>
                        {count}/{card.stamps_required} แสตมป์{count >= card.stamps_required ? " · แลกรางวัลได้" : ""}
                      </span>
                    </div>
                    {count >= card.stamps_required && <RedeemButton slug={slug} customerId={m.id} name={name} reward={card.reward} />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-xl bg-zinc-50 p-4 text-base text-zinc-600">ไม่พบลูกค้าที่ตรงกับคำค้น</p>
          ))}
        </section>
      )}
    </div>
  );
}

export const instant = false;
