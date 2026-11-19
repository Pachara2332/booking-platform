import { createHash, webcrypto } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const passIndex = args.indexOf("--password");
const chosen = passIndex >= 0 ? args[passIndex + 1] : undefined;
const login = (args.find((a, i) => !a.startsWith("--") && (passIndex < 0 || i !== passIndex + 1)) ?? "").trim().toLowerCase();
const email = login.includes("@") ? login : `${login}@users.queuedesk.invalid`;
const validLogin = login.includes("@") ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(login) : /^[a-z0-9](?:[a-z0-9._-]{1,30}[a-z0-9])$/.test(login);
if (!validLogin || (passIndex >= 0 && !chosen)) {
  console.error("usage: npm run admin:create -- <username or email> [--password yourPassword123]");
  process.exit(1);
}
if (chosen && (chosen.length < 10 || chosen.length > 72 || !/[A-Za-z]/.test(chosen) || !/\d/.test(chosen))) {
  console.error("password must be 10-72 characters with letters and digits");
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");
  process.exit(1);
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
function generatePassword() {
  const chars = [];
  const limit = 256 - (256 % ALPHABET.length);
  while (chars.length < 12) {
    for (const b of webcrypto.getRandomValues(new Uint8Array(32))) if (b < limit && chars.length < 12) chars.push(ALPHABET[b % ALPHABET.length]);
  }
  return [0, 4, 8].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const password = chosen ?? generatePassword();

const { data: existing, error: findError } = await db.rpc("find_user_id_by_email", { p_email: email });
if (findError) {
  console.error("lookup failed:", findError.message);
  process.exit(1);
}
let userId = existing;
if (userId) {
  const { error } = await db.auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (error) {
    console.error("reset failed:", error.message);
    process.exit(1);
  }
} else {
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) {
    console.error("create failed:", error?.message);
    process.exit(1);
  }
  userId = data.user.id;
}

const admins = await db.from("platform_admins").upsert({ user_id: userId });
const flags = await db.from("account_flags").upsert({ user_id: userId, must_change_password: !chosen, updated_at: new Date().toISOString() });
if (admins.error || flags.error) {
  console.error("grant failed:", admins.error?.message ?? flags.error?.message);
  process.exit(1);
}
await db.from("auth_events").insert({
  event: existing ? "password_reset" : "account_created",
  email_hash: createHash("sha256").update(`${process.env.CUSTOMER_SESSION_SECRET}:email:${email}`).digest("base64url").slice(0, 24),
  email_masked: email.replace(/^(.{2}).*@/, "$1***@"),
  user_id: userId,
});

console.log(
  chosen
    ? `\nsuper admin ready\n  login:    ${login}\n  password: (ตามที่ระบุ)\n\nlogin at /login\n`
    : `\nsuper admin ready\n  login:    ${login}\n  password: ${password}\n\nlogin at /login, you will be asked to set a new password\n`,
);
