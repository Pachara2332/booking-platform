alter table public.payments
  add column reported_paid_satang int,
  add column reported_trans_ref text,
  add column review_requested_at timestamptz,
  add column verified_by uuid references auth.users (id),
  add column reviewed_by uuid references auth.users (id),
  add column reviewed_at timestamptz;

create or replace function public.record_slip_submission(
  p_payment uuid,
  p_customer uuid,
  p_reported_paid_satang int,
  p_reported_trans_ref text,
  p_slip_path text
) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  pay public.payments;
  result public.payments;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found or pay.status <> 'pending' or pay.review_requested_at is not null then
    raise exception 'payment unavailable for slip submission' using errcode = 'P0007';
  end if;
  if pay.attempts >= 5 or p_reported_paid_satang <= 0
     or char_length(btrim(coalesce(p_reported_trans_ref, ''))) not between 4 and 128
     or p_slip_path not like pay.shop_id::text || '/' || pay.id::text || '/%' then
    raise exception 'invalid slip submission' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.bookings where id = pay.booking_id and customer_id = p_customer and shop_id = pay.shop_id
    union all
    select 1 from public.orders where id = pay.order_id and customer_id = p_customer and shop_id = pay.shop_id
  ) then
    raise exception 'payment not found' using errcode = 'P0001';
  end if;

  update public.payments
    set attempts = attempts + 1,
        reported_paid_satang = p_reported_paid_satang,
        reported_trans_ref = btrim(p_reported_trans_ref),
        review_requested_at = now(),
        slip_uploaded_at = now(),
        slip_path = p_slip_path,
        provider = 'manual',
        provider_response = '{"mode":"manual_review"}'::jsonb,
        reject_reason = null
    where id = pay.id
    returning * into result;
  return result;
end;
$$;
revoke all on function public.record_slip_submission(uuid, uuid, int, text, text) from public, anon, authenticated;
grant execute on function public.record_slip_submission(uuid, uuid, int, text, text) to service_role;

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
    if ref_status = 'pending_payment' and ref_hold > now() then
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

create or replace function public.reject_slip_review(
  p_shop uuid,
  p_payment uuid,
  p_actor uuid
) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  result public.payments;
begin
  if not exists (
    select 1 from public.shop_members where shop_id = p_shop and user_id = p_actor and role = 'owner'
    union all
    select 1 from public.platform_admins where user_id = p_actor
  ) then
    raise exception 'owner access required' using errcode = 'P0001';
  end if;

  update public.payments
    set review_requested_at = null,
        reject_reason = 'merchant_rejected',
        reviewed_by = p_actor,
        reviewed_at = now()
    where id = p_payment and shop_id = p_shop and status = 'pending' and review_requested_at is not null
    returning * into result;
  if not found then
    raise exception 'slip review unavailable' using errcode = 'P0001';
  end if;
  return result;
end;
$$;
revoke all on function public.reject_slip_review(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reject_slip_review(uuid, uuid, uuid) to service_role;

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
      coalesce((select sum(paid_satang)::bigint from public.payments where shop_id = p_shop and status = 'verified' and verified_at >= p_start and verified_at < p_end), 0),
      coalesce((select sum(reported_paid_satang)::bigint from public.payments where shop_id = p_shop and status = 'pending' and review_requested_at >= p_start and review_requested_at < p_end), 0),
      (select count(*)::bigint from public.payments where shop_id = p_shop and status = 'pending' and review_requested_at >= p_start and review_requested_at < p_end),
      (select count(distinct customer_id)::bigint from (
        select customer_id from public.bookings where shop_id = p_shop and starts_at >= p_start and starts_at < p_end and customer_id is not null
        union
        select customer_id from public.orders where shop_id = p_shop and pickup_at >= p_start and pickup_at < p_end and customer_id is not null
      ) customer_rows);
end;
$$;
revoke all on function public.shop_payment_metrics(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.shop_payment_metrics(uuid, timestamptz, timestamptz) to authenticated, service_role;
