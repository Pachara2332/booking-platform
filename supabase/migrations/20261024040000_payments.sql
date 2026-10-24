alter table public.shops
  add constraint shops_deposits_need_promptpay check (not deposits_enabled or promptpay_id is not null);

alter table public.payments add column attempts int not null default 0;
create unique index payments_one_pending_booking on public.payments (booking_id) where status = 'pending' and booking_id is not null;
create unique index payments_one_pending_order on public.payments (order_id) where status = 'pending' and order_id is not null;

create or replace function public.begin_payment(p_customer uuid, p_booking uuid, p_order uuid)
returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  v_shop uuid;
  v_amount int;
  v_status text;
  v_hold timestamptz;
  result public.payments;
begin
  if (p_booking is null) = (p_order is null) then
    raise exception 'exactly one reference required' using errcode = 'P0001';
  end if;
  if p_booking is not null then
    select shop_id, deposit_satang, status::text, hold_expires_at into v_shop, v_amount, v_status, v_hold
      from public.bookings where id = p_booking and customer_id = p_customer for update;
  else
    select shop_id, total_satang, status::text, hold_expires_at into v_shop, v_amount, v_status, v_hold
      from public.orders where id = p_order and customer_id = p_customer for update;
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
  insert into public.payments (shop_id, booking_id, order_id, expected_satang)
  values (v_shop, p_booking, p_order, v_amount)
  returning * into result;
  return result;
end;
$$;
revoke all on function public.begin_payment(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.customer_payment(p_payment uuid, p_customer uuid)
returns public.payments
language sql stable security definer set search_path = public as $$
  select p.* from public.payments p
  left join public.bookings b on b.id = p.booking_id
  left join public.orders o on o.id = p.order_id
  where p.id = p_payment and coalesce(b.customer_id, o.customer_id) = p_customer;
$$;
revoke all on function public.customer_payment(uuid, uuid) from public, anon, authenticated;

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
          provider_response = p_response, slip_path = coalesce(p_slip_path, slip_path)
      where id = pay.id returning * into result;
    return result;
  end if;

  begin
    update public.payments
      set attempts = attempts + 1, status = 'verified', slip_trans_ref = p_trans_ref, paid_satang = p_paid_satang,
          provider = p_provider, provider_response = p_response, slip_path = p_slip_path,
          reject_reason = null, verified_at = now()
      where id = pay.id returning * into result;
  exception when unique_violation then
    update public.payments
      set attempts = attempts + 1, reject_reason = 'duplicate_slip', provider = p_provider,
          provider_response = p_response, slip_path = coalesce(p_slip_path, slip_path)
      where id = pay.id returning * into result;
    return result;
  end;

  if pay.booking_id is not null then
    select status::text into ref_status from public.bookings where id = pay.booking_id for update;
    if ref_status = 'pending_payment' then
      update public.bookings set status = 'confirmed', hold_expires_at = null where id = pay.booking_id;
    else
      update public.payments set status = 'refund_pending' where id = pay.id returning * into result;
    end if;
  else
    select status::text into ref_status from public.orders where id = pay.order_id for update;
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

create or replace function public.flag_refunds() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    if tg_table_name = 'bookings' then
      update public.payments set status = 'refund_pending' where booking_id = new.id and status = 'verified';
    else
      update public.payments set status = 'refund_pending' where order_id = new.id and status = 'verified';
    end if;
  end if;
  return new;
end;
$$;
create trigger bookings_flag_refunds after update on public.bookings for each row execute function public.flag_refunds();
create trigger orders_flag_refunds after update on public.orders for each row execute function public.flag_refunds();

create or replace function public.guard_payment_refund() returns trigger
language plpgsql as $$
begin
  if new.status = 'refunded' and old.status <> 'refund_pending' then
    raise exception 'only refund_pending payments can be marked refunded' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger payments_refund_guard before update on public.payments for each row execute function public.guard_payment_refund();

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('release-expired-holds', '* * * * *', 'select public.release_expired_holds()');
  end if;
end;
$$;
