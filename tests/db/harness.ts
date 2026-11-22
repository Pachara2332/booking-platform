import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";

const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon')
$$;

create schema storage;
create table storage.buckets (
  id text primary key, name text, public boolean,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;

create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, decrypted_secret text not null);
create view vault.decrypted_secrets as select id, name, decrypted_secret from vault.secrets;
create function vault.create_secret(p_secret text, p_name text default null) returns uuid language plpgsql as $$
declare result uuid;
begin
  insert into vault.secrets (name, decrypted_secret) values (p_name, p_secret) returning id into result;
  return result;
end;
$$;
create function vault.update_secret(p_id uuid, p_secret text) returns void language plpgsql as $$
begin
  update vault.secrets set decrypted_secret = p_secret where id = p_id;
end;
$$;
`;

const GRANTS = `
grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all tables in schema storage to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
`;

export async function createDb(withSeed = true) {
  const db = await PGlite.create({ extensions: { btree_gist } });
  await db.exec(SUPABASE_STUB);
  const dir = join(process.cwd(), "supabase", "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(dir, file), "utf8"));
  }
  await db.exec(GRANTS);
  await db.exec(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  if (withSeed) {
    await db.exec(readFileSync(join(process.cwd(), "supabase", "seed.sql"), "utf8"));
    await db.exec(`update shops set max_active_per_customer = 50`);
  }
  return db;
}

export async function asUser(db: PGlite, userId: string | null, fn: () => Promise<void>) {
  const role = userId ? "authenticated" : "anon";
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId ?? ""}', false)`);
  await db.exec(`select set_config('request.jwt.claim.role', '${role}', false)`);
  await db.exec(`set role ${role}`);
  try {
    await fn();
  } finally {
    await db.exec("reset role");
    await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
    await db.exec(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  }
}

export const SALON = "11111111-1111-4111-8111-111111111111";
export const BARBER = "22222222-2222-4222-8222-222222222222";
export const FOOD = "33333333-3333-4333-8333-333333333333";
export const CLINIC = "99999999-9999-4999-8999-999999999999";
export const DENTAL_CLINIC = "de000001-0000-4000-8000-000000000001";
export const PHYSIO_CLINIC = "de000002-0000-4000-8000-000000000002";
export const MASSAGE_CLINIC = "de000003-0000-4000-8000-000000000003";

export function bangkokAt(daysAhead: number, time: string, weekdays = [0, 1, 2, 3, 4, 5, 6]) {
  const d = new Date(Date.now() + 7 * 3600_000);
  d.setUTCDate(d.getUTCDate() + daysAhead);
  while (!weekdays.includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return `${d.toISOString().slice(0, 10)}T${time}:00+07:00`;
}

export const FOOD_DAYS = [1, 2, 3, 4, 5, 6];
