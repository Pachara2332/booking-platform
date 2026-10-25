alter table public.customers
  add column phone_verified_at timestamptz,
  add column phone_link_consent_at timestamptz,
  add column phone_link_consent_version text,
  add constraint customers_verified_phone_consent_check check (
    phone_verified_at is null or (phone ~ '^\+[1-9][0-9]{7,14}$' and phone_link_consent_at is not null and phone_link_consent_version is not null)
  );

create unique index customers_shop_verified_phone_idx on public.customers (shop_id, phone)
  where phone_verified_at is not null;

create table public.customer_identities (
  shop_id uuid not null,
  identity_id text not null check (char_length(identity_id) between 1 and 128),
  customer_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (shop_id, identity_id),
  foreign key (customer_id, shop_id) references public.customers (id, shop_id) on delete cascade
);

insert into public.customer_identities (shop_id, identity_id, customer_id)
select shop_id, line_user_id, id from public.customers
on conflict (shop_id, identity_id) do nothing;

alter table public.customer_identities enable row level security;
revoke all on public.customer_identities from public, anon, authenticated;
grant all on public.customer_identities to service_role;

create or replace function public.merge_customer_records(p_shop uuid, p_keep uuid, p_source uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  keep_row public.customers;
  source_row public.customers;
begin
  if p_keep = p_source then return; end if;
  select * into keep_row from public.customers where id = p_keep and shop_id = p_shop for update;
  select * into source_row from public.customers where id = p_source and shop_id = p_shop for update;
  if keep_row.id is null or source_row.id is null then raise exception 'customer unavailable' using errcode = 'P0002'; end if;
  if keep_row.phone_verified_at is not null and source_row.phone_verified_at is not null
     and keep_row.phone is distinct from source_row.phone then
    raise exception 'verified phone conflict' using errcode = '23514';
  end if;
  update public.customer_identities set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  delete from public.waitlist w where w.shop_id = p_shop and w.customer_id = p_source
    and exists (select 1 from public.waitlist x where x.staff_id = w.staff_id and x.customer_id = p_keep and x.day = w.day);
  update public.bookings set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.orders set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.waitlist set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.reviews set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.customers target set
    display_name = coalesce(target.display_name, source_row.display_name),
    phone = case when target.phone_verified_at is not null then target.phone else coalesce(source_row.phone, target.phone) end,
    phone_verified_at = coalesce(target.phone_verified_at, source_row.phone_verified_at),
    phone_link_consent_at = coalesce(target.phone_link_consent_at, source_row.phone_link_consent_at),
    phone_link_consent_version = coalesce(target.phone_link_consent_version, source_row.phone_link_consent_version),
    note = coalesce(target.note, source_row.note),
    visit_count = target.visit_count + source_row.visit_count,
    consented_at = coalesce(target.consented_at, source_row.consented_at),
    consent_version = coalesce(target.consent_version, source_row.consent_version)
  where target.id = p_keep and target.shop_id = p_shop;
  delete from public.customers where id = p_source and shop_id = p_shop;
end;
$$;
revoke all on function public.merge_customer_records(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_customer_records(uuid, uuid, uuid) to service_role;

drop function public.upsert_customer(uuid, text, text, text, text);
create function public.upsert_customer(p_shop uuid, p_line_user_id text, p_name text, p_phone text, p_consent_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  result uuid;
begin
  if p_shop is null or p_consent_version is null or trim(p_consent_version) = '' or p_line_user_id is null or char_length(p_line_user_id) not between 1 and 128 then
    raise exception 'invalid customer details' using errcode = 'P0001';
  end if;
  select customer_id into result from public.customer_identities
    where shop_id = p_shop and identity_id = p_line_user_id for update;
  if result is null then
    insert into public.customers (shop_id, line_user_id, display_name, phone, consented_at, consent_version)
    values (p_shop, p_line_user_id, nullif(trim(p_name), ''), nullif(trim(p_phone), ''), now(), p_consent_version)
    on conflict (shop_id, line_user_id) do update set
      display_name = coalesce(excluded.display_name, public.customers.display_name),
      phone = case when public.customers.phone_verified_at is null then coalesce(excluded.phone, public.customers.phone) else public.customers.phone end,
      consented_at = excluded.consented_at,
      consent_version = excluded.consent_version
    returning id into result;
  else
    update public.customers set
      display_name = coalesce(nullif(trim(p_name), ''), display_name),
      phone = case when phone_verified_at is null then coalesce(nullif(trim(p_phone), ''), phone) else phone end,
      consented_at = now(), consent_version = p_consent_version
    where id = result and shop_id = p_shop;
  end if;
  insert into public.customer_identities (shop_id, identity_id, customer_id)
  values (p_shop, p_line_user_id, result)
  on conflict (shop_id, identity_id) do update set customer_id = excluded.customer_id;
  return result;
end;
$$;
revoke all on function public.upsert_customer(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.upsert_customer(uuid, text, text, text, text) to service_role;

create or replace function public.link_guest_customer(p_shop uuid, p_guest_id text, p_line_user_id text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  guest_id uuid;
  line_id uuid;
begin
  if p_shop is null or p_guest_id is null or p_line_user_id is null
     or p_guest_id !~ '^guest:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p_line_user_id !~ '^U[0-9a-f]{32}$' then
    raise exception 'invalid customer identity' using errcode = '22023';
  end if;
  perform 1 from public.shops where id = p_shop and liff_id is not null and liff_channel_id is not null for update;
  if not found then raise exception 'LIFF is not configured' using errcode = '22023'; end if;
  select customer_id into guest_id from public.customer_identities where shop_id = p_shop and identity_id = p_guest_id for update;
  if guest_id is null then select id into guest_id from public.customers where shop_id = p_shop and line_user_id = p_guest_id for update; end if;
  select customer_id into line_id from public.customer_identities where shop_id = p_shop and identity_id = p_line_user_id for update;
  if line_id is null then select id into line_id from public.customers where shop_id = p_shop and line_user_id = p_line_user_id for update; end if;
  if guest_id is null and line_id is null then return null; end if;
  if line_id is null and guest_id is not null then
    update public.customers set line_user_id = p_line_user_id where id = guest_id and shop_id = p_shop;
    line_id := guest_id;
  end if;
  if guest_id is not null and guest_id <> line_id then
    update public.customers set phone_verified_at = null where id = guest_id and shop_id = p_shop
      and exists (select 1 from public.customers where id = line_id and shop_id = p_shop and phone_verified_at is not null)
      and exists (select 1 from public.customers where id = guest_id and shop_id = p_shop and phone_verified_at is not null and phone is distinct from (select phone from public.customers where id = line_id and shop_id = p_shop));
    perform public.merge_customer_records(p_shop, line_id, guest_id);
  end if;
  insert into public.customer_identities (shop_id, identity_id, customer_id)
  values (p_shop, p_guest_id, line_id), (p_shop, p_line_user_id, line_id)
  on conflict (shop_id, identity_id) do update set customer_id = excluded.customer_id;
  return line_id;
end;
$$;
revoke all on function public.link_guest_customer(uuid, text, text) from public, anon, authenticated;
grant execute on function public.link_guest_customer(uuid, text, text) to service_role;

create or replace function public.link_customer_phone(p_shop uuid, p_identity text, p_phone text, p_consent_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  current_id uuid;
  phone_id uuid;
begin
  if p_shop is null or p_identity is null or p_phone is null
     or (p_identity !~ '^U[0-9a-f]{32}$' and p_identity !~ '^guest:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
     or p_phone !~ '^\+[1-9][0-9]{7,14}$' or p_consent_version is null or char_length(trim(p_consent_version)) not between 1 and 64 then
    raise exception 'invalid phone membership request' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_shop::text || ':' || p_phone));
  select customer_id into current_id from public.customer_identities
    where shop_id = p_shop and identity_id = p_identity for update;
  if current_id is null then
    insert into public.customers (shop_id, line_user_id) values (p_shop, p_identity)
    on conflict (shop_id, line_user_id) do update set line_user_id = excluded.line_user_id returning id into current_id;
    insert into public.customer_identities (shop_id, identity_id, customer_id) values (p_shop, p_identity, current_id)
    on conflict (shop_id, identity_id) do update set customer_id = excluded.customer_id;
  end if;
  select id into phone_id from public.customers
    where shop_id = p_shop and phone = p_phone and phone_verified_at is not null and id <> current_id for update;
  if phone_id is not null then
    update public.customers set phone_verified_at = null where id = current_id and shop_id = p_shop;
    perform public.merge_customer_records(p_shop, phone_id, current_id);
    current_id := phone_id;
  else
    update public.customers set phone = p_phone, phone_verified_at = now(),
      phone_link_consent_at = now(), phone_link_consent_version = trim(p_consent_version)
    where id = current_id and shop_id = p_shop;
  end if;
  update public.customers set phone = p_phone, phone_verified_at = now(),
    phone_link_consent_at = now(), phone_link_consent_version = trim(p_consent_version)
  where id = current_id and shop_id = p_shop;
  return current_id;
end;
$$;
revoke all on function public.link_customer_phone(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.link_customer_phone(uuid, text, text, text) to service_role;
