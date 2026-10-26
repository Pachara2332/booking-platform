alter table public.payments add column purpose text;

update public.payments
set purpose = case when booking_id is not null then 'deposit' else 'order' end;

alter table public.payments
  alter column purpose set not null,
  add constraint payments_purpose_valid check (purpose in ('deposit', 'balance', 'order'));

create or replace function public.begin_payment(p_customer uuid, p_booking uuid, p_order uuid)
returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  v_shop uuid;
  v_amount int;
  v_status text;
  v_hold timestamptz;
  v_purpose text;
  result public.payments;
begin
  if (p_booking is null) = (p_order is null) then
    raise exception 'exactly one reference required' using errcode = 'P0001';
  end if;
  if p_booking is not null then
    select shop_id, deposit_satang, status::text, hold_expires_at into v_shop, v_amount, v_status, v_hold
      from public.bookings where id = p_booking and customer_id = p_customer for update;
    v_purpose := 'deposit';
  else
    select shop_id, total_satang, status::text, hold_expires_at into v_shop, v_amount, v_status, v_hold
      from public.orders where id = p_order and customer_id = p_customer for update;
    v_purpose := 'order';
  end if;
  if v_shop is null then
    raise exception 'not found' using errcode = 'P0001';
  end if;
  if v_status <> 'pending_payment' then
    raise exception 'nothing to pay' using errcode = 'P0007';
  end if;
  if v_hold < now() then
    raise exception 'payment window expired' using errcode = 'P0012';
  end if;

  select * into result from public.payments
    where status = 'pending' and (booking_id = p_booking or order_id = p_order);
  if found then
    return result;
  end if;
  insert into public.payments (shop_id, booking_id, order_id, expected_satang, purpose)
  values (v_shop, p_booking, p_order, v_amount, v_purpose)
  returning * into result;
  return result;
