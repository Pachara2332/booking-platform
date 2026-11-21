alter table public.orders add column source public.booking_source not null default 'online';
alter table public.orders alter column customer_id drop not null;
alter table public.orders add constraint orders_customer_or_walkin check (source = 'walkin' or customer_id is not null);

create table public.order_counter_payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  order_id uuid not null,
  method text not null check (method in ('cash', 'promptpay')),
  amount_satang int not null check (amount_satang > 0),
  received_satang int,
  change_satang int generated always as (received_satang - amount_satang) stored,
  recorded_by uuid not null,
  created_at timestamptz not null default now(),
  check ((method = 'cash') = (received_satang is not null)),
  check (received_satang is null or received_satang >= amount_satang),
  foreign key (order_id, shop_id) references public.orders (id, shop_id) on delete cascade
);
create index order_counter_payments_order_idx on public.order_counter_payments (order_id);
create index order_counter_payments_shop_idx on public.order_counter_payments (shop_id, created_at);

alter table public.order_counter_payments enable row level security;
create policy order_counter_payments_select on public.order_counter_payments for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

create or replace function public.create_counter_order(p_shop uuid, p_items jsonb) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  biz_date date;
  next_no int;
  total int := 0;
  item jsonb;
  menu public.menu_items;
  qty int;
  ids uuid[] := '{}';
  names text[] := '{}';
  qtys int[] := '{}';
  prices int[] := '{}';
  result public.orders;
begin
  select * into shop from public.shops where id = p_shop and active and type = 'food';
  if not found or not public.is_member(p_shop, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'order has no items' using errcode = '22023';
  end if;

  for item in select * from jsonb_array_elements(p_items) loop
    qty := (item ->> 'qty')::int;
    if qty is null or qty not between 1 and 50 then
      raise exception 'invalid quantity' using errcode = '22023';
    end if;
    select * into menu from public.menu_items
      where id = (item ->> 'menu_item_id')::uuid and shop_id = p_shop and active and not sold_out;
    if not found then
      raise exception 'menu item % unavailable', item ->> 'menu_item_id' using errcode = 'P0004';
    end if;
    ids := ids || menu.id;
    names := names || menu.name;
    qtys := qtys || qty;
    prices := prices || menu.price_satang;
    total := total + qty * menu.price_satang;
  end loop;

  biz_date := (now() at time zone shop.timezone)::date;
  perform pg_advisory_xact_lock(hashtextextended(p_shop::text || biz_date::text, 1));
  select coalesce(max(queue_no), 0) + 1 into next_no from public.orders
    where shop_id = p_shop and business_date = biz_date;

  insert into public.orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, total_satang, source)
  values (
    p_shop, null, biz_date, next_no, now(),
    case when total = 0 then 'wait'::public.order_status else 'pending_payment'::public.order_status end,
    'prepaid', total, 'walkin'
  )
  returning * into result;

  insert into public.order_items (shop_id, order_id, menu_item_id, name_snapshot, qty, unit_price_satang)
  select p_shop, result.id, line.id, line.name, line.qty, line.price
  from unnest(ids, names, qtys, prices) as line(id, name, qty, price);

  return result;
end;
$$;
revoke all on function public.create_counter_order(uuid, jsonb) from public, anon;
grant execute on function public.create_counter_order(uuid, jsonb) to authenticated;

create or replace function public.record_counter_payment(p_order uuid, p_method text, p_amount int, p_received int default null) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  ord public.orders;
  paid int;
begin
  select * into ord from public.orders where id = p_order for update;
  if not found or ord.source <> 'walkin' or not public.is_member(ord.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if ord.status <> 'pending_payment' then
    raise exception 'order is not awaiting payment' using errcode = 'P0007';
  end if;
  select coalesce(sum(amount_satang), 0) into paid from public.order_counter_payments where order_id = ord.id;
  if p_amount is null or p_amount <= 0 or p_amount > ord.total_satang - paid then
    raise exception 'amount exceeds balance' using errcode = 'P0026';
  end if;
  insert into public.order_counter_payments (shop_id, order_id, method, amount_satang, received_satang, recorded_by)
  values (ord.shop_id, ord.id, p_method, p_amount, case when p_method = 'cash' then coalesce(p_received, p_amount) end, auth.uid());
  if paid + p_amount >= ord.total_satang then
    update public.orders set status = 'wait' where id = ord.id returning * into ord;
  end if;
  return ord;
end;
$$;
revoke all on function public.record_counter_payment(uuid, text, int, int) from public, anon;
grant execute on function public.record_counter_payment(uuid, text, int, int) to authenticated;

create or replace function public.cancel_counter_order(p_order uuid) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  ord public.orders;
begin
  select * into ord from public.orders where id = p_order for update;
  if not found or ord.source <> 'walkin' or not public.is_member(ord.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if ord.status <> 'pending_payment' then
    raise exception 'order is not awaiting payment' using errcode = 'P0007';
  end if;
  update public.orders set status = 'cancelled' where id = ord.id returning * into ord;
  return ord;
end;
$$;
revoke all on function public.cancel_counter_order(uuid) from public, anon;
grant execute on function public.cancel_counter_order(uuid) to authenticated;

create or replace function public.order_line_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  customer_line text;
  shop_line text;
  event_payload jsonb;
begin
  select line_user_id into customer_line from public.customers where id = new.customer_id and shop_id = new.shop_id;
  select line_notify_user_id into shop_line from public.shops where id = new.shop_id;
  event_payload := jsonb_build_object('orderId', new.id, 'queueNo', new.queue_no, 'pickupAt', new.pickup_at);
  if new.source = 'online' and new.status = 'wait' and (tg_op = 'INSERT' or old.status = 'pending_payment') then
    perform public.enqueue_line_notification(new.shop_id, shop_line, 'shop_order_new', event_payload);
  end if;
  if tg_op = 'UPDATE' and new.status = 'ready' and old.status <> 'ready' then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'order_ready', event_payload);
  end if;
  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status in ('wait', 'cooking', 'ready') then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'order_cancelled', event_payload);
  end if;
  return new;
end;
$$;
