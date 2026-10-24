alter table public.shops
  add column slot_step_min int not null default 30 check (slot_step_min in (5, 10, 15, 20, 30, 60)),
  add column booking_lead_min int not null default 30 check (booking_lead_min between 0 and 1440),
  add column booking_days_ahead int not null default 30 check (booking_days_ahead between 1 and 180),
  add column max_active_per_customer int not null default 3 check (max_active_per_customer between 1 and 50);

alter table public.customers
  add column consented_at timestamptz,
  add column consent_version text;

create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits int not null
);
alter table public.rate_limits enable row level security;

create or replace function public.hit_rate_limit(p_key text, p_window_sec int, p_max int) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  current_hits int;
begin
  insert into public.rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start < now() - make_interval(secs => p_window_sec) then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - make_interval(secs => p_window_sec) then now() else r.window_start end
  returning hits into current_hits;
  return current_hits <= p_max;
end;
$$;
revoke all on function public.hit_rate_limit(text, int, int) from public, anon, authenticated;

drop function public.upsert_customer(uuid, text, text, text);
create or replace function public.upsert_customer(p_shop uuid, p_line_user_id text, p_name text, p_phone text, p_consent_version text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  result uuid;
begin
  if p_consent_version is null or p_consent_version = '' then
    raise exception 'consent required' using errcode = 'P0001';
  end if;
  insert into public.customers (shop_id, line_user_id, display_name, phone, consented_at, consent_version)
  values (p_shop, p_line_user_id, nullif(trim(p_name), ''), nullif(trim(p_phone), ''), now(), p_consent_version)
  on conflict (shop_id, line_user_id) do update
    set display_name = coalesce(excluded.display_name, public.customers.display_name),
        phone = coalesce(excluded.phone, public.customers.phone),
        consented_at = excluded.consented_at,
        consent_version = excluded.consent_version
  returning id into result;
  return result;
end;
$$;
revoke all on function public.upsert_customer(uuid, text, text, text, text) from public, anon, authenticated;

create or replace function public.check_booking_window(p_shop uuid, p_starts timestamptz) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  shop public.shops;
  local_start timestamp;
  oh public.opening_hours;
  minutes_from_open numeric;
begin
  select * into shop from public.shops where id = p_shop;
  local_start := p_starts at time zone shop.timezone;
  if p_starts < now() + make_interval(mins => shop.booking_lead_min) then
    raise exception 'time already passed or too soon' using errcode = 'P0002';
  end if;
  if local_start::date > (now() at time zone shop.timezone)::date + shop.booking_days_ahead then
    raise exception 'too far ahead' using errcode = 'P0009';
  end if;
  select * into oh from public.opening_hours where shop_id = p_shop and weekday = extract(dow from local_start)::smallint;
  minutes_from_open := extract(epoch from (local_start::time - oh.opens)) / 60;
  if not found or minutes_from_open < 0 or mod(minutes_from_open, shop.slot_step_min) <> 0 then
    raise exception 'start time not on the booking grid' using errcode = 'P0010';
  end if;
end;
$$;
revoke all on function public.check_booking_window(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.check_staff_offers(p_shop uuid, p_staff uuid, p_service uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.staff_services ss
    join public.staff st on st.id = ss.staff_id
    join public.services sv on sv.id = ss.service_id
    where ss.staff_id = p_staff and ss.service_id = p_service and st.shop_id = p_shop and st.active and sv.active
  ) then
    raise exception 'staff does not offer service' using errcode = 'P0006';
  end if;
end;
$$;
revoke all on function public.check_staff_offers(uuid, uuid, uuid) from public, anon, authenticated;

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
  perform public.check_staff_offers(p_shop, p_staff, p_service);
  ends := p_starts_at + make_interval(mins => svc.duration_min);
  perform public.check_slot(p_shop, p_staff, p_starts_at, ends);
  perform public.check_booking_window(p_shop, p_starts_at);

  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 2));
  if (select count(*) from public.bookings
      where customer_id = p_customer and status in ('pending_payment', 'confirmed') and starts_at > now()
        and not (status = 'pending_payment' and hold_expires_at < now())) >= shop.max_active_per_customer then
    raise exception 'too many active bookings' using errcode = 'P0011';
  end if;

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

create or replace function public.reschedule_booking(p_booking uuid, p_customer uuid, p_starts_at timestamptz)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  ends timestamptz;
  result public.bookings;
begin
  b := public.customer_booking_for_change(p_booking, p_customer);
  perform public.check_staff_offers(b.shop_id, b.staff_id, b.service_id);
  ends := p_starts_at + (b.ends_at - b.starts_at);
  perform public.check_slot(b.shop_id, b.staff_id, p_starts_at, ends);
  perform public.check_booking_window(b.shop_id, p_starts_at);
  update public.bookings set starts_at = p_starts_at, ends_at = ends where id = b.id returning * into result;
  return result;
