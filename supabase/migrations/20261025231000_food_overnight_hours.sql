alter table public.opening_hours add column is_24_hours boolean not null default false;
alter table public.opening_hours drop constraint opening_hours_check;
alter table public.opening_hours add constraint opening_hours_schedule_check check (
  (is_24_hours and opens = '00:00'::time and closes = '00:00'::time)
  or (not is_24_hours and opens <> closes)
);

create or replace function public.set_opening_hours(p_shop uuid, p_days jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  shop_type public.shop_type;
begin
  if not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select type into shop_type from public.shops where id = p_shop;
  if shop_type <> 'food' and exists (
    select 1 from jsonb_array_elements(p_days) d
    where coalesce((d ->> 'is_24_hours')::boolean, false)
      or (d ->> 'closes')::time < (d ->> 'opens')::time
  ) then
    raise exception 'overnight hours are only supported for food shops' using errcode = 'P0001';
  end if;
  delete from public.opening_hours where shop_id = p_shop;
  insert into public.opening_hours (shop_id, weekday, opens, closes, is_24_hours)
  select p_shop, (d ->> 'weekday')::smallint, (d ->> 'opens')::time, (d ->> 'closes')::time,
    coalesce((d ->> 'is_24_hours')::boolean, false)
  from jsonb_array_elements(p_days) d;
end;
$$;

create or replace function public.check_pickup(p_shop uuid, p_pickup timestamptz, p_interval int) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  shop public.shops;
  local_start timestamp;
  local_end timestamp;
  schedule_day date;
  window_start timestamp;
  window_end timestamp;
  oh public.opening_hours;
  previous_oh public.opening_hours;
  minutes_from_open numeric;
begin
  select * into shop from public.shops where id = p_shop and active and type = 'food';
  if not found then
    raise exception 'shop is not an active food shop' using errcode = 'P0001';
  end if;
  local_start := p_pickup at time zone shop.timezone;
  local_end := local_start + make_interval(mins => p_interval);
  if local_start::date > (now() at time zone shop.timezone)::date + shop.booking_days_ahead then
    raise exception 'too far ahead' using errcode = 'P0009';
  end if;

  select * into oh from public.opening_hours
    where shop_id = p_shop and weekday = extract(dow from local_start)::smallint;
  if found then
    if oh.is_24_hours then
      schedule_day := local_start::date;
      window_start := schedule_day::timestamp;
      window_end := (schedule_day + 1)::timestamp;
    elsif oh.closes > oh.opens and local_start::time >= oh.opens then
      schedule_day := local_start::date;
      window_start := schedule_day + oh.opens;
      window_end := schedule_day + oh.closes;
    elsif oh.closes < oh.opens and local_start::time >= oh.opens then
      schedule_day := local_start::date;
      window_start := schedule_day + oh.opens;
      window_end := schedule_day + 1 + oh.closes;
    end if;
  end if;

  if schedule_day is null then
    select * into previous_oh from public.opening_hours
      where shop_id = p_shop and weekday = extract(dow from (local_start::date - 1))::smallint;
    if found and not previous_oh.is_24_hours and previous_oh.closes < previous_oh.opens
      and local_start::time < previous_oh.closes then
      schedule_day := local_start::date - 1;
      window_start := schedule_day + previous_oh.opens;
      window_end := local_start::date + previous_oh.closes;
    end if;
  end if;

  if schedule_day is null or local_start < window_start or local_end > window_end then
    raise exception 'outside opening hours' using errcode = 'P0005';
  end if;
  if exists (select 1 from public.shop_closures where shop_id = p_shop and day = schedule_day) then
    raise exception 'shop closed' using errcode = 'P0005';
  end if;
  minutes_from_open := extract(epoch from (local_start - window_start)) / 60;
  if mod(minutes_from_open, p_interval) <> 0 then
    raise exception 'pickup time not on the grid' using errcode = 'P0010';
  end if;
end;
$$;
