create table public.event_discount_codes (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  event_id uuid not null,
  code text not null check (code ~ '^[A-Z0-9-]{3,20}$'),
  kind text not null check (kind in ('percent', 'amount')),
  value int not null check (value > 0 and (kind <> 'percent' or value <= 100) and value <= 100000000),
  max_uses int check (max_uses between 1 and 100000),
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (event_id, code),
  unique (id, shop_id),
  foreign key (event_id, shop_id) references public.events (id, shop_id) on delete cascade
);
alter table public.event_discount_codes enable row level security;
create policy event_discount_codes_select on public.event_discount_codes for select to authenticated using (public.is_member(shop_id));
create policy event_discount_codes_insert on public.event_discount_codes for insert to authenticated with check (public.is_member(shop_id, array['owner']::public.member_role[]));
create policy event_discount_codes_update on public.event_discount_codes for update to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[])) with check (public.is_member(shop_id, array['owner']::public.member_role[]));

alter table public.event_reservations
  add column discount_code_id uuid,
  add column discount_satang int not null default 0 check (discount_satang >= 0),
  add foreign key (discount_code_id, shop_id) references public.event_discount_codes (id, shop_id);

create or replace function public.check_event_reservation_update() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.shop_id, new.event_id, new.zone_id, new.customer_id, new.party_size, new.deposit_satang, new.hold_expires_at, new.created_at, new.ticket_code, new.discount_code_id, new.discount_satang)
     is distinct from (old.shop_id, old.event_id, old.zone_id, old.customer_id, old.party_size, old.deposit_satang, old.hold_expires_at, old.created_at, old.ticket_code, old.discount_code_id, old.discount_satang) then
    raise exception 'only reservation status and table can change' using errcode = 'P0001';
  end if;
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'cancelled reservation cannot be reopened' using errcode = 'P0001';
  end if;
  if new.status = 'pending_payment' and old.status <> 'pending_payment' then
    raise exception 'reservation cannot return to pending payment' using errcode = 'P0001';
  end if;
  if old.status = 'pending_payment' and new.status not in ('pending_payment', 'confirmed', 'cancelled') then
    raise exception 'unpaid reservation can only be confirmed or cancelled' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.event_discount_for(p_event uuid, p_code text, p_base int, p_lock boolean)
returns table (code_id uuid, discount int)
language plpgsql security definer set search_path = public as $$
declare
  c public.event_discount_codes;
  used int;
begin
  if p_lock then
    select * into c from public.event_discount_codes where event_id = p_event and code = upper(btrim(p_code)) for update;
  else
    select * into c from public.event_discount_codes where event_id = p_event and code = upper(btrim(p_code));
  end if;
  if not found or not c.active or (c.expires_at is not null and c.expires_at <= now()) then
    raise exception 'discount code invalid' using errcode = 'P0023';
  end if;
  if c.max_uses is not null then
    select count(*) into used from public.event_reservations
      where discount_code_id = c.id and status <> 'cancelled' and not (status = 'pending_payment' and hold_expires_at < now());
    if used >= c.max_uses then
      raise exception 'discount code used up' using errcode = 'P0024';
    end if;
  end if;
  code_id := c.id;
  discount := case when c.kind = 'percent' then (p_base::bigint * c.value / 100)::int else least(c.value, p_base) end;
  return next;
end;
$$;
revoke all on function public.event_discount_for(uuid, text, int, boolean) from public, anon, authenticated;
grant execute on function public.event_discount_for(uuid, text, int, boolean) to service_role;

create or replace function public.create_event_reservation(
  p_shop uuid,
  p_customer uuid,
  p_event uuid,
  p_zone uuid,
  p_party_size int,
  p_code text
) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  ev public.events;
  zone public.event_zones;
  units int;
  base int;
  v_code uuid;
  v_discount int := 0;
  result public.event_reservations;
