import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { BrandMark } from "@/components/brand";
import { profileOf } from "@/lib/profile";
import { ProfileForm } from "./form";

export default async function ProfilePage() {
  const { supabase, user } = await requireUser();
  const profile = profileOf(user);
  const { data: isAdmin } = await supabase.rpc("is_platform_admin");
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-6">
      <BrandMark className="text-lg" />
      <h1 className="text-2xl font-bold">โปรไฟล์ของฉัน</h1>
      <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <ProfileForm name={profile.name} login={profile.login} avatarUrl={profile.avatarUrl} />
      </div>
      <div className="flex flex-wrap gap-4 text-base">
        <Link href="/account/password" className="font-medium text-brand underline">เปลี่ยนรหัสผ่าน</Link>
        <Link href={isAdmin === true ? "/admin" : "/dashboard"} className="font-medium text-zinc-700 underline">กลับหลังร้าน</Link>
      </div>
    </main>
  );
}

export const instant = false;
