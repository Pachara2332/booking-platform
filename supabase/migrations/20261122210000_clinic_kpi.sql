create or replace function public.clinic_kpi(p_shop uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  shop public.shops;
  utilization jsonb;
  attendance jsonb;
  retention jsonb;
  course jsonb;
begin
  if not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'owner access required' using errcode = '42501';
  end if;
  select * into shop from public.shops where id = p_shop and type = 'clinic';
  if not found then
    raise exception 'clinic required' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from >= p_to or p_to - p_from > interval '367 days' then
    raise exception 'invalid report range' using errcode = '22023';
  end if;

  with days as (
    select generate_series((p_from at time zone shop.timezone)::date, (p_to at time zone shop.timezone)::date, interval '1 day')::date as day
  ), hours as (
    select st.id as staff_id,
      tstzrange((d.day + greatest(oh.opens, coalesce(sh.opens, oh.opens))) at time zone shop.timezone,
        (d.day + least(oh.closes, coalesce(sh.closes, oh.closes))) at time zone shop.timezone) as period
    from public.staff st
    cross join days d
    join public.opening_hours oh on oh.shop_id = p_shop and oh.weekday = extract(dow from d.day)
    left join public.staff_weekly_hours sh on sh.staff_id = st.id and sh.weekday = oh.weekday and st.weekly_hours_enabled
    left join public.shop_closures closure on closure.shop_id = p_shop and closure.day = d.day
    where st.shop_id = p_shop and closure.day is null
      and (not st.weekly_hours_enabled or sh.staff_id is not null)
      and greatest(oh.opens, coalesce(sh.opens, oh.opens)) < least(oh.closes, coalesce(sh.closes, oh.closes))
  ), open_time as (
    select h.staff_id,
      range_agg(h.period) - coalesce((select range_agg(time_off.period) from public.staff_time_off time_off where time_off.staff_id = h.staff_id), '{}'::tstzmultirange) as periods
    from hours h
    group by h.staff_id
  ), available as (
    select staff_id,
      (coalesce((select sum(extract(epoch from upper(r) - lower(r))) from unnest(periods * tstzmultirange(tstzrange(p_from, greatest(p_from, least(p_to, now()))))) r), 0) / 60)::bigint as past_minutes,
      (coalesce((select sum(extract(epoch from upper(r) - lower(r))) from unnest(periods * tstzmultirange(tstzrange(least(p_to, greatest(p_from, now())), p_to))) r), 0) / 60)::bigint as future_minutes
    from open_time
  ), booked as (
    select staff_id,
      coalesce(sum(greatest(0, extract(epoch from least(ends_at, now()) - starts_at) / 60)), 0)::bigint as past_minutes,
      coalesce(sum(greatest(0, extract(epoch from ends_at - greatest(starts_at, now())) / 60)), 0)::bigint as future_minutes
    from public.bookings
    where shop_id = p_shop and starts_at >= p_from and starts_at < p_to
      and status in ('confirmed', 'arrived', 'completed')
    group by staff_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'staff_id', st.id,
    'name', st.name,
    'past', jsonb_build_object('numerator', coalesce(b.past_minutes, 0), 'denominator', coalesce(a.past_minutes, 0), 'percent', round(100.0 * coalesce(b.past_minutes, 0) / nullif(a.past_minutes, 0))::int),
    'future', jsonb_build_object('numerator', coalesce(b.future_minutes, 0), 'denominator', case when st.active then coalesce(a.future_minutes, 0) else 0 end, 'percent', case when st.active then round(100.0 * coalesce(b.future_minutes, 0) / nullif(a.future_minutes, 0))::int end)
  ) order by st.name, st.id), '[]'::jsonb) into utilization
  from public.staff st
  left join available a on a.staff_id = st.id
  left join booked b on b.staff_id = st.id
  where st.shop_id = p_shop and (st.active or b.staff_id is not null);

  with included as (
    select status, starts_at
    from public.bookings
    where shop_id = p_shop and starts_at >= p_from and starts_at < p_to
      and not (status = 'pending_payment' and hold_expires_at < now())
      and not (status = 'cancelled' and hold_expires_at is not null and cancelled_at >= hold_expires_at)
  ), counts as (
    select count(*) filter (where status = 'no_show' and starts_at < now()) as no_show_numerator,
      count(*) filter (where status in ('completed', 'no_show') and starts_at < now()) as no_show_denominator,
      count(*) filter (where status = 'cancelled') as cancellation_numerator,
      count(*) as cancellation_denominator
    from included
  )
  select jsonb_build_object(
    'no_show', jsonb_build_object('numerator', no_show_numerator, 'denominator', no_show_denominator, 'percent', round(100.0 * no_show_numerator / nullif(no_show_denominator, 0))::int),
    'cancellation', jsonb_build_object('numerator', cancellation_numerator, 'denominator', cancellation_denominator, 'percent', round(100.0 * cancellation_numerator / nullif(cancellation_denominator, 0))::int)
  ) into attendance from counts;

  with cohort as (
    select customer_id, max(starts_at) as last_at
    from public.bookings
    where shop_id = p_shop and customer_id is not null and status = 'completed'
      and starts_at >= p_from and starts_at < p_to
    group by customer_id
  ), windows as (
    select days from (values (30), (60), (90)) as lengths(days)
  ), counts as (
    select lengths.days,
      count(*) filter (where c.last_at + make_interval(days => lengths.days) <= now()) as denominator,
      count(*) filter (where c.last_at + make_interval(days => lengths.days) > now()) as pending,
      count(*) filter (where c.last_at + make_interval(days => lengths.days) <= now() and exists (
        select 1 from public.bookings next_booking
        where next_booking.shop_id = p_shop and next_booking.customer_id = c.customer_id
          and next_booking.status = 'completed' and next_booking.starts_at > c.last_at
          and next_booking.starts_at <= c.last_at + make_interval(days => lengths.days)
      )) as numerator
    from windows lengths cross join cohort c
    group by lengths.days
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'days', lengths.days,
    'numerator', coalesce(counts.numerator, 0),
    'denominator', coalesce(counts.denominator, 0),
    'pending', coalesce(counts.pending, 0),
    'percent', round(100.0 * coalesce(counts.numerator, 0) / nullif(counts.denominator, 0))::int
  ) order by lengths.days), '[]'::jsonb) into retention
  from windows lengths left join counts on counts.days = lengths.days;

  with sales as (
    select sale.id, sale.customer_id, sale.service_id, sale.sessions, sale.paid_satang,
      coalesce(sum(sale.sessions) over (partition by sale.customer_id, sale.service_id order by sale.created_at, sale.id rows between unbounded preceding and 1 preceding), 0) as prior_sessions
    from public.prepaid_ledger sale
    where sale.shop_id = p_shop and sale.kind = 'course' and sale.entry = 'sale' and sale.created_at < p_to
      and not exists (select 1 from public.prepaid_ledger refund where refund.refund_of = sale.id and refund.created_at < p_to)
  ), uses as (
    select customer_id, service_id, -sum(sessions) as used_sessions
    from public.prepaid_ledger
    where shop_id = p_shop and kind = 'course' and entry = 'use' and created_at < p_to
    group by customer_id, service_id
  ), left_per_sale as (
    select sale.sessions, sale.paid_satang,
      greatest(0, sale.sessions - greatest(0, coalesce(uses.used_sessions, 0) - sale.prior_sessions)) as remaining
    from sales sale left join uses on uses.customer_id = sale.customer_id and uses.service_id = sale.service_id
  )
  select jsonb_build_object(
    'sessions', coalesce(sum(remaining), 0),
    'value_satang', coalesce(sum(round(paid_satang::numeric * remaining / sessions)), 0)::bigint
  ) into course from left_per_sale;

  return jsonb_build_object('utilization', utilization, 'no_show', attendance -> 'no_show', 'cancellation', attendance -> 'cancellation', 'retention', retention, 'course', course);
end;
$$;
revoke all on function public.clinic_kpi(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.clinic_kpi(uuid, timestamptz, timestamptz) to authenticated;
