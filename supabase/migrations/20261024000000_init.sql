create extension if not exists btree_gist;

create type public.shop_type as enum ('salon', 'barber', 'food');
create type public.member_role as enum ('owner', 'staff', 'kitchen');
create type public.booking_status as enum ('pending_payment', 'confirmed', 'arrived', 'completed', 'no_show', 'cancelled');
create type public.booking_source as enum ('online', 'walkin');
create type public.order_status as enum ('pending_payment', 'wait', 'cooking', 'ready', 'picked', 'cancelled');
create type public.pay_method as enum ('shop', 'prepaid');
create type public.payment_status as enum ('pending', 'verified', 'rejected', 'refund_pending', 'refunded');
create type public.outbox_status as enum ('pending', 'sent', 'failed');

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  type public.shop_type not null,
  name text not null check (char_length(name) between 1 and 100),
  timezone text not null default 'Asia/Bangkok',
  theme jsonb not null default '{}'::jsonb,
  promptpay_id text,
  cancel_before_hours int not null default 2 check (cancel_before_hours between 0 and 168),
  hold_minutes int not null default 15 check (hold_minutes between 5 and 120),
  line_channel_id text,
  line_token_secret_id uuid,
  liff_id text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger shops_updated_at before update on public.shops for each row execute function public.set_updated_at();

create table public.platform_admins (
  user_id uuid primary key references auth.users on delete cascade
);

create table public.shop_members (
  shop_id uuid not null references public.shops on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (shop_id, user_id)
);
create index shop_members_user_idx on public.shop_members (user_id);

create table public.opening_hours (
  shop_id uuid not null references public.shops on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens time not null,
  closes time not null,
  primary key (shop_id, weekday),
  check (closes > opens)
);

create table public.shop_closures (
  shop_id uuid not null references public.shops on delete cascade,
  day date not null,
  reason text,
  primary key (shop_id, day)
);

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  title text,
  active boolean not null default true,
  sort int not null default 0,
  unique (id, shop_id)
);
create index staff_shop_idx on public.staff (shop_id);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text,
  duration_min int not null check (duration_min between 5 and 600),
  price_satang int not null check (price_satang >= 0),
  deposit_satang int not null default 0,
  active boolean not null default true,
  sort int not null default 0,
  unique (id, shop_id),
  check (deposit_satang between 0 and price_satang)
);
create index services_shop_idx on public.services (shop_id);

create table public.staff_services (
  shop_id uuid not null,
  staff_id uuid not null,
  service_id uuid not null,
  primary key (staff_id, service_id),
  foreign key (staff_id, shop_id) references public.staff (id, shop_id) on delete cascade,
  foreign key (service_id, shop_id) references public.services (id, shop_id) on delete cascade
);

create table public.staff_time_off (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  staff_id uuid not null,
  period tstzrange not null,
  reason text,
  foreign key (staff_id, shop_id) references public.staff (id, shop_id) on delete cascade
);
create index staff_time_off_idx on public.staff_time_off using gist (staff_id, period);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  line_user_id text not null,
  display_name text,
  phone text,
  note text,
  visit_count int not null default 0,
  created_at timestamptz not null default now(),
  unique (shop_id, line_user_id),
  unique (id, shop_id)
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  customer_id uuid,
  staff_id uuid not null,
  service_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.booking_status not null default 'pending_payment',
  source public.booking_source not null default 'online',
  walkin_name text,
  price_satang int not null check (price_satang >= 0),
  deposit_satang int not null default 0 check (deposit_satang >= 0),
  code text not null,
  hold_expires_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, code),
  unique (id, shop_id),
  check (ends_at > starts_at),
  check (source = 'walkin' or customer_id is not null),
  foreign key (customer_id, shop_id) references public.customers (id, shop_id),
  foreign key (staff_id, shop_id) references public.staff (id, shop_id),
  foreign key (service_id, shop_id) references public.services (id, shop_id),
  constraint bookings_no_overlap exclude using gist (
    staff_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('pending_payment', 'confirmed', 'arrived', 'completed'))
);
create index bookings_shop_time_idx on public.bookings (shop_id, starts_at);
create index bookings_hold_idx on public.bookings (hold_expires_at) where status = 'pending_payment';
create trigger bookings_updated_at before update on public.bookings for each row execute function public.set_updated_at();

