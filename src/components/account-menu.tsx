import Image from "next/image";
import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { supabaseServer } from "@/lib/supabase/server";
import { profileOf } from "@/lib/profile";
import { Icon } from "./icons";

export async function AccountMenu() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const profile = profileOf(user);
  const avatar = (size: string) => profile.avatarUrl
    ? <Image src={profile.avatarUrl} alt="" width={40} height={40} unoptimized className={`${size} shrink-0 rounded-full bg-white object-cover`} />
    : <span className={`grid ${size} shrink-0 place-items-center rounded-full bg-white font-bold text-shell`}>{profile.name.slice(0, 1).toUpperCase()}</span>;
  const item = "flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left text-base font-medium text-ink hover:bg-canvas";
  return (
    <details className="relative">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control px-2 text-white hover:bg-shell-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white [&::-webkit-details-marker]:hidden" aria-label={`บัญชีของ ${profile.name}`}>
        {avatar("size-9")}
        <span className="hidden max-w-40 truncate text-base font-medium md:inline">{profile.name}</span>
      </summary>
      <div className="absolute right-0 z-30 mt-2 grid w-64 gap-1 rounded-panel border border-zinc-200 bg-white p-2 shadow-lg">
        <div className="flex items-center gap-3 px-3 py-2">
          {avatar("size-10")}
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{profile.name}</p>
            <p className="truncate text-sm text-muted">{profile.login}</p>
          </div>
        </div>
        <Link href="/account/profile" className={item}><Icon name="team" className="size-4" />แก้ไขโปรไฟล์</Link>
        <Link href="/account/password" className={item}><Icon name="key" className="size-4" />เปลี่ยนรหัสผ่าน</Link>
        <form action={signOut}>
          <button className={item}><Icon name="logout" className="size-4" />ออกจากระบบ</button>
        </form>
      </div>
    </details>
  );
}
