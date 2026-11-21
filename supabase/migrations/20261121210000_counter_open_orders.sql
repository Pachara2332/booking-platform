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
  update public.orders stale set status = 'cancelled'
  where stale.shop_id = p_shop and stale.source = 'walkin' and stale.status = 'pending_payment' and stale.business_date < biz_date
    and not exists (select 1 from public.order_counter_payments pay where pay.order_id = stale.id);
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

create or replace function public.shop_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  shop public.shops;
  range_start timestamptz;
  range_end timestamptz;
  result jsonb;
begin
  if not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'owner access required' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'invalid report range' using errcode = '22023';
  end if;
  select * into shop from public.shops where id = p_shop;
  if not found then
    raise exception 'owner access required' using errcode = '42501';
  end if;
  range_start := p_from::timestamp at time zone shop.timezone;
  range_end := (p_to + 1)::timestamp at time zone shop.timezone;

  if shop.type = 'food' then
    with sold as (
      select o.id, o.business_date, o.source, o.pay_method, o.total_satang
      from public.orders o
      where o.shop_id = p_shop and o.business_date between p_from and p_to
        and o.status not in ('pending_payment', 'cancelled')
    ),
    partial_pay as (
      select p.order_id, o.business_date, p.method, p.amount_satang
      from public.order_counter_payments p
      join public.orders o on o.id = p.order_id and o.shop_id = p.shop_id
      where p.shop_id = p_shop and o.business_date between p_from and p_to
        and o.source = 'walkin' and o.status = 'pending_payment'
    ),
    received as (
      select business_date, source::text as channel, 1 as orders, total_satang as amount from sold
      union all
      select business_date, 'walkin', 0, amount_satang from partial_pay
    )
    select jsonb_build_object(
      'kind', 'food',
      'days', (
        select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'orders', coalesce(s.orders, 0), 'revenue_satang', coalesce(s.revenue, 0)) order by d.day), '[]'::jsonb)
        from (select generate_series(p_from, p_to, interval '1 day')::date as day) d
        left join (select business_date, sum(orders) as orders, sum(amount) as revenue from received group by business_date) s on s.business_date = d.day
      ),
      'totals', jsonb_build_object(
        'orders', (select count(*) from sold),
        'revenue_satang', (select coalesce(sum(amount), 0) from received),
        'partial_satang', (select coalesce(sum(amount_satang), 0) from partial_pay),
        'partial_orders', (select count(distinct order_id) from partial_pay),
        'cancelled', (
          select count(*) from public.orders o
          where o.shop_id = p_shop and o.business_date between p_from and p_to
            and o.status = 'cancelled' and o.hold_expires_at is null
        )
      ),
      'channels', (
        select coalesce(jsonb_agg(jsonb_build_object('channel', channel, 'orders', orders, 'revenue_satang', revenue) order by channel), '[]'::jsonb)
        from (select channel, sum(orders) as orders, sum(amount) as revenue from received group by channel) c
      ),
      'methods', (
        select coalesce(jsonb_agg(jsonb_build_object('method', method, 'revenue_satang', revenue) order by revenue desc), '[]'::jsonb)
        from (
          select method, sum(amount) as revenue from (
            select case when pay_method = 'shop' then 'shop' else 'slip' end as method, total_satang as amount
            from sold where source = 'online'
            union all
            select p.method, p.amount_satang
            from public.order_counter_payments p join sold on sold.id = p.order_id
            where p.shop_id = p_shop and sold.source = 'walkin'
            union all
            select method, amount_satang from partial_pay
          ) lines
          group by method
        ) m
      ),
      'items', (
        select coalesce(jsonb_agg(jsonb_build_object('name', name, 'qty', qty, 'revenue_satang', revenue) order by qty desc, revenue desc), '[]'::jsonb)
        from (
          select coalesce(max(mi.name), max(i.name_snapshot)) as name, sum(i.qty) as qty, sum(i.qty * i.unit_price_satang) as revenue
          from public.order_items i
          join sold on sold.id = i.order_id
          left join public.menu_items mi on mi.id = i.menu_item_id and mi.shop_id = i.shop_id
          where i.shop_id = p_shop
          group by i.menu_item_id
          order by sum(i.qty) desc, sum(i.qty * i.unit_price_satang) desc
          limit 10
        ) top
      )
    ) into result;
  elsif shop.type = 'event' then
    select jsonb_build_object(
      'kind', 'event',
      'events', coalesce(jsonb_agg(jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'starts_at', e.starts_at,
        'cancelled', e.cancelled_at is not null,
        'reservations', coalesce(r.reservations, 0),
        'guests', coalesce(r.guests, 0),
        'arrived_guests', coalesce(r.arrived_guests, 0),
        'no_show', coalesce(r.no_show, 0),
        'cancelled_reservations', coalesce(r.cancelled, 0),
        'deposit_satang', coalesce(p.collected, 0)
      ) order by e.starts_at), '[]'::jsonb)
    ) into result
    from public.events e
    left join lateral (
      select
        count(*) filter (where status in ('confirmed', 'arrived', 'no_show')) as reservations,
        sum(party_size) filter (where status in ('confirmed', 'arrived', 'no_show')) as guests,
        sum(arrived_count) filter (where status in ('confirmed', 'arrived', 'no_show')) as arrived_guests,
        count(*) filter (where status = 'no_show') as no_show,
        count(*) filter (where status = 'cancelled' and hold_expires_at is null) as cancelled
      from public.event_reservations
      where event_id = e.id and shop_id = p_shop
    ) r on true
    left join lateral (
      select sum(coalesce(pay.paid_satang, pay.expected_satang)) as collected
      from public.event_reservations res
      join public.payments pay on pay.event_reservation_id = res.id and pay.shop_id = res.shop_id
      where res.event_id = e.id and res.shop_id = p_shop and pay.status = 'verified'
    ) p on true
    where e.shop_id = p_shop and e.starts_at >= range_start and e.starts_at < range_end;
  else
    with kept as (
      select b.customer_id, b.staff_id, b.service_id, b.status, b.price_satang, (b.starts_at at time zone shop.timezone)::date as day
      from public.bookings b
      where b.shop_id = p_shop and b.starts_at >= range_start and b.starts_at < range_end
        and b.status <> 'pending_payment' and not (b.status = 'cancelled' and b.hold_expires_at is not null)
    ),
    visitors as (
      select distinct customer_id from kept where customer_id is not null and status <> 'cancelled'
    )
    select jsonb_build_object(
      'kind', 'appointment',
      'days', (
        select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'bookings', coalesce(s.bookings, 0), 'completed', coalesce(s.completed, 0), 'revenue_satang', coalesce(s.revenue, 0)) order by d.day), '[]'::jsonb)
        from (select generate_series(p_from, p_to, interval '1 day')::date as day) d
        left join (
          select day,
            count(*) filter (where status <> 'cancelled') as bookings,
            count(*) filter (where status = 'completed') as completed,
            sum(price_satang) filter (where status = 'completed') as revenue
          from kept group by day
        ) s on s.day = d.day
      ),
      'totals', jsonb_build_object(
        'bookings', (select count(*) from kept where status <> 'cancelled'),
        'completed', (select count(*) from kept where status = 'completed'),
        'revenue_satang', (select coalesce(sum(price_satang), 0) from kept where status = 'completed'),
        'no_show', (select count(*) from kept where status = 'no_show'),
        'cancelled', (select count(*) from kept where status = 'cancelled'),
        'new_customers', (
          select count(*) from visitors v where not exists (
            select 1 from public.bookings b
            where b.shop_id = p_shop and b.customer_id = v.customer_id and b.starts_at < range_start
              and b.status in ('confirmed', 'arrived', 'completed', 'no_show')
          )
        ),
        'returning_customers', (
          select count(*) from visitors v where exists (
            select 1 from public.bookings b
            where b.shop_id = p_shop and b.customer_id = v.customer_id and b.starts_at < range_start
              and b.status in ('confirmed', 'arrived', 'completed', 'no_show')
          )
        )
      ),
      'staff', (
        select coalesce(jsonb_agg(jsonb_build_object('name', st.name, 'bookings', s.bookings, 'completed', s.completed, 'revenue_satang', s.revenue) order by s.revenue desc, s.bookings desc), '[]'::jsonb)
        from (
          select staff_id,
            count(*) filter (where status <> 'cancelled') as bookings,
            count(*) filter (where status = 'completed') as completed,
            coalesce(sum(price_satang) filter (where status = 'completed'), 0) as revenue
          from kept group by staff_id
        ) s
        join public.staff st on st.id = s.staff_id
      ),
      'services', (
        select coalesce(jsonb_agg(jsonb_build_object('name', sv.name, 'bookings', s.bookings, 'revenue_satang', s.revenue) order by s.bookings desc, s.revenue desc), '[]'::jsonb)
        from (
          select service_id,
            count(*) filter (where status <> 'cancelled') as bookings,
            coalesce(sum(price_satang) filter (where status = 'completed'), 0) as revenue
          from kept group by service_id
          order by 2 desc, 3 desc
          limit 10
        ) s
        join public.services sv on sv.id = s.service_id
      )
    ) into result;
  end if;

  return result;
end;
$$;
revoke all on function public.shop_report(uuid, date, date) from public, anon;
grant execute on function public.shop_report(uuid, date, date) to authenticated;
