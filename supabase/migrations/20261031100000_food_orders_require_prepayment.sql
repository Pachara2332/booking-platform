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
  if p_pay_method is distinct from 'prepaid'::public.pay_method then
    raise exception 'food orders require prepayment' using errcode = 'P0013';
  end if;
  if not shop.deposits_enabled then
    raise exception 'food shop online payment is not configured' using errcode = 'P0014';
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
    'pending_payment',
    'prepaid', coalesce(p_notes, '{}'), 0,
    now() + make_interval(mins => shop.hold_minutes)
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
grant execute on function public.create_order(uuid, uuid, timestamptz, public.pay_method, text[], jsonb) to service_role;
