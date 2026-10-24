alter table public.staff add column weekly_hours_enabled boolean not null default false;

create table public.staff_weekly_hours (
  shop_id uuid not null,
  staff_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),
  opens time not null,
  closes time not null,
  primary key (staff_id, weekday),
  foreign key (staff_id, shop_id) references public.staff (id, shop_id) on delete cascade,
  check (closes > opens)
);
alter table public.staff_weekly_hours enable row level security;
create policy staff_weekly_hours_select on public.staff_weekly_hours for select to authenticated using (public.is_member(shop_id));

create or replace function public.set_staff_weekly_hours(p_staff uuid, p_enabled boolean, p_days jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_shop uuid;
  v_booking public.bookings;
begin
  select shop_id into v_shop from public.staff where id = p_staff for update;
  if v_shop is null or not public.is_member(v_shop, array['owner']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_days) <> 'array' then
    raise exception 'invalid weekly hours' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_days) as x(day)
    where (day ->> 'weekday')::int not between 0 and 6
       or (day ->> 'opens')::time >= (day ->> 'closes')::time
  ) or (select count(*) from jsonb_array_elements(p_days)) <> (select count(distinct (day ->> 'weekday')::int) from jsonb_array_elements(p_days) as x(day)) then
    raise exception 'invalid weekly hours' using errcode = 'P0001';
  end if;

  delete from public.staff_weekly_hours where staff_id = p_staff;
  if p_enabled then
    insert into public.staff_weekly_hours (shop_id, staff_id, weekday, opens, closes)
    select v_shop, p_staff, (day ->> 'weekday')::smallint, (day ->> 'opens')::time, (day ->> 'closes')::time
    from jsonb_array_elements(p_days) as x(day);
  end if;
  update public.staff set weekly_hours_enabled = p_enabled where id = p_staff;

  for v_booking in
    select * from public.bookings
    where staff_id = p_staff and starts_at > now()
      and status in ('pending_payment', 'confirmed')
      and not (status = 'pending_payment' and hold_expires_at < now())
  loop
    perform public.check_slot(v_booking.shop_id, p_staff, v_booking.starts_at, v_booking.ends_at);
  end loop;
end;
$$;
revoke all on function public.set_staff_weekly_hours(uuid, boolean, jsonb) from public, anon;
grant execute on function public.set_staff_weekly_hours(uuid, boolean, jsonb) to authenticated;

create or replace function public.check_slot(p_shop uuid, p_staff uuid, p_starts timestamptz, p_ends timestamptz)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  tz text;
  local_start timestamp;
  local_end timestamp;
  local_day smallint;
  oh public.opening_hours;
  staff_hours public.staff_weekly_hours;
  configured boolean;
begin
  perform 1 from public.staff where id = p_staff and shop_id = p_shop for share;
  if not found then
    raise exception 'staff unavailable' using errcode = 'P0006';
  end if;
  select timezone into tz from public.shops where id = p_shop;
  local_start := p_starts at time zone tz;
  local_end := p_ends at time zone tz;
  local_day := extract(dow from local_start)::smallint;
  if local_start::date <> (local_end - interval '1 microsecond')::date then
    raise exception 'slot crosses midnight' using errcode = 'P0005';
  end if;
  select * into oh from public.opening_hours where shop_id = p_shop and weekday = local_day;
  if not found or local_start::time < oh.opens or local_end::time > oh.closes then
    raise exception 'outside opening hours' using errcode = 'P0005';
  end if;
  if exists (select 1 from public.shop_closures where shop_id = p_shop and day = local_start::date) then
    raise exception 'shop closed' using errcode = 'P0005';
  end if;
  select weekly_hours_enabled into configured from public.staff where id = p_staff and shop_id = p_shop;
  if configured then
    select * into staff_hours from public.staff_weekly_hours where staff_id = p_staff and weekday = local_day;
    if not found or local_start::time < staff_hours.opens or local_end::time > staff_hours.closes then
      raise exception 'outside staff working hours' using errcode = 'P0005';
    end if;
  end if;
  if exists (select 1 from public.staff_time_off where staff_id = p_staff and period && tstzrange(p_starts, p_ends, '[)')) then
    raise exception 'staff unavailable' using errcode = 'P0005';
  end if;