create table public.waitlist (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  staff_id uuid not null,
  customer_id uuid not null,
  day date not null,
  created_at timestamptz not null default now(),
  unique (staff_id, customer_id, day),
  foreign key (staff_id, shop_id) references public.staff (id, shop_id) on delete cascade,
  foreign key (customer_id, shop_id) references public.customers (id, shop_id) on delete cascade
);

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text,
  price_satang int not null check (price_satang >= 0),
  sold_out boolean not null default false,
  active boolean not null default true,
  sort int not null default 0,
  unique (id, shop_id)
);
create index menu_items_shop_idx on public.menu_items (shop_id);

create table public.pickup_settings (
  shop_id uuid primary key references public.shops on delete cascade,
  interval_min int not null default 15 check (interval_min between 5 and 120),
  capacity int not null default 3 check (capacity between 1 and 500),
  lead_min int not null default 20 check (lead_min between 0 and 1440)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  customer_id uuid not null,
  business_date date not null,
  queue_no int not null,
  pickup_at timestamptz not null,
  status public.order_status not null default 'wait',
  pay_method public.pay_method not null,
  notes text[] not null default '{}',
  total_satang int not null check (total_satang >= 0),
  hold_expires_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, business_date, queue_no),
  unique (id, shop_id),
  foreign key (customer_id, shop_id) references public.customers (id, shop_id)
);
create index orders_shop_pickup_idx on public.orders (shop_id, pickup_at);
create trigger orders_updated_at before update on public.orders for each row execute function public.set_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  order_id uuid not null,
  menu_item_id uuid not null,
  name_snapshot text not null,
  qty int not null check (qty between 1 and 50),
  unit_price_satang int not null check (unit_price_satang >= 0),
  foreign key (order_id, shop_id) references public.orders (id, shop_id) on delete cascade,
  foreign key (menu_item_id, shop_id) references public.menu_items (id, shop_id)
);
create index order_items_order_idx on public.order_items (order_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  booking_id uuid,
  order_id uuid,
  expected_satang int not null check (expected_satang > 0),
  paid_satang int,
  status public.payment_status not null default 'pending',
  slip_path text,
  slip_trans_ref text unique,
  provider text,
  provider_response jsonb,
  reject_reason text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((booking_id is null) <> (order_id is null)),
  foreign key (booking_id, shop_id) references public.bookings (id, shop_id),
  foreign key (order_id, shop_id) references public.orders (id, shop_id)
);
create index payments_shop_idx on public.payments (shop_id, created_at);
create trigger payments_updated_at before update on public.payments for each row execute function public.set_updated_at();

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null,
  customer_id uuid not null,
  booking_id uuid unique,
  order_id uuid unique,
  stars smallint not null check (stars between 1 and 5),
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  check ((booking_id is null) <> (order_id is null)),
  foreign key (customer_id, shop_id) references public.customers (id, shop_id),
  foreign key (booking_id, shop_id) references public.bookings (id, shop_id),
  foreign key (order_id, shop_id) references public.orders (id, shop_id)
);

create table public.notifications_outbox (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  to_line_user_id text not null,
  template text not null,
  payload jsonb not null default '{}'::jsonb,
  status public.outbox_status not null default 'pending',
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now()
);
create index outbox_pending_idx on public.notifications_outbox (next_attempt_at) where status = 'pending';

