import { notFound } from "next/navigation";
import { getShopAccess } from "@/lib/auth";
import { canManageShop, isAppointmentShop } from "@/lib/shop-access";
import { inputClass } from "@/components/form";
import { formatDate, formatTime } from "@/lib/format";
import { formatBaht } from "@/lib/money";
import { ProductForm, ProductToggle, RefundButton, SellButtons } from "./forms";
import { productLabel, type PrepaidProduct } from "./label";

type Match = { id: string; display_name: string | null; phone: string | null };
type Entry = { id: string; customer_id: string; kind: string; entry: string; service_id: string | null; amount_satang: number; sessions: number; paid_satang: number | null; method: string | null; refund_of: string | null; created_at: string; prepaid_products: { name: string } | null };

const ENTRY: Record<string, string> = { sale: "ขาย", use: "ใช้", refund: "ยกเลิกการขาย" };

export default async function PrepaidPage(props: PageProps<"/dashboard/[slug]/prepaid">) {
  const { slug } = await props.params;
  const search = await props.searchParams;
  const { supabase, shop, role } = await getShopAccess(slug);
  if (!isAppointmentShop(shop.type) || role === "kitchen") notFound();
  const owner = canManageShop(role);
  const [{ data: productData }, { data: serviceData }] = await Promise.all([
    supabase.from("prepaid_products").select("id, kind, name, price_satang, credit_satang, sessions, active, services(name)").eq("shop_id", shop.id).order("created_at"),
    supabase.from("services").select("id, name").eq("shop_id", shop.id).eq("active", true).order("sort"),
  ]);
  const products = ((productData ?? []) as unknown as (Omit<PrepaidProduct, "service"> & { services: { name: string } | null })[]).map(({ services, ...p }) => ({ ...p, service: services?.name ?? null }));
  const services = (serviceData ?? []) as { id: string; name: string }[];
  const serviceName = new Map(services.map((s) => [s.id, s.name]));
  const typed = typeof search.q === "string" ? search.q.trim() : "";
  const term = typed.replace(/[,()%*\\:."']/g, "").trim();
  const digits = /^[\d\s+-]+$/.test(term) ? term.replace(/\D/g, "").replace(/^(66|0)/, "") : "";
  const { data: found } = term.length >= 2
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
  const { data: entryData } = matches.length
    ? await supabase
        .from("prepaid_ledger")
        .select("id, customer_id, kind, entry, service_id, amount_satang, sessions, paid_satang, method, refund_of, created_at, prepaid_products(name)")
        .eq("shop_id", shop.id)
        .in("kind", ["credit", "course"])
        .in("customer_id", matches.map((m) => m.id))
        .order("created_at", { ascending: false })
    : { data: null };
  const entries = (entryData ?? []) as unknown as Entry[];
  const refunded = new Set(entries.map((e) => e.refund_of).filter(Boolean));
  const active = products.filter((p) => p.active);

  return (
    <div className="grid max-w-2xl gap-4">
      <h1 className="text-xl font-bold">แพ็กเกจและเครดิต</h1>
      <p className="text-base text-zinc-600">ขายบัตรเติมเงินหรือคอร์สให้ลูกค้าที่ร้าน แล้วหักจากนัดที่บริการเสร็จได้ที่หน้าตารางนัด ยอดไม่มีวันหมดอายุ</p>
      <section className="grid gap-2">
        <h2 className="text-lg font-bold">แพ็กเกจที่ขาย</h2>
        {products.length === 0 && <p className="rounded-xl bg-zinc-50 p-4 text-base text-zinc-600">ยังไม่มีแพ็กเกจ{owner ? " เพิ่มได้ด้านล่าง" : " ให้เจ้าของร้านเพิ่มก่อน"}</p>}
        {products.map((p) => (
          <div key={p.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-white p-3 ${p.active ? "" : "opacity-60"}`}>
            <span className="text-base"><b>{p.name}</b> · {productLabel(p)}{p.active ? "" : " · ปิดขาย"}</span>
            {owner && <ProductToggle slug={slug} id={p.id} active={p.active} />}
          </div>
        ))}
        {owner && <ProductForm slug={slug} shopType={shop.type} services={services} />}
      </section>
      <section className="grid gap-3">
        <h2 className="text-lg font-bold">ลูกค้า</h2>
        <form className="flex flex-wrap gap-2" action={`/dashboard/${slug}/prepaid`}>
          <label htmlFor="q" className="sr-only">ชื่อหรือเบอร์ลูกค้า</label>
          <input id="q" name="q" defaultValue={typed} autoComplete="off" maxLength={40} placeholder="ชื่อหรือเบอร์ลูกค้า" className={`${inputClass} min-w-0 flex-1`} />
          <button className="h-12 rounded-xl bg-brand px-5 font-semibold text-white">ค้นหา</button>
        </form>
        {term.length >= 2 && !matches.length && <p className="rounded-xl bg-zinc-50 p-4 text-base text-zinc-600">ไม่พบลูกค้าที่ตรงกับคำค้น</p>}
        <ul className="grid gap-3">
          {matches.map((m) => {
            const mine = entries.filter((e) => e.customer_id === m.id);
            const credit = mine.filter((e) => e.kind === "credit").reduce((n, e) => n + e.amount_satang, 0);
            const courses = new Map<string, number>();
            for (const e of mine) if (e.kind === "course" && e.service_id) courses.set(e.service_id, (courses.get(e.service_id) ?? 0) + e.sessions);
            const name = m.display_name ?? "ไม่ระบุชื่อ";
            return (
              <li key={m.id} className="grid gap-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                <div className="grid gap-1">
                  <span className="font-semibold">{name}{m.phone ? ` · ${m.phone.slice(-4)}` : ""}</span>
                  <span className="text-base text-zinc-700">เครดิต {formatBaht(credit)}{[...courses].filter(([, n]) => n > 0).map(([id, n]) => ` · ${serviceName.get(id) ?? "คอร์ส"} เหลือ ${n} ครั้ง`).join("")}</span>
                </div>
                <SellButtons slug={slug} customerId={m.id} customerName={name} products={active} />
                {mine.length > 0 && (
                  <details className="text-base">
                    <summary className="min-h-11 cursor-pointer content-center font-medium text-brand">ประวัติ ({mine.length})</summary>
                    <ul className="grid gap-2 pt-2">
                      {mine.slice(0, 20).map((e) => (
                        <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-2">
                          <span className="text-sm">
                            {formatDate(e.created_at, shop.timezone)} {formatTime(e.created_at, shop.timezone)} · {ENTRY[e.entry]} {e.prepaid_products?.name ?? (e.kind === "course" ? serviceName.get(e.service_id ?? "") ?? "คอร์ส" : "เครดิต")}
                            {e.kind === "credit" ? ` ${e.amount_satang > 0 ? "+" : ""}${formatBaht(e.amount_satang)}` : ` ${e.sessions > 0 ? "+" : ""}${e.sessions} ครั้ง`}
                            {e.paid_satang ? ` · รับ ${formatBaht(e.paid_satang)} ${e.method === "cash" ? "เงินสด" : "พร้อมเพย์"}` : ""}
                          </span>
                          {owner && e.entry === "sale" && !refunded.has(e.id) && <RefundButton slug={slug} entryId={e.id} label={`${e.prepaid_products?.name ?? "รายการนี้"}`} />}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export const instant = false;
