create or replace function public.record_booking_counter_payment(p_booking uuid, p_method text, p_amount int) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  booking public.bookings;
  paid int;
  result public.payments;
begin
  select * into booking from public.bookings where id = p_booking for update;
  if not found or not public.is_member(booking.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if booking.status <> 'completed' then
    raise exception 'booking is not completed' using errcode = 'P0007';
  end if;
  if p_method is null or p_method not in ('cash', 'promptpay') then
    raise exception 'invalid method' using errcode = '22023';
  end if;
  select coalesce(sum(paid_satang), 0) into paid from public.payments where booking_id = booking.id and status = 'verified';
  if p_amount is null or p_amount <= 0 or p_amount > booking.price_satang - paid then
    raise exception 'amount exceeds balance' using errcode = 'P0026';
  end if;
  insert into public.payments (shop_id, booking_id, expected_satang, paid_satang, status, purpose, provider, provider_response, verified_at)
  values (booking.shop_id, booking.id, p_amount, p_amount, 'verified', 'balance', 'counter', jsonb_build_object('method', p_method, 'recorded_by', auth.uid()), now())
  returning * into result;
  return result;
end;
$$;
revoke all on function public.record_booking_counter_payment(uuid, text, int) from public, anon;
grant execute on function public.record_booking_counter_payment(uuid, text, int) to authenticated;

create or replace function public.shop_payment_metrics(p_shop uuid, p_start timestamptz, p_end timestamptz)
returns table (confirmed_satang bigint, pending_satang bigint, pending_count bigint, customer_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_start >= p_end or not exists (
    select 1 from public.shop_members where shop_id = p_shop and user_id = auth.uid() and role = 'owner'
    union all
    select 1 from public.platform_admins where user_id = auth.uid()
  ) then
    raise exception 'owner access required' using errcode = 'P0001';
  end if;

  return query
    select
      coalesce((select sum(paid_satang)::bigint from public.payments where shop_id = p_shop and status = 'verified' and provider is distinct from 'counter' and verified_at >= p_start and verified_at < p_end), 0),
      coalesce((select sum(reported_paid_satang)::bigint from public.payments where shop_id = p_shop and status = 'pending' and review_requested_at >= p_start and review_requested_at < p_end), 0),
      (select count(*)::bigint from public.payments where shop_id = p_shop and status = 'pending' and review_requested_at >= p_start and review_requested_at < p_end),
      (select count(distinct customer_id)::bigint from (
        select customer_id from public.bookings where shop_id = p_shop and starts_at >= p_start and starts_at < p_end and customer_id is not null
        union
        select customer_id from public.orders where shop_id = p_shop and pickup_at >= p_start and pickup_at < p_end and customer_id is not null
        union
        select r.customer_id from public.event_reservations r join public.events e on e.id = r.event_id and e.shop_id = r.shop_id
        where r.shop_id = p_shop and e.starts_at >= p_start and e.starts_at < p_end
      ) customer_rows);
end;
$$;