create table public.audit_log (
  id bigint generated always as identity primary key,
  shop_id uuid references public.shops on delete cascade,
  actor uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  data jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_shop_idx on public.audit_log (shop_id, created_at);

create or replace function public.check_booking_transition() returns trigger
language plpgsql as $$
declare
  allowed text[];
begin
  if new.status = old.status then
    if (new.starts_at, new.ends_at, new.staff_id) is distinct from (old.starts_at, old.ends_at, old.staff_id)
       and old.status not in ('pending_payment', 'confirmed') then
      raise exception 'booking % cannot be rescheduled in status %', old.id, old.status using errcode = 'P0001';
    end if;
    return new;
  end if;
  allowed := case old.status
    when 'pending_payment' then array['confirmed', 'cancelled']
    when 'confirmed' then array['arrived', 'no_show', 'cancelled']
    when 'arrived' then array['completed', 'confirmed']
    when 'completed' then array['arrived']
    when 'no_show' then array['confirmed']
    else array[]::text[]
  end;
  if not (new.status::text = any(allowed)) then
    raise exception 'booking transition % -> % not allowed', old.status, new.status using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' then
    new.cancelled_at = now();
  end if;
  return new;
end;
$$;
create trigger bookings_transition before update on public.bookings for each row execute function public.check_booking_transition();

create or replace function public.check_order_transition() returns trigger
language plpgsql as $$
declare
  allowed text[];
begin
  if new.status = old.status then
    return new;
  end if;
  allowed := case old.status
    when 'pending_payment' then array['wait', 'cancelled']
    when 'wait' then array['cooking', 'cancelled']
    when 'cooking' then array['ready', 'wait']
    when 'ready' then array['picked', 'cooking']
    when 'picked' then array['ready']
    else array[]::text[]
  end;
  if not (new.status::text = any(allowed)) then
    raise exception 'order transition % -> % not allowed', old.status, new.status using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' then
    new.cancelled_at = now();
  end if;
  return new;
end;
$$;
create trigger orders_transition before update on public.orders for each row execute function public.check_order_transition();

create or replace function public.is_member(p_shop uuid, p_roles public.member_role[] default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.shop_members m
    where m.shop_id = p_shop and m.user_id = auth.uid() and (p_roles is null or m.role = any(p_roles))
  ) or exists (select 1 from public.platform_admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_member(uuid, public.member_role[]) from public;
grant execute on function public.is_member(uuid, public.member_role[]) to authenticated;

create or replace function public.release_expired_holds() returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
  m int;
begin
  update public.bookings set status = 'cancelled'
    where status = 'pending_payment' and hold_expires_at < now();
  get diagnostics n = row_count;
  update public.orders set status = 'cancelled'
    where status = 'pending_payment' and hold_expires_at < now();
  get diagnostics m = row_count;
  return n + m;
end;
$$;
revoke all on function public.release_expired_holds() from public, anon, authenticated;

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
  tz text;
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
  select timezone into tz from public.shops where id = p_shop and active and type = 'food';
  if tz is null then
    raise exception 'shop % is not an active food shop', p_shop using errcode = 'P0001';
  end if;
  if p_pickup_at < now() + make_interval(mins => cfg.lead_min) then
    raise exception 'pickup time too soon' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'order has no items' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_shop::text || p_pickup_at::text, 0));
  update public.orders set status = 'cancelled'
    where shop_id = p_shop and status = 'pending_payment' and hold_expires_at < now();
  select count(*) into active_count from public.orders
    where shop_id = p_shop and pickup_at = p_pickup_at and status <> 'cancelled';
  if active_count >= cfg.capacity then
    raise exception 'pickup slot full' using errcode = 'P0003';
  end if;

  biz_date := (p_pickup_at at time zone tz)::date;
  perform pg_advisory_xact_lock(hashtextextended(p_shop::text || biz_date::text, 1));
  select coalesce(max(queue_no), 0) + 1 into next_no from public.orders
    where shop_id = p_shop and business_date = biz_date;

  insert into public.orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, notes, total_satang, hold_expires_at)
  values (
    p_shop, p_customer, biz_date, next_no, p_pickup_at,
    case when p_pay_method = 'prepaid' then 'pending_payment'::public.order_status else 'wait'::public.order_status end,
    p_pay_method, coalesce(p_notes, '{}'), 0,
    case when p_pay_method = 'prepaid' then now() + make_interval(mins => (select hold_minutes from public.shops where id = p_shop)) end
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
revoke all on function public.create_order(uuid, uuid, timestamptz, public.pay_method, text[], jsonb) from public, anon, authenticated;

alter table public.shops enable row level security;
alter table public.platform_admins enable row level security;
alter table public.shop_members enable row level security;
alter table public.opening_hours enable row level security;
alter table public.shop_closures enable row level security;
alter table public.staff enable row level security;
alter table public.services enable row level security;
alter table public.staff_services enable row level security;
alter table public.staff_time_off enable row level security;
alter table public.customers enable row level security;
alter table public.bookings enable row level security;
alter table public.waitlist enable row level security;
alter table public.menu_items enable row level security;
alter table public.pickup_settings enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.reviews enable row level security;
alter table public.notifications_outbox enable row level security;
alter table public.audit_log enable row level security;

create policy shops_select on public.shops for select to authenticated using (public.is_member(id));
create policy shops_update on public.shops for update to authenticated
  using (public.is_member(id, array['owner']::public.member_role[]))
  with check (public.is_member(id, array['owner']::public.member_role[]));

create policy members_select on public.shop_members for select to authenticated using (public.is_member(shop_id));

create policy opening_hours_select on public.opening_hours for select to authenticated using (public.is_member(shop_id));
create policy opening_hours_write on public.opening_hours for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy closures_select on public.shop_closures for select to authenticated using (public.is_member(shop_id));
create policy closures_write on public.shop_closures for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy staff_select on public.staff for select to authenticated using (public.is_member(shop_id));
create policy staff_write on public.staff for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy services_select on public.services for select to authenticated using (public.is_member(shop_id));
create policy services_write on public.services for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy staff_services_select on public.staff_services for select to authenticated using (public.is_member(shop_id));
create policy staff_services_write on public.staff_services for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy time_off_select on public.staff_time_off for select to authenticated using (public.is_member(shop_id));
create policy time_off_write on public.staff_time_off for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy customers_select on public.customers for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy customers_update on public.customers for update to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

create policy bookings_select on public.bookings for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy bookings_insert_walkin on public.bookings for insert to authenticated
  with check (source = 'walkin' and status = 'confirmed' and public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy bookings_update on public.bookings for update to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

create policy waitlist_select on public.waitlist for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

create policy menu_select on public.menu_items for select to authenticated using (public.is_member(shop_id));
create policy menu_write on public.menu_items for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));
create policy menu_kitchen_soldout on public.menu_items for update to authenticated
  using (public.is_member(shop_id, array['kitchen']::public.member_role[]))
  with check (public.is_member(shop_id, array['kitchen']::public.member_role[]));

