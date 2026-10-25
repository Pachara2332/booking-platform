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
  if guest_id is null then return line_id; end if;
  if line_id is null then
    update public.customers set line_user_id = p_line_user_id where id = guest_id and shop_id = p_shop;
    return guest_id;
  end if;
  if exists (
    select 1 from public.customers guest
    join public.customers line on line.id = line_id and line.shop_id = p_shop
    where guest.id = guest_id and guest.shop_id = p_shop
      and guest.phone_verified_at is not null and line.phone_verified_at is not null
      and guest.phone is distinct from line.phone
  ) then
    raise exception 'verified phone mismatch' using errcode = 'P0001';
  end if;
  perform public.merge_customer_records(p_shop, line_id, guest_id);
  insert into public.customer_identities (shop_id, identity_id, customer_id)
  values (p_shop, p_guest_id, line_id), (p_shop, p_line_user_id, line_id)
  on conflict (shop_id, identity_id) do update set customer_id = excluded.customer_id;
  return line_id;
end;
$$;
