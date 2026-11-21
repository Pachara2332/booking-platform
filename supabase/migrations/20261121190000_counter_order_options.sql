create or replace function public.order_line_options(p_shop uuid, p_menu uuid, p_item jsonb, out options jsonb, out extra_satang int, out note text)
language plpgsql stable set search_path = public as $$
declare
  choice_ids uuid[];
begin
  if jsonb_typeof(coalesce(p_item -> 'choice_ids', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_item -> 'note', '""'::jsonb)) <> 'string' then
    raise exception 'invalid item options' using errcode = 'P0001';
  end if;
  choice_ids := array(select jsonb_array_elements_text(coalesce(p_item -> 'choice_ids', '[]'::jsonb))::uuid);
  note := nullif(btrim(p_item ->> 'note'), '');
  if char_length(note) > 140 or cardinality(choice_ids) <> (select count(distinct c) from unnest(choice_ids) c) then
    raise exception 'invalid item options' using errcode = 'P0001';
  end if;
  if (select count(*) from public.menu_option_choices choice
      join public.menu_option_groups grp on grp.id = choice.group_id and grp.shop_id = choice.shop_id
      where choice.id = any(choice_ids) and choice.shop_id = p_shop and grp.menu_item_id = p_menu and not choice.sold_out) <> cardinality(choice_ids) then
    raise exception 'option unavailable for menu item %', p_menu using errcode = 'P0004';
  end if;
  if exists (
    select 1 from public.menu_option_groups grp
    where grp.menu_item_id = p_menu and grp.shop_id = p_shop
      and (select count(*) from public.menu_option_choices choice where choice.group_id = grp.id and choice.id = any(choice_ids))
        not between grp.min_select and grp.max_select
  ) then
    raise exception 'option selection does not match menu item %', p_menu using errcode = 'P0004';
  end if;
  select
    coalesce(jsonb_agg(jsonb_build_object('group', grp.name, 'name', choice.name, 'price_satang', choice.price_delta_satang)
      order by grp.sort, grp.created_at, grp.id, choice.sort, choice.created_at, choice.id), '[]'::jsonb),
    coalesce(sum(choice.price_delta_satang), 0)
  into options, extra_satang
  from public.menu_option_choices choice
  join public.menu_option_groups grp on grp.id = choice.group_id and grp.shop_id = choice.shop_id
  where choice.id = any(choice_ids);
end;
$$;
revoke all on function public.order_line_options(uuid, uuid, jsonb) from public, anon, authenticated;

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
  line record;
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
    where shop_id = p_shop and pickup_at = p_pickup_at and status <> 'cancelled' and source <> 'walkin';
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
    select * into line from public.order_line_options(p_shop, menu.id, item);
    insert into public.order_items (shop_id, order_id, menu_item_id, name_snapshot, qty, unit_price_satang, options, note)
    values (p_shop, result.id, menu.id, menu.name, qty, menu.price_satang + line.extra_satang, line.options, line.note);
    total := total + qty * (menu.price_satang + line.extra_satang);
  end loop;

  update public.orders set total_satang = total where id = result.id returning * into result;
  return result;
end;
$$;

revoke all on function public.create_order(uuid, uuid, timestamptz, public.pay_method, text[], jsonb) from public, anon, authenticated;
grant execute on function public.create_order(uuid, uuid, timestamptz, public.pay_method, text[], jsonb) to service_role;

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
  line record;
  ids uuid[] := '{}';
  names text[] := '{}';
  qtys int[] := '{}';
  prices int[] := '{}';
  line_options jsonb[] := '{}';
  line_notes text[] := '{}';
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
    select * into line from public.order_line_options(p_shop, menu.id, item);
    ids := ids || menu.id;
    names := names || menu.name;
    qtys := qtys || qty;
    prices := prices || (menu.price_satang + line.extra_satang);
    line_options := array_append(line_options, line.options);
    line_notes := array_append(line_notes, line.note);
    total := total + qty * (menu.price_satang + line.extra_satang);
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

  insert into public.order_items (shop_id, order_id, menu_item_id, name_snapshot, qty, unit_price_satang, options, note)
  select p_shop, result.id, line_row.id, line_row.name, line_row.qty, line_row.price, line_row.options, line_row.note
  from unnest(ids, names, qtys, prices, line_options, line_notes) as line_row(id, name, qty, price, options, note);

  return result;
end;
$$;
revoke all on function public.create_counter_order(uuid, jsonb) from public, anon;
grant execute on function public.create_counter_order(uuid, jsonb) to authenticated;
