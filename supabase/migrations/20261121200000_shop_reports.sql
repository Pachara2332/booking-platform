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
    )
    select jsonb_build_object(
      'kind', 'food',
      'days', (
        select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'orders', coalesce(s.orders, 0), 'revenue_satang', coalesce(s.revenue, 0)) order by d.day), '[]'::jsonb)
        from (select generate_series(p_from, p_to, interval '1 day')::date as day) d
        left join (select business_date, count(*) as orders, sum(total_satang) as revenue from sold group by business_date) s on s.business_date = d.day
      ),
      'totals', jsonb_build_object(
        'orders', (select count(*) from sold),
        'revenue_satang', (select coalesce(sum(total_satang), 0) from sold),
        'cancelled', (
          select count(*) from public.orders o
          where o.shop_id = p_shop and o.business_date between p_from and p_to
            and o.status = 'cancelled' and o.hold_expires_at is null
        )
      ),
      'channels', (
        select coalesce(jsonb_agg(jsonb_build_object('channel', source, 'orders', orders, 'revenue_satang', revenue) order by source), '[]'::jsonb)
        from (select source, count(*) as orders, sum(total_satang) as revenue from sold group by source) c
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
