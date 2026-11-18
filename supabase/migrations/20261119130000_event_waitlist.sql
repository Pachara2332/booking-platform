create table public.event_waitlist (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  event_id uuid not null,
  zone_id uuid not null references public.event_zones on delete cascade,
  customer_id uuid not null,
  party_size int not null check (party_size between 1 and 50),
  status text not null default 'waiting' check (status in ('waiting', 'notified', 'booked', 'cancelled')),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (event_id, shop_id) references public.events (id, shop_id) on delete cascade,
  foreign key (customer_id, shop_id) references public.customers (id, shop_id) on delete cascade
);
create unique index event_waitlist_open_key on public.event_waitlist (event_id, customer_id) where status in ('waiting', 'notified');
create index event_waitlist_zone_idx on public.event_waitlist (zone_id, created_at) where status = 'waiting';
alter table public.event_waitlist enable row level security;
create policy event_waitlist_select on public.event_waitlist for select to authenticated using (public.is_member(shop_id));

create or replace function public.join_event_waitlist(p_shop uuid, p_customer uuid, p_event uuid, p_zone uuid, p_party_size int) returns public.event_waitlist
language plpgsql security definer set search_path = public as $$
declare
  ev public.events;
  zone public.event_zones;
  used int;
  units int;
  result public.event_waitlist;
begin
  select * into ev from public.events where id = p_event and shop_id = p_shop and active and cancelled_at is null;
  if not found or ev.starts_at <= now() or (ev.booking_closes_at is not null and ev.booking_closes_at <= now()) then
    raise exception 'event unavailable' using errcode = 'P0006';
  end if;
  select * into zone from public.event_zones where id = p_zone and event_id = p_event and shop_id = p_shop;
  if not found then
    raise exception 'zone unavailable' using errcode = 'P0006';
  end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > zone.max_party_size then
    raise exception 'party size out of range' using errcode = 'P0015';
  end if;
  if not exists (select 1 from public.customers where id = p_customer and shop_id = p_shop) then
    raise exception 'customer not found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.event_reservations where event_id = p_event and customer_id = p_customer and status <> 'cancelled') then
    raise exception 'already reserved' using errcode = 'P0016';
  end if;
  units := case when zone.kind = 'ticket' then p_party_size else 1 end;
  select coalesce(sum(case when zone.kind = 'ticket' then party_size else 1 end), 0) into used from public.event_reservations
    where zone_id = p_zone and status <> 'cancelled' and not (status = 'pending_payment' and hold_expires_at < now());
  if used + units <= zone.table_count then
    raise exception 'zone has space' using errcode = 'P0022';
  end if;
  select * into result from public.event_waitlist where event_id = p_event and customer_id = p_customer and status in ('waiting', 'notified');
  if found then
    update public.event_waitlist set zone_id = p_zone, party_size = p_party_size, status = 'waiting', notified_at = null where id = result.id returning * into result;
    return result;
  end if;
  insert into public.event_waitlist (shop_id, event_id, zone_id, customer_id, party_size)
  values (p_shop, p_event, p_zone, p_customer, p_party_size)
  returning * into result;
  return result;
end;
$$;
revoke all on function public.join_event_waitlist(uuid, uuid, uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.join_event_waitlist(uuid, uuid, uuid, uuid, int) to service_role;

create or replace function public.event_waitlist_on_reservation() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  zone public.event_zones;
  free int;
  w record;
begin
  if tg_op = 'INSERT' then
    update public.event_waitlist set status = 'booked'
      where event_id = new.event_id and customer_id = new.customer_id and status in ('waiting', 'notified');
    return new;
  end if;
  if new.status <> 'cancelled' or old.status = 'cancelled' then
    return new;
  end if;
  select * into zone from public.event_zones where id = new.zone_id;
  if exists (select 1 from public.events where id = new.event_id and (cancelled_at is not null or starts_at <= now())) then
    return new;
  end if;
  select zone.table_count - coalesce(sum(case when zone.kind = 'ticket' then party_size else 1 end), 0) into free
    from public.event_reservations where zone_id = zone.id and status <> 'cancelled';
  for w in
    select wl.id, wl.shop_id, wl.party_size, c.line_user_id
      from public.event_waitlist wl join public.customers c on c.id = wl.customer_id and c.shop_id = wl.shop_id
     where wl.zone_id = zone.id and wl.status = 'waiting'
     order by wl.created_at
  loop
    exit when free <= 0;
    continue when zone.kind = 'ticket' and w.party_size > free;
    update public.event_waitlist set status = 'notified', notified_at = now() where id = w.id;
    perform public.enqueue_line_notification(w.shop_id, w.line_user_id, 'event_waitlist_open', jsonb_build_object('waitlistId', w.id));
    free := free - case when zone.kind = 'ticket' then w.party_size else 1 end;
  end loop;
  return new;
end;
$$;
revoke all on function public.event_waitlist_on_reservation() from public, anon, authenticated;
create trigger event_reservations_waitlist after insert or update of status on public.event_reservations
  for each row execute function public.event_waitlist_on_reservation();