end;
$$;

create or replace function public.check_pickup(p_shop uuid, p_pickup timestamptz, p_interval int) returns void
language plpgsql stable security definer set search_path = public as $$
declare
  shop public.shops;
  local_at timestamp;
  oh public.opening_hours;
  minutes_from_open numeric;
begin
  select * into shop from public.shops where id = p_shop;
  local_at := p_pickup at time zone shop.timezone;
  if local_at::date > (now() at time zone shop.timezone)::date + shop.booking_days_ahead then
    raise exception 'too far ahead' using errcode = 'P0009';
  end if;
  if exists (select 1 from public.shop_closures where shop_id = p_shop and day = local_at::date) then
    raise exception 'shop closed' using errcode = 'P0005';
  end if;
  select * into oh from public.opening_hours where shop_id = p_shop and weekday = extract(dow from local_at)::smallint;
  if not found or local_at::time < oh.opens or (local_at + make_interval(mins => p_interval))::time > oh.closes
     or (local_at + make_interval(mins => p_interval))::date <> local_at::date then
    raise exception 'outside opening hours' using errcode = 'P0005';
  end if;
  minutes_from_open := extract(epoch from (local_at::time - oh.opens)) / 60;
  if mod(minutes_from_open, p_interval) <> 0 then
    raise exception 'pickup time not on the grid' using errcode = 'P0010';
  end if;
end;
$$;
revoke all on function public.check_pickup(uuid, timestamptz, int) from public, anon, authenticated;

create or replace function public.create_order(
  p_shop uuid,
  p_customer uuid,
  p_pickup_at timestamptz,
  p_pay_method public.pay_method,
  p_notes text[],
  p_items jsonb
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  cfg public.pickup_settings;
  shop public.shops;
  biz_date date;
  active_count int;
  next_no int;
  total int := 0;
  item jsonb;
  menu public.menu_items;
  qty int;
  result public.orders;
begin
  select * into cfg from public.pickup_settings where shop_id = p_shop;
  if not found then
    raise exception 'shop % has no pickup settings', p_shop using errcode = 'P0001';
  end if;
  select * into shop from public.shops where id = p_shop and active and type = 'food';
  if not found then
    raise exception 'shop % is not an active food shop', p_shop using errcode = 'P0001';
  end if;
  if p_pickup_at < now() + make_interval(mins => cfg.lead_min) then
    raise exception 'pickup time too soon' using errcode = 'P0002';
  end if;
  perform public.check_pickup(p_shop, p_pickup_at, cfg.interval_min);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'order has no items' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 3));
  if (select count(*) from public.orders
      where customer_id = p_customer and status in ('pending_payment', 'wait', 'cooking', 'ready')
        and not (status = 'pending_payment' and hold_expires_at < now())) >= shop.max_active_per_customer then
    raise exception 'too many active orders' using errcode = 'P0011';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_shop::text || p_pickup_at::text, 0));
  update public.orders set status = 'cancelled'
    where shop_id = p_shop and status = 'pending_payment' and hold_expires_at < now();
  select count(*) into active_count from public.orders
    where shop_id = p_shop and pickup_at = p_pickup_at and status <> 'cancelled';
  if active_count >= cfg.capacity then
    raise exception 'pickup slot full' using errcode = 'P0003';
  end if;

  biz_date := (p_pickup_at at time zone shop.timezone)::date;
  perform pg_advisory_xact_lock(hashtextextended(p_shop::text || biz_date::text, 1));
  select coalesce(max(queue_no), 0) + 1 into next_no from public.orders
    where shop_id = p_shop and business_date = biz_date;

  insert into public.orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, notes, total_satang, hold_expires_at)
  values (
    p_shop, p_customer, biz_date, next_no, p_pickup_at,
    case when p_pay_method = 'prepaid' then 'pending_payment'::public.order_status else 'wait'::public.order_status end,
    p_pay_method, coalesce(p_notes, '{}'), 0,
    case when p_pay_method = 'prepaid' then now() + make_interval(mins => shop.hold_minutes) end
  )
  returning * into result;

  for item in select * from jsonb_array_elements(p_items) loop
    qty := (item ->> 'qty')::int;
    select * into menu from public.menu_items
      where id = (item ->> 'menu_item_id')::uuid and shop_id = p_shop and active and not sold_out;
    if not found then
      raise exception 'menu item % unavailable', item ->> 'menu_item_id' using errcode = 'P0004';
    end if;
    insert into public.order_items (shop_id, order_id, menu_item_id, name_snapshot, qty, unit_price_satang)
    values (p_shop, result.id, menu.id, menu.name, qty, menu.price_satang);
    total := total + qty * menu.price_satang;
  end loop;

  update public.orders set total_satang = total where id = result.id returning * into result;
  return result;
end;
$$;
