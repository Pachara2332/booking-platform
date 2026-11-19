import { requireUser } from "@/lib/auth";
import { BrandMark } from "@/components/brand";
import { PasswordForm } from "./form";
import { loginName } from "@/lib/login-id";

export default async function PasswordPage() {
  const { supabase, user } = await requireUser({ allowPendingPassword: true });
  const { data: flag } = await supabase.from("account_flags").select("must_change_password").eq("user_id", user.id).maybeSingle<{ must_change_password: boolean }>();
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-6">
      <BrandMark className="text-lg" />
      <div>
        <h1 className="text-2xl font-bold">ตั้งรหัสผ่านใหม่</h1>
        <p className="text-sm text-zinc-600">
          {flag?.must_change_password ? "เข้าระบบครั้งแรกด้วยรหัสชั่วคราว กรุณาตั้งรหัสผ่านของคุณเอง" : user.email ? loginName(user.email) : ""}
        </p>
      </div>
      <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <PasswordForm />
      </div>
    </main>
  );
}

export const instant = false;