begin
  select * into shop from public.shops where id = p_shop and active and type = 'event';
  if not found then
    raise exception 'shop % is not an active event shop', p_shop using errcode = 'P0001';
  end if;
  select * into ev from public.events where id = p_event and shop_id = p_shop and active and cancelled_at is null for share;
  if not found then
    raise exception 'event unavailable' using errcode = 'P0006';
  end if;
  select * into zone from public.event_zones where id = p_zone and event_id = p_event and shop_id = p_shop for update;
  if not found then
    raise exception 'zone unavailable' using errcode = 'P0006';
  end if;
  if ev.starts_at <= now() then
    raise exception 'event already started' using errcode = 'P0002';
  end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > zone.max_party_size then
    raise exception 'party size out of range' using errcode = 'P0015';
  end if;
  if zone.deposit_satang > 0 and not shop.deposits_enabled then
    raise exception 'event deposits are not configured' using errcode = 'P0014';
  end if;
  if not exists (select 1 from public.customers where id = p_customer and shop_id = p_shop) then
    raise exception 'customer not found' using errcode = 'P0001';
  end if;
  units := case when zone.kind = 'ticket' then p_party_size else 1 end;
  base := zone.deposit_satang * units;
  if nullif(btrim(coalesce(p_code, '')), '') is not null and base > 0 then
    select d.code_id, d.discount into v_code, v_discount from public.event_discount_for(p_event, p_code, base, true) d;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 4));
  update public.event_reservations set status = 'cancelled'
    where event_id = p_event and status = 'pending_payment' and hold_expires_at < now();
  if exists (select 1 from public.event_reservations where event_id = p_event and customer_id = p_customer and status <> 'cancelled') then
    raise exception 'already reserved' using errcode = 'P0016';
  end if;
  if (select count(*) from public.event_reservations r join public.events e on e.id = r.event_id
      where r.customer_id = p_customer and r.status in ('pending_payment', 'confirmed') and e.starts_at > now()) >= shop.max_active_per_customer then
    raise exception 'too many active reservations' using errcode = 'P0011';
  end if;
  if (select coalesce(sum(case when zone.kind = 'ticket' then party_size else 1 end), 0) from public.event_reservations
      where zone_id = p_zone and status <> 'cancelled') + units > zone.table_count then
    raise exception 'zone full' using errcode = 'P0017';
  end if;

  insert into public.event_reservations (shop_id, event_id, zone_id, customer_id, party_size, status, deposit_satang, hold_expires_at, discount_code_id, discount_satang)
  values (
    p_shop, p_event, p_zone, p_customer, p_party_size,
    case when base - v_discount > 0 then 'pending_payment' else 'confirmed' end::public.event_reservation_status,
    base - v_discount,
    case when base - v_discount > 0 then now() + make_interval(mins => shop.hold_minutes) end,
    v_code,
    v_discount
  )
  returning * into result;
  return result;
end;
$$;
revoke all on function public.create_event_reservation(uuid, uuid, uuid, uuid, int, text) from public, anon, authenticated;
grant execute on function public.create_event_reservation(uuid, uuid, uuid, uuid, int, text) to service_role;

create or replace function public.create_event_reservation(p_shop uuid, p_customer uuid, p_event uuid, p_zone uuid, p_party_size int)
returns public.event_reservations
language sql security definer set search_path = public as $$
  select * from public.create_event_reservation(p_shop, p_customer, p_event, p_zone, p_party_size, null::text);
$$;
revoke all on function public.create_event_reservation(uuid, uuid, uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.create_event_reservation(uuid, uuid, uuid, uuid, int) to service_role;

create or replace function public.preview_event_discount(p_shop uuid, p_event uuid, p_zone uuid, p_party_size int, p_code text)
returns table (base int, discount int)
language plpgsql stable security definer set search_path = public as $$
declare
  zone public.event_zones;
  units int;
begin
  select z.* into zone from public.event_zones z where z.id = p_zone and z.event_id = p_event and z.shop_id = p_shop;
  if not found or p_party_size is null or p_party_size < 1 or p_party_size > zone.max_party_size then
    raise exception 'zone unavailable' using errcode = 'P0006';
  end if;
  units := case when zone.kind = 'ticket' then p_party_size else 1 end;
  base := zone.deposit_satang * units;
  if base <= 0 then
    raise exception 'nothing to discount' using errcode = 'P0023';
  end if;
  select d.discount into discount from public.event_discount_for(p_event, p_code, base, false) d;
  return next;
end;
$$;
revoke all on function public.preview_event_discount(uuid, uuid, uuid, int, text) from public, anon, authenticated;
grant execute on function public.preview_event_discount(uuid, uuid, uuid, int, text) to service_role;

create or replace function public.staff_update_event_reservation(p_reservation uuid, p_zone uuid, p_party_size int) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  r public.event_reservations;
  zone public.event_zones;
  units int;
  result public.event_reservations;
begin
  select * into r from public.event_reservations where id = p_reservation for update;
  if not found or not public.is_member(r.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if r.status not in ('pending_payment', 'confirmed') then
    raise exception 'reservation cannot change' using errcode = 'P0007';
  end if;
  select * into zone from public.event_zones where id = p_zone and event_id = r.event_id and shop_id = r.shop_id for update;
  if not found then
    raise exception 'zone unavailable' using errcode = 'P0006';
  end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > zone.max_party_size then
    raise exception 'party size out of range' using errcode = 'P0015';
  end if;
  units := case when zone.kind = 'ticket' then p_party_size else 1 end;
  if greatest(zone.deposit_satang * units - r.discount_satang, 0) <> r.deposit_satang then
    raise exception 'price changes' using errcode = 'P0021';
  end if;
  if (select coalesce(sum(case when zone.kind = 'ticket' then party_size else 1 end), 0) from public.event_reservations
      where zone_id = p_zone and status <> 'cancelled' and id <> r.id) + units > zone.table_count then
    raise exception 'zone full' using errcode = 'P0017';
  end if;
  update public.event_reservations
     set zone_id = p_zone, party_size = p_party_size, table_label = case when p_zone = r.zone_id then table_label end
   where id = r.id
  returning * into result;
  return result;
end;
$$;
revoke all on function public.staff_update_event_reservation(uuid, uuid, int) from public, anon;
grant execute on function public.staff_update_event_reservation(uuid, uuid, int) to authenticated;