end;
$$;
revoke all on function public.check_slot(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.create_booking_any_staff(p_shop uuid, p_customer uuid, p_service uuid, p_starts_at timestamptz)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  candidate record;
  result public.bookings;
  found_candidate boolean := false;
begin
  for candidate in
    select st.id from public.staff_services ss
    join public.staff st on st.id = ss.staff_id and st.shop_id = ss.shop_id
    where ss.shop_id = p_shop and ss.service_id = p_service and st.active
    order by st.sort, st.name, st.id
  loop
    found_candidate := true;
    begin
      select * into result from public.create_booking(p_shop, p_customer, p_service, candidate.id, p_starts_at);
      return result;
    exception
      when sqlstate 'P0005' or exclusion_violation then
        null;
    end;
  end loop;
  if not found_candidate then
    raise exception 'service unavailable' using errcode = 'P0006';
  end if;
  raise exception 'no staff available for this slot' using errcode = 'P0005';
end;
$$;
revoke all on function public.create_booking_any_staff(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.create_booking_any_staff(uuid, uuid, uuid, timestamptz) to service_role;

create or replace function public.reschedule_booking_by_shop(p_booking uuid, p_staff uuid, p_starts_at timestamptz)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  result public.bookings;
  ends timestamptz;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0001';
  end if;
  if not public.is_member(b.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if b.status not in ('pending_payment', 'confirmed')
     or (b.status = 'pending_payment' and b.hold_expires_at < now()) then
    raise exception 'booking cannot be rescheduled' using errcode = 'P0007';
  end if;
  if p_starts_at < now() then
    raise exception 'time already passed' using errcode = 'P0002';
  end if;
  perform public.check_staff_offers(b.shop_id, p_staff, b.service_id);
  ends := p_starts_at + (b.ends_at - b.starts_at);
  perform public.check_slot(b.shop_id, p_staff, p_starts_at, ends);
  perform public.check_booking_window(b.shop_id, p_starts_at);
  update public.bookings set staff_id = p_staff, starts_at = p_starts_at, ends_at = ends where id = b.id returning * into result;
  return result;
end;
$$;
revoke all on function public.reschedule_booking_by_shop(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.reschedule_booking_by_shop(uuid, uuid, timestamptz) to authenticated;

create or replace function public.create_walkin_booking(p_shop uuid, p_staff uuid, p_service uuid, p_starts_at timestamptz, p_name text)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  svc public.services;
  result public.bookings;
  ends timestamptz;
begin
  select * into shop from public.shops where id = p_shop and active and type in ('salon', 'barber');
  if not found or not public.is_member(p_shop, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into svc from public.services where id = p_service and shop_id = p_shop and active;
  if not found then
    raise exception 'service unavailable' using errcode = 'P0006';
  end if;
  perform public.check_staff_offers(p_shop, p_staff, p_service);
  if p_starts_at < now() then
    raise exception 'time already passed' using errcode = 'P0002';
  end if;
  ends := p_starts_at + make_interval(mins => svc.duration_min);
  perform public.check_slot(p_shop, p_staff, p_starts_at, ends);
  perform public.check_booking_window(p_shop, p_starts_at);
  insert into public.bookings (shop_id, staff_id, service_id, starts_at, ends_at, status, source, walkin_name, price_satang, code)
  values (p_shop, p_staff, p_service, p_starts_at, ends, 'confirmed', 'walkin', nullif(trim(p_name), ''), svc.price_satang, 'W' || public.random_code(5))
  returning * into result;
  return result;
end;
$$;
revoke all on function public.create_walkin_booking(uuid, uuid, uuid, timestamptz, text) from public, anon;
grant execute on function public.create_walkin_booking(uuid, uuid, uuid, timestamptz, text) to authenticated;
