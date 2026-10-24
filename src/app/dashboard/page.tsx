import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { BrandMark } from "@/components/brand";
import { Icon } from "@/components/icons";

export default async function DashboardIndex() {
  const { supabase } = await requireUser();
  const [{ data: shops }, { data: isAdmin }] = await Promise.all([
    supabase.from("shops").select("slug, name, type").order("name"),
    supabase.rpc("is_platform_admin"),
  ]);
  if (shops?.length === 1 && isAdmin !== true) redirect(`/dashboard/${shops[0].slug}`);

  return (
    <main className="mx-auto grid w-full max-w-lg content-start gap-4 p-6">
      <BrandMark className="text-lg" />
      <h1 className="text-2xl font-bold">เลือกร้าน</h1>
      {(shops ?? []).map((s) => (
        <Link key={s.slug} href={`/dashboard/${s.slug}`} className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white p-4 font-semibold shadow-sm hover:border-brand">
          <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand"><Icon name={s.type === "food" ? "utensils" : "scissors"} /></span>
          {s.name}
        </Link>
      ))}
      {!shops?.length && <p className="text-zinc-600">บัญชีนี้ยังไม่ได้ผูกกับร้านไหน ติดต่อแอดมินเพื่อขอสิทธิ์</p>}
      <div className="flex gap-4 text-sm">
        {isAdmin === true && (
          <Link href="/admin" className="font-medium text-brand underline">
            Super admin
          </Link>
        )}
        <form action={signOut}>
          <button className="font-medium text-zinc-600 underline">ออกจากระบบ</button>
        </form>
      </div>
    </main>
  );
}

export const instant = false;
