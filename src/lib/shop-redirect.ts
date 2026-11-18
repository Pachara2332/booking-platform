import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const PATH_HEADER = "x-pathname";

export async function movedShop(slug: string) {
  const db = supabaseAdmin();
  const [{ count }, { data }] = await Promise.all([
    db.from("shops").select("id", { count: "exact", head: true }).eq("slug", slug),
    db.from("shop_slug_redirects").select("shops!inner(slug, active)").eq("slug", slug).maybeSingle<{ shops: { slug: string; active: boolean } }>(),
  ]);
  return count || !data ? null : data.shops;
}

export function movedPath(current: string | null, prefix: "s" | "dashboard", from: string, to: string) {
  const base = `/${prefix}/${from}`;
  const rest = current && (current.startsWith(`${base}/`) || current.startsWith(`${base}?`)) ? current.slice(base.length) : "";
  return `/${prefix}/${to}${rest}`;
}

export async function redirectMovedShop(slug: string, prefix: "s" | "dashboard") {
  const target = await movedShop(slug);
  if (!target || (prefix === "s" && !target.active)) return;
  redirect(movedPath((await headers()).get(PATH_HEADER), prefix, slug, target.slug));
}
