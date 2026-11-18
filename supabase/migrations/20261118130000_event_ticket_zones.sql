alter table public.event_zones
  add column kind text not null default 'table' check (kind in ('table', 'ticket')),
  drop constraint event_zones_table_count_check,
  add constraint event_zones_capacity_check check (table_count between 1 and case when kind = 'table' then 500 else 5000 end),
  add constraint event_zones_ticket_total_check check (kind = 'table' or deposit_satang::bigint * max_party_size <= 100000000);

alter table public.events add column cancelled_at timestamptz;

create or replace function public.guard_event_updates() returns trigger
language plpgsql as $$
begin
  if old.cancelled_at is not null then
    raise exception 'event cancelled' using errcode = 'P0007';
  end if;
  if new.cancelled_at is not null and current_user in ('authenticated', 'anon') then
    raise exception 'events are cancelled through cancel_event' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger events_guard before update on public.events for each row execute function public.guard_event_updates();

create or replace function public.guard_event_zone_changes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  booked int;
begin
  if exists (select 1 from public.events where id = new.event_id and cancelled_at is not null) then
    raise exception 'event cancelled' using errcode = 'P0007';
  end if;
  if tg_op = 'UPDATE' then
    if new.kind <> old.kind and exists (select 1 from public.event_reservations where zone_id = old.id) then
      raise exception 'zone kind cannot change after reservations' using errcode = 'P0019';
    end if;
    select coalesce(sum(case when new.kind = 'ticket' then party_size else 1 end), 0) into booked
      from public.event_reservations
      where zone_id = old.id and status <> 'cancelled' and not (status = 'pending_payment' and hold_expires_at < now());
    if new.table_count < booked then
      raise exception 'zone capacity below booked' using errcode = 'P0018', detail = booked::text;
    end if;
  end if;
  return new;
end;
$$;
create trigger event_zones_guard before insert or update on public.event_zones for each row execute function public.guard_event_zone_changes();

create or replace function public.guard_event_ticket_table_label() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.table_label is not null and exists (select 1 from public.event_zones where id = new.zone_id and kind = 'ticket') then
    raise exception 'ticket zones have no tables' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger event_reservations_ticket_table_label before insert or update of table_label on public.event_reservations
for each row execute function public.guard_event_ticket_table_label();

create or replace function public.create_event_reservation(
  p_shop uuid,
  p_customer uuid,
  p_event uuid,
  p_zone uuid,
  p_party_size int
) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  ev public.events;
  zone public.event_zones;
  units int;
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

  insert into public.event_reservations (shop_id, event_id, zone_id, customer_id, party_size, status, deposit_satang, hold_expires_at)
  values (
    p_shop, p_event, p_zone, p_customer, p_party_size,
    case when zone.deposit_satang > 0 then 'pending_payment' else 'confirmed' end::public.event_reservation_status,
    zone.deposit_satang * units,
    case when zone.deposit_satang > 0 then now() + make_interval(mins => shop.hold_minutes) end
  )
  returning * into result;
  return result;
end;
$$;

create or replace function public.cancel_event(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  ev public.events;
  n int;
begin
  select * into ev from public.events where id = p_event for update;
  if not found or not public.is_member(ev.shop_id, array['owner']::public.member_role[]) then
    raise exception 'owner access required' using errcode = '42501';
  end if;
  if ev.cancelled_at is not null then
    return 0;
  end if;
  update public.events set cancelled_at = now(), active = false where id = ev.id;
  update public.event_reservations set status = 'cancelled'
    where event_id = ev.id and status in ('pending_payment', 'confirmed');
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.cancel_event(uuid) from public, anon;
grant execute on function public.cancel_event(uuid) to authenticated;

create or replace function public.shop_payment_metrics(p_shop uuid, p_start timestamptz, p_end timestamptz)
returns table (confirmed_satang bigint, pending_satang bigint, pending_count bigint, customer_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_start >= p_end or not exists (
    select 1 from public.shop_members where shop_id = p_shop and user_id = auth.uid() and role = 'owner'
    union all
    select 1 from public.platform_admins where user_id = auth.uid()
  ) then
    raise exception 'owner access required' using errcode = 'P0001';
  end if;

  return query
    select
      coalesce((select sum(paid_satang)::bigint from public.payments where shop_id = p_shop and status = 'verified' and verified_at >= p_start and verified_at < p_end), 0),
      coalesce((select sum(reported_paid_satang)::bigint from public.payments where shop_id = p_shop and status = 'pending' and review_requested_at >= p_start and review_requested_at < p_end), 0),
      (select count(*)::bigint from public.payments where shop_id = p_shop and status = 'pending' and review_requested_at >= p_start and review_requested_at < p_end),
      (select count(distinct customer_id)::bigint from (
        select customer_id from public.bookings where shop_id = p_shop and starts_at >= p_start and starts_at < p_end and customer_id is not null
        union
        select customer_id from public.orders where shop_id = p_shop and pickup_at >= p_start and pickup_at < p_end and customer_id is not null
        union
        select r.customer_id from public.event_reservations r join public.events e on e.id = r.event_id and e.shop_id = r.shop_id
        where r.shop_id = p_shop and e.starts_at >= p_start and e.starts_at < p_end
      ) customer_rows);
end;
$$;
