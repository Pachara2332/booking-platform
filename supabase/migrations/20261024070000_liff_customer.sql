alter table public.shops
  add column liff_channel_id text,
  add constraint shops_liff_config_pair check ((liff_id is null) = (liff_channel_id is null));

create or replace function public.guard_liff_channel_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.role() <> 'service_role' and old.liff_channel_id is not null
     and new.liff_channel_id is distinct from old.liff_channel_id then
    raise exception 'LINE Login channel cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger shops_liff_channel_guard before update on public.shops
for each row execute function public.guard_liff_channel_change();

create or replace function public.link_guest_customer(p_shop uuid, p_guest_id text, p_line_user_id text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  guest_id uuid;
  line_id uuid;
begin
  if p_guest_id !~ '^guest:[0-9a-f-]{36}$' or p_line_user_id !~ '^U[0-9a-f]{32}$' then
    raise exception 'invalid customer identity' using errcode = '22023';
  end if;

  perform 1 from public.shops where id = p_shop and liff_id is not null and liff_channel_id is not null for update;
  if not found then
    raise exception 'LIFF is not configured' using errcode = '22023';
  end if;

  select id into guest_id from public.customers where shop_id = p_shop and line_user_id = p_guest_id;
  select id into line_id from public.customers where shop_id = p_shop and line_user_id = p_line_user_id;

  perform 1 from public.bookings where shop_id = p_shop and customer_id = guest_id order by id for update;
  select id into guest_id from public.customers where shop_id = p_shop and line_user_id = p_guest_id for update;
  select id into line_id from public.customers where shop_id = p_shop and line_user_id = p_line_user_id for update;

  if guest_id is null then
    return line_id;
  end if;
  if line_id is null then
    update public.customers set line_user_id = p_line_user_id where id = guest_id;
    return guest_id;
  end if;

  update public.bookings set customer_id = line_id where shop_id = p_shop and customer_id = guest_id;
  update public.orders set customer_id = line_id where shop_id = p_shop and customer_id = guest_id;
  delete from public.waitlist w where w.shop_id = p_shop and w.customer_id = guest_id
    and exists (select 1 from public.waitlist x where x.staff_id = w.staff_id and x.customer_id = line_id and x.day = w.day);
  update public.waitlist set customer_id = line_id where shop_id = p_shop and customer_id = guest_id;
  update public.reviews set customer_id = line_id where shop_id = p_shop and customer_id = guest_id;
  update public.customers target set
    display_name = coalesce(target.display_name, source.display_name),
    phone = coalesce(target.phone, source.phone),
    note = coalesce(target.note, source.note),
    visit_count = target.visit_count + source.visit_count,
    consented_at = coalesce(target.consented_at, source.consented_at),
    consent_version = coalesce(target.consent_version, source.consent_version)
  from public.customers source where target.id = line_id and source.id = guest_id;
  delete from public.customers where id = guest_id;
  return line_id;
end;
$$;
revoke all on function public.link_guest_customer(uuid, text, text) from public, anon, authenticated;
grant execute on function public.link_guest_customer(uuid, text, text) to service_role;