end;
$$;
revoke all on function public.begin_payment(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_payment(uuid, uuid, uuid) to service_role;

create function public.begin_balance_payment(p_customer uuid, p_booking uuid)
returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  booking public.bookings;
  result public.payments;
  paid int;
  due int;
begin
  select * into booking from public.bookings
    where id = p_booking and customer_id = p_customer
    for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0001';
  end if;
  if booking.status <> 'completed' then
    raise exception 'service must be completed before balance payment' using errcode = 'P0007';
  end if;

  select * into result from public.payments
    where booking_id = p_booking and purpose = 'balance' and status = 'pending'
    for update;
  if found then
    return result;
  end if;

  if exists (select 1 from public.payments where booking_id = p_booking and status = 'pending') then
    raise exception 'another payment is pending' using errcode = 'P0007';
  end if;

  select coalesce(sum(paid_satang), 0)::int into paid
    from public.payments
    where booking_id = p_booking and status = 'verified';
  due := booking.price_satang - paid;
  if due <= 0 then
    raise exception 'nothing to pay' using errcode = 'P0007';
  end if;

  insert into public.payments (shop_id, booking_id, expected_satang, purpose)
  values (booking.shop_id, booking.id, due, 'balance')
  returning * into result;
  return result;
end;
$$;
revoke all on function public.begin_balance_payment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_balance_payment(uuid, uuid) to service_role;

create or replace function public.record_slip_result(
  p_payment uuid,
  p_ok boolean,
  p_trans_ref text,
  p_paid_satang int,
  p_provider text,
  p_response jsonb,
  p_reason text,
  p_slip_path text
) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  pay public.payments;
  result public.payments;
  ref_status text;
  ref_hold timestamptz;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found then
    raise exception 'payment not found' using errcode = 'P0001';
  end if;
  if pay.status <> 'pending' then
    raise exception 'payment already settled' using errcode = 'P0007';
  end if;

  if not p_ok then
    update public.payments
      set attempts = attempts + 1, reject_reason = p_reason, provider = p_provider,
          provider_response = p_response, slip_path = coalesce(p_slip_path, slip_path),
          slip_uploaded_at = case when p_slip_path is not null then now() else slip_uploaded_at end
      where id = pay.id returning * into result;
    return result;
  end if;

  begin
    update public.payments
      set attempts = attempts + 1, status = 'verified', slip_trans_ref = p_trans_ref, paid_satang = p_paid_satang,
          provider = p_provider, provider_response = p_response, slip_path = p_slip_path,
          slip_uploaded_at = case when p_slip_path is not null then now() else slip_uploaded_at end,
          reject_reason = null, verified_at = now()
      where id = pay.id returning * into result;
  exception when unique_violation then
    update public.payments
      set attempts = attempts + 1, reject_reason = 'duplicate_slip', provider = p_provider,
          provider_response = p_response, slip_path = coalesce(p_slip_path, slip_path),
          slip_uploaded_at = case when p_slip_path is not null then now() else slip_uploaded_at end
      where id = pay.id returning * into result;
    return result;
  end;

  if pay.booking_id is not null then
    select status::text, hold_expires_at into ref_status, ref_hold from public.bookings where id = pay.booking_id for update;
    if pay.purpose = 'balance' and ref_status = 'completed' then
      return result;
    elsif ref_status = 'pending_payment' then
      update public.bookings set status = 'confirmed', hold_expires_at = null where id = pay.booking_id;
    else
      update public.payments set status = 'refund_pending' where id = pay.id returning * into result;
    end if;
  else
    select status::text, hold_expires_at into ref_status, ref_hold from public.orders where id = pay.order_id for update;
    if ref_status = 'pending_payment' then
      update public.orders set status = 'wait', hold_expires_at = null where id = pay.order_id;
    else
      update public.payments set status = 'refund_pending' where id = pay.id returning * into result;
    end if;
  end if;
  return result;
end;
$$;
revoke all on function public.record_slip_result(uuid, boolean, text, int, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.record_slip_result(uuid, boolean, text, int, text, jsonb, text, text) to service_role;

create or replace function public.confirm_slip_review(
  p_shop uuid,
  p_payment uuid,
  p_actor uuid,
  p_paid_satang int
) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  pay public.payments;
  result public.payments;
  ref_status text;
  ref_hold timestamptz;
begin
  if not exists (
    select 1 from public.shop_members where shop_id = p_shop and user_id = p_actor and role = 'owner'
    union all
    select 1 from public.platform_admins where user_id = p_actor
  ) then
    raise exception 'owner access required' using errcode = 'P0001';
  end if;

  select * into pay from public.payments
    where id = p_payment and shop_id = p_shop and status = 'pending' and review_requested_at is not null
    for update;
  if not found then
    raise exception 'slip review unavailable' using errcode = 'P0001';
  end if;
  if p_paid_satang < pay.expected_satang or p_paid_satang <= 0
     or char_length(btrim(coalesce(pay.reported_trans_ref, ''))) not between 4 and 128 then
    raise exception 'payment details do not match the expected amount' using errcode = 'P0001';
  end if;

  begin
    update public.payments
      set status = 'verified',
          paid_satang = p_paid_satang,
          slip_trans_ref = pay.reported_trans_ref,
          provider = 'manual',
          provider_response = '{"mode":"owner_review"}'::jsonb,
          reject_reason = null,
          review_requested_at = null,
          verified_at = now(),
          verified_by = p_actor,
          reviewed_by = p_actor,
          reviewed_at = now()
      where id = pay.id
      returning * into result;
  exception when unique_violation then
    raise exception 'transaction reference already used' using errcode = 'P0001';
  end;

  if pay.booking_id is not null then
    select status::text, hold_expires_at into ref_status, ref_hold
      from public.bookings where id = pay.booking_id for update;
    if pay.purpose = 'balance' and ref_status = 'completed' then
      return result;
    elsif ref_status = 'pending_payment' and ref_hold > now() then
      update public.bookings set status = 'confirmed', hold_expires_at = null where id = pay.booking_id;
    else
      update public.payments set status = 'refund_pending' where id = pay.id returning * into result;
    end if;
  else
    select status::text, hold_expires_at into ref_status, ref_hold
      from public.orders where id = pay.order_id for update;
    if ref_status = 'pending_payment' and ref_hold > now() then
      update public.orders set status = 'wait', hold_expires_at = null where id = pay.order_id;
    else
      update public.payments set status = 'refund_pending' where id = pay.id returning * into result;
    end if;
  end if;
  return result;
end;
$$;
revoke all on function public.confirm_slip_review(uuid, uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.confirm_slip_review(uuid, uuid, uuid, int) to service_role;

create function public.customer_booking_payments(p_customer uuid)
returns table (
  booking_id uuid,
  paid_satang bigint,
  balance_satang bigint,
  balance_payment_id uuid,
  balance_review_requested_at timestamptz,
  reported_paid_satang int,
  reported_trans_ref text
)
language sql stable security definer set search_path = public as $$
  select
    booking.id,
    coalesce(sum(payment.paid_satang) filter (where payment.status = 'verified'), 0)::bigint,
    greatest(booking.price_satang - coalesce(sum(payment.paid_satang) filter (where payment.status = 'verified'), 0), 0)::bigint,
    (array_agg(payment.id) filter (where payment.purpose = 'balance' and payment.status = 'pending'))[1],
    max(payment.review_requested_at) filter (where payment.purpose = 'balance' and payment.status = 'pending'),
    max(payment.reported_paid_satang) filter (where payment.purpose = 'balance' and payment.status = 'pending'),
    max(payment.reported_trans_ref) filter (where payment.purpose = 'balance' and payment.status = 'pending')
  from public.bookings booking
  left join public.payments payment on payment.booking_id = booking.id and payment.shop_id = booking.shop_id
  where booking.customer_id = p_customer and booking.status = 'completed'
  group by booking.id
$$;
revoke all on function public.customer_booking_payments(uuid) from public, anon, authenticated;
grant execute on function public.customer_booking_payments(uuid) to service_role;

create function public.prevent_paid_booking_reversal()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'completed' and new.status = 'arrived' and exists (
    select 1 from public.payments
    where booking_id = old.id and purpose = 'balance' and status in ('pending', 'verified')
  ) then
    raise exception 'booking has a balance payment in progress or already paid' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_paid_booking_reversal() from public, anon, authenticated;
create trigger bookings_prevent_paid_reversal before update of status on public.bookings
for each row execute function public.prevent_paid_booking_reversal();
