alter table public.shops add column deposits_enabled boolean not null default false;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.bookings;
  end if;
end;
$$;

create or replace function public.random_code(n int) returns text
language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
  from generate_series(1, n);
$$;

create or replace function public.upsert_customer(p_shop uuid, p_line_user_id text, p_name text, p_phone text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  result uuid;
begin
  insert into public.customers (shop_id, line_user_id, display_name, phone)
  values (p_shop, p_line_user_id, nullif(trim(p_name), ''), nullif(trim(p_phone), ''))
  on conflict (shop_id, line_user_id) do update
    set display_name = coalesce(excluded.display_name, public.customers.display_name),
        phone = coalesce(excluded.phone, public.customers.phone)
  returning id into result;
  return result;
end;
$$;
revoke all on function public.upsert_customer(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.check_slot(p_shop uuid, p_staff uuid, p_starts timestamptz, p_ends timestamptz)
returns void
language plpgsql stable security definer set search_path = public as $$
declare
  tz text;
  local_start timestamp;
  local_end timestamp;
  oh public.opening_hours;
begin
  select timezone into tz from public.shops where id = p_shop;
  local_start := p_starts at time zone tz;
  local_end := p_ends at time zone tz;
  if local_start::date <> (local_end - interval '1 microsecond')::date then
    raise exception 'slot crosses midnight' using errcode = 'P0005';
  end if;
  select * into oh from public.opening_hours where shop_id = p_shop and weekday = extract(dow from local_start)::smallint;
  if not found or local_start::time < oh.opens or local_end::time > oh.closes then
    raise exception 'outside opening hours' using errcode = 'P0005';
  end if;
  if exists (select 1 from public.shop_closures where shop_id = p_shop and day = local_start::date) then
    raise exception 'shop closed' using errcode = 'P0005';
  end if;
  if exists (select 1 from public.staff_time_off where staff_id = p_staff and period && tstzrange(p_starts, p_ends, '[)')) then
    raise exception 'staff unavailable' using errcode = 'P0005';
  end if;
end;
$$;
revoke all on function public.check_slot(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.create_booking(p_shop uuid, p_customer uuid, p_service uuid, p_staff uuid, p_starts_at timestamptz)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  svc public.services;
  ends timestamptz;
  pending boolean;
  result public.bookings;
  attempt int := 0;
begin
  select * into shop from public.shops where id = p_shop and active and type in ('salon', 'barber');
  if not found then
    raise exception 'shop not bookable' using errcode = 'P0001';
  end if;
  select * into svc from public.services where id = p_service and shop_id = p_shop and active;
  if not found then
    raise exception 'service unavailable' using errcode = 'P0006';
  end if;
  if not exists (
    select 1 from public.staff_services ss join public.staff st on st.id = ss.staff_id
    where ss.staff_id = p_staff and ss.service_id = p_service and st.shop_id = p_shop and st.active
  ) then
    raise exception 'staff does not offer service' using errcode = 'P0006';
  end if;
  if p_starts_at < now() then
    raise exception 'time already passed' using errcode = 'P0002';
  end if;

  ends := p_starts_at + make_interval(mins => svc.duration_min);
  perform public.check_slot(p_shop, p_staff, p_starts_at, ends);
  update public.bookings set status = 'cancelled'
    where staff_id = p_staff and status = 'pending_payment' and hold_expires_at < now();

  pending := shop.deposits_enabled and svc.deposit_satang > 0;
  loop
    attempt := attempt + 1;
    begin
      insert into public.bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, source, price_satang, deposit_satang, code, hold_expires_at)
      values (
        p_shop, p_customer, p_staff, p_service, p_starts_at, ends,
        case when pending then 'pending_payment'::public.booking_status else 'confirmed'::public.booking_status end,
        'online', svc.price_satang, case when pending then svc.deposit_satang else 0 end,
        public.random_code(6),
        case when pending then now() + make_interval(mins => shop.hold_minutes) end
      )
      returning * into result;
      return result;
    exception when unique_violation then
      if attempt >= 5 then
        raise;
      end if;
    end;
  end loop;
end;
$$;
revoke all on function public.create_booking(uuid, uuid, uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function public.customer_booking_for_change(p_booking uuid, p_customer uuid)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  hours int;
begin
  select * into b from public.bookings where id = p_booking and customer_id = p_customer for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0001';
  end if;
  if b.status not in ('pending_payment', 'confirmed') then
    raise exception 'booking cannot be changed' using errcode = 'P0007';
  end if;
  select cancel_before_hours into hours from public.shops where id = b.shop_id;
  if b.starts_at - now() < make_interval(hours => hours) then
    raise exception 'too late to change' using errcode = 'P0008';
  end if;
  return b;
end;
$$;
revoke all on function public.customer_booking_for_change(uuid, uuid) from public, anon, authenticated;

create or replace function public.reschedule_booking(p_booking uuid, p_customer uuid, p_starts_at timestamptz)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  ends timestamptz;
  result public.bookings;
begin
  b := public.customer_booking_for_change(p_booking, p_customer);
  if p_starts_at < now() then
    raise exception 'time already passed' using errcode = 'P0002';
  end if;
  ends := p_starts_at + (b.ends_at - b.starts_at);
  perform public.check_slot(b.shop_id, b.staff_id, p_starts_at, ends);
  update public.bookings set starts_at = p_starts_at, ends_at = ends where id = b.id returning * into result;
  return result;
end;
$$;
revoke all on function public.reschedule_booking(uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function public.cancel_booking(p_booking uuid, p_customer uuid)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  result public.bookings;
begin
  b := public.customer_booking_for_change(p_booking, p_customer);
  update public.bookings set status = 'cancelled' where id = b.id returning * into result;
  return result;
end;
$$;
revoke all on function public.cancel_booking(uuid, uuid) from public, anon, authenticated;

create or replace function public.cancel_order(p_order uuid, p_customer uuid)
returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  result public.orders;
begin
  select * into o from public.orders where id = p_order and customer_id = p_customer for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0001';
  end if;
  if o.status not in ('pending_payment', 'wait') then
    raise exception 'order cannot be cancelled' using errcode = 'P0007';
  end if;
  update public.orders set status = 'cancelled' where id = o.id returning * into result;
  return result;
end;
$$;
revoke all on function public.cancel_order(uuid, uuid) from public, anon, authenticated;

create or replace function public.track_visits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.customer_id is null or new.status = old.status then
    return new;
  end if;
  if new.status = 'completed' then
    update public.customers set visit_count = visit_count + 1 where id = new.customer_id;
  elsif old.status = 'completed' then
    update public.customers set visit_count = greatest(visit_count - 1, 0) where id = new.customer_id;
  end if;
  return new;
end;
$$;
create trigger bookings_track_visits after update on public.bookings for each row execute function public.track_visits();

create or replace function public.staff_busy(p_staff uuid, p_from timestamptz, p_to timestamptz, p_ignore uuid default null)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.starts_at, b.ends_at from public.bookings b
  where b.staff_id = p_staff
    and b.id is distinct from p_ignore
    and b.status in ('pending_payment', 'confirmed', 'arrived', 'completed')
    and not (b.status = 'pending_payment' and b.hold_expires_at < now())
    and b.starts_at < p_to and b.ends_at > p_from
  union all
  select lower(t.period), upper(t.period) from public.staff_time_off t
  where t.staff_id = p_staff and t.period && tstzrange(p_from, p_to, '[)');
$$;
revoke all on function public.staff_busy(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
