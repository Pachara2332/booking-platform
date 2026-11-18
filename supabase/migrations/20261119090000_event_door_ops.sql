alter table public.event_reservations
  add column arrived_count int not null default 0,
  add column arrived_at timestamptz,
  add constraint event_reservations_arrived_count_check check (arrived_count between 0 and party_size);

update public.event_reservations set arrived_count = party_size, arrived_at = updated_at where status = 'arrived';

create or replace function public.sync_event_arrivals() returns trigger
language plpgsql as $$
begin
  if new.status = 'arrived' then
    if new.arrived_count = 0 then
      new.arrived_count := new.party_size;
    end if;
    new.arrived_at := coalesce(new.arrived_at, now());
  else
    new.arrived_count := 0;
    new.arrived_at := null;
  end if;
  return new;
end;
$$;
create trigger event_reservations_sync_arrivals before insert or update of status on public.event_reservations
  for each row execute function public.sync_event_arrivals();

create or replace function public.guard_event_booking_window() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ev public.events;
begin
  if new.status = 'arrived' then
    return new;
  end if;
  select * into ev from public.events where id = new.event_id;
  if ev.booking_opens_at is not null and ev.booking_opens_at > now() then
    raise exception 'booking not open yet' using errcode = 'P0018';
  end if;
  if ev.booking_closes_at is not null and ev.booking_closes_at <= now() then
    raise exception 'booking closed' using errcode = 'P0019';
  end if;
  return new;
end;
$$;

create or replace function public.check_in_event_reservation(p_reservation uuid, p_people int) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  r public.event_reservations;
begin
  select * into r from public.event_reservations where id = p_reservation for update;
  if not found or not public.is_member(r.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if r.status not in ('confirmed', 'arrived') then
    raise exception 'reservation cannot check in' using errcode = 'P0001';
  end if;
  if p_people is null or p_people < 1 or r.arrived_count + p_people > r.party_size then
    raise exception 'too many people for this reservation' using errcode = 'P0020';
  end if;
  update public.event_reservations
     set status = 'arrived', arrived_count = r.arrived_count + p_people, arrived_at = now()
   where id = p_reservation
  returning * into r;
  return r;
end;
$$;
revoke all on function public.check_in_event_reservation(uuid, int) from public, anon;
grant execute on function public.check_in_event_reservation(uuid, int) to authenticated;

create or replace function public.create_event_walk_in(p_shop uuid, p_event uuid, p_zone uuid, p_party_size int, p_name text, p_phone text) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  ev public.events;
  zone public.event_zones;
  units int;
  customer uuid;
  result public.event_reservations;
begin
  if not exists (select 1 from public.shops where id = p_shop and active and type = 'event')
     or not public.is_member(p_shop, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into ev from public.events where id = p_event and shop_id = p_shop and active and cancelled_at is null;
  if not found or ev.starts_at < now() - interval '1 day' then
    raise exception 'event unavailable' using errcode = 'P0006';
  end if;
  select * into zone from public.event_zones where id = p_zone and event_id = p_event and shop_id = p_shop for update;
  if not found then
    raise exception 'zone unavailable' using errcode = 'P0006';
  end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > zone.max_party_size then
    raise exception 'party size out of range' using errcode = 'P0015';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 60 then
    raise exception 'name required' using errcode = '22023';
  end if;
  units := case when zone.kind = 'ticket' then p_party_size else 1 end;
  update public.event_reservations set status = 'cancelled'
    where event_id = p_event and status = 'pending_payment' and hold_expires_at < now();
  if (select coalesce(sum(case when zone.kind = 'ticket' then party_size else 1 end), 0) from public.event_reservations
      where zone_id = p_zone and status <> 'cancelled') + units > zone.table_count then
    raise exception 'zone full' using errcode = 'P0017';
  end if;
  insert into public.customers (shop_id, line_user_id, display_name, phone)
  values (p_shop, 'guest:' || gen_random_uuid(), trim(p_name), nullif(trim(coalesce(p_phone, '')), ''))
  returning id into customer;
  insert into public.event_reservations (shop_id, event_id, zone_id, customer_id, party_size, status, deposit_satang)
  values (p_shop, p_event, p_zone, customer, p_party_size, 'arrived', 0)
  returning * into result;
  return result;
end;
$$;
revoke all on function public.create_event_walk_in(uuid, uuid, uuid, int, text, text) from public, anon;
grant execute on function public.create_event_walk_in(uuid, uuid, uuid, int, text, text) to authenticated;
