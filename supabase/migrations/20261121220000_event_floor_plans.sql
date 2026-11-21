alter table public.events add column floor_plan_path text;

create table public.event_tables (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  event_id uuid not null references public.events on delete cascade,
  zone_id uuid not null,
  label text not null check (char_length(label) between 1 and 20 and label = btrim(label)),
  x numeric(5, 2) not null check (x between 0 and 100),
  y numeric(5, 2) not null check (y between 0 and 100),
  created_at timestamptz not null default now(),
  unique (event_id, label),
  foreign key (zone_id, shop_id) references public.event_zones (id, shop_id) on delete cascade
);
create index event_tables_zone_idx on public.event_tables (zone_id);

alter table public.event_tables enable row level security;
create policy event_tables_select on public.event_tables for select to authenticated using (public.is_member(shop_id));
create policy event_tables_write on public.event_tables for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (
    public.is_member(shop_id, array['owner']::public.member_role[])
    and exists (select 1 from public.event_zones zone where zone.id = zone_id and zone.event_id = event_tables.event_id and zone.shop_id = event_tables.shop_id and zone.kind = 'table')
  );

drop function public.create_event_reservation(uuid, uuid, uuid, uuid, int, text);

create function public.create_event_reservation(
  p_shop uuid,
  p_customer uuid,
  p_event uuid,
  p_zone uuid,
  p_party_size int,
  p_code text,
  p_table uuid default null
) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  ev public.events;
  zone public.event_zones;
  picked public.event_tables;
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
  if p_table is not null then
    select * into picked from public.event_tables where id = p_table and event_id = p_event and zone_id = p_zone and shop_id = p_shop;
    if not found then
      raise exception 'table unavailable' using errcode = 'P0041';
    end if;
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
  if p_table is not null and exists (
    select 1 from public.event_reservations
    where event_id = p_event and table_label = picked.label and status <> 'cancelled'
  ) then
    raise exception 'table taken' using errcode = 'P0042';
  end if;

  insert into public.event_reservations (shop_id, event_id, zone_id, customer_id, party_size, status, deposit_satang, hold_expires_at, discount_code_id, discount_satang, table_label)
  values (
    p_shop, p_event, p_zone, p_customer, p_party_size,
    case when base - v_discount > 0 then 'pending_payment' else 'confirmed' end::public.event_reservation_status,
    base - v_discount,
    case when base - v_discount > 0 then now() + make_interval(mins => shop.hold_minutes) end,
    v_code,
    v_discount,
    picked.label
  )
  returning * into result;
  return result;
end;
$$;

revoke all on function public.create_event_reservation(uuid, uuid, uuid, uuid, int, text, uuid) from public, anon, authenticated;
grant execute on function public.create_event_reservation(uuid, uuid, uuid, uuid, int, text, uuid) to service_role;