create policy pickup_select on public.pickup_settings for select to authenticated using (public.is_member(shop_id));
create policy pickup_write on public.pickup_settings for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy orders_select on public.orders for select to authenticated using (public.is_member(shop_id));
create policy orders_update on public.orders for update to authenticated
  using (public.is_member(shop_id))
  with check (public.is_member(shop_id));

create policy order_items_select on public.order_items for select to authenticated using (public.is_member(shop_id));

create policy payments_select on public.payments for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy payments_update on public.payments for update to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy reviews_select on public.reviews for select to authenticated using (public.is_member(shop_id));

create policy outbox_select on public.notifications_outbox for select to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]));

create policy audit_select on public.audit_log for select to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]));

create or replace function public.guard_member_updates() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'service_role' or exists (select 1 from public.platform_admins a where a.user_id = auth.uid()) then
    return new;
  end if;
  if tg_table_name = 'menu_items' then
    if not public.is_member(new.shop_id, array['owner']::public.member_role[])
       and (to_jsonb(new) - 'sold_out') is distinct from (to_jsonb(old) - 'sold_out') then
      raise exception 'kitchen can only change sold_out' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'orders' then
    if (to_jsonb(new) - array['status', 'cancelled_at', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'cancelled_at', 'updated_at']) then
      raise exception 'members can only change order status' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'bookings' then
    if (to_jsonb(new) - array['status', 'starts_at', 'ends_at', 'staff_id', 'cancelled_at', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'starts_at', 'ends_at', 'staff_id', 'cancelled_at', 'updated_at']) then
      raise exception 'members can only change booking status or time' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'payments' then
    if (to_jsonb(new) - array['status', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'updated_at'])
       or not (old.status in ('verified', 'refund_pending') and new.status in ('refund_pending', 'refunded')) then
      raise exception 'members can only mark verified payments as refunded' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'shops' then
    if (new.slug, new.type, new.active, new.line_token_secret_id) is distinct from (old.slug, old.type, old.active, old.line_token_secret_id) then
      raise exception 'only platform admin can change slug, type, active or LINE token' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger menu_items_guard before update on public.menu_items for each row execute function public.guard_member_updates();
create trigger orders_guard before update on public.orders for each row execute function public.guard_member_updates();
create trigger shops_guard before update on public.shops for each row execute function public.guard_member_updates();
create trigger bookings_guard before update on public.bookings for each row execute function public.guard_member_updates();
create trigger payments_guard before update on public.payments for each row execute function public.guard_member_updates();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('slips', 'slips', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/heic']);

create policy slips_member_read on storage.objects for select to authenticated
  using (
    bucket_id = 'slips'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role in ('owner', 'staff')
    )
  );
