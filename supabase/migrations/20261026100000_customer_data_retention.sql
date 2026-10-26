alter table public.payments add column slip_uploaded_at timestamptz;
update public.payments set slip_uploaded_at = now() where slip_path is not null;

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

create function public.expired_payment_slips()
returns table (payment_id uuid, shop_id uuid, slip_path text) language sql stable security definer set search_path = '' as $$
  select payment.id, payment.shop_id, payment.slip_path
  from public.payments payment
  where payment.slip_path is not null and payment.slip_uploaded_at < now() - interval '90 days'
  order by payment.slip_uploaded_at
  limit 500
$$;
revoke all on function public.expired_payment_slips() from public, anon, authenticated;
grant execute on function public.expired_payment_slips() to service_role;

create function public.clear_expired_payment_slip(p_payment uuid, p_slip_path text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.payments
  set slip_path = null, provider_response = null
  where id = p_payment and slip_path = p_slip_path and slip_uploaded_at < now() - interval '90 days';
  return found;
end;
$$;
revoke all on function public.clear_expired_payment_slip(uuid, text) from public, anon, authenticated;
grant execute on function public.clear_expired_payment_slip(uuid, text) to service_role;

create function public.customer_deletion_allowed(p_shop uuid, p_customer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.customers where id = p_customer and shop_id = p_shop)
    and not exists (
      select 1 from public.bookings booking
      where booking.shop_id = p_shop and booking.customer_id = p_customer
        and ((booking.status in ('pending_payment', 'confirmed') and booking.ends_at >= now()) or booking.status = 'arrived')
    )
    and not exists (
      select 1 from public.orders order_row
      where order_row.shop_id = p_shop and order_row.customer_id = p_customer
        and ((order_row.status in ('pending_payment', 'wait') and order_row.pickup_at >= now()) or order_row.status in ('cooking', 'ready'))
    )
    and not exists (
      select 1 from public.payments payment
      left join public.bookings booking on booking.id = payment.booking_id and booking.shop_id = payment.shop_id
      left join public.orders order_row on order_row.id = payment.order_id and order_row.shop_id = payment.shop_id
      where payment.shop_id = p_shop and (booking.customer_id = p_customer or order_row.customer_id = p_customer)
        and payment.status = 'refund_pending'
    )
$$;
revoke all on function public.customer_deletion_allowed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.customer_deletion_allowed(uuid, uuid) to service_role;

create function public.guard_customer_profile_active()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  identity text;
begin
  if new.customer_id is null then return new; end if;
  select line_user_id into identity from public.customers
  where id = new.customer_id and shop_id = new.shop_id for key share;
  if identity is null or identity like 'deleted:%' then
    raise exception 'customer profile unavailable' using errcode = 'P0002';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_customer_profile_active() from public, anon, authenticated;
create trigger bookings_guard_customer_profile_active before insert or update of customer_id on public.bookings
for each row execute function public.guard_customer_profile_active();
create trigger orders_guard_customer_profile_active before insert or update of customer_id on public.orders
for each row execute function public.guard_customer_profile_active();

create function public.anonymize_customer_profile(p_shop uuid, p_customer uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  customer public.customers;
  identities text[];
begin
  select * into customer from public.customers where id = p_customer and shop_id = p_shop for update;
  if not found then return false; end if;
  if exists (
    select 1 from public.bookings booking
    where booking.shop_id = p_shop and booking.customer_id = p_customer
      and ((booking.status in ('pending_payment', 'confirmed') and booking.ends_at >= now()) or booking.status = 'arrived')
  ) or exists (
    select 1 from public.orders order_row
    where order_row.shop_id = p_shop and order_row.customer_id = p_customer
      and ((order_row.status in ('pending_payment', 'wait') and order_row.pickup_at >= now()) or order_row.status in ('cooking', 'ready'))
  ) or exists (
    select 1 from public.payments payment
    left join public.bookings booking on booking.id = payment.booking_id and booking.shop_id = payment.shop_id
    left join public.orders order_row on order_row.id = payment.order_id and order_row.shop_id = payment.shop_id
    where payment.shop_id = p_shop and (booking.customer_id = p_customer or order_row.customer_id = p_customer)
      and payment.status = 'refund_pending'
  ) then return false; end if;

  select coalesce(array_agg(identity.identity_id), array[]::text[]) || customer.line_user_id
  into identities
  from public.customer_identities identity
  where identity.shop_id = p_shop and identity.customer_id = p_customer;

  delete from public.line_conversations conversation
  where conversation.shop_id = p_shop and conversation.line_user_id = any(identities);
  delete from public.notifications_outbox where shop_id = p_shop and to_line_user_id = any(identities);
  delete from public.line_unsent_message_ids where shop_id = p_shop and line_user_id = any(identities);
  delete from public.customer_identities identity where identity.shop_id = p_shop and identity.customer_id = p_customer;
  delete from public.waitlist where shop_id = p_shop and customer_id = p_customer;
  update public.bookings set walkin_name = null, customer_request = '' where shop_id = p_shop and customer_id = p_customer;
  update public.orders set notes = '{}' where shop_id = p_shop and customer_id = p_customer;
  update public.customers set
    line_user_id = 'deleted:' || customer.id::text,
    display_name = null,
    phone = null,
    phone_verified_at = null,
    phone_link_consent_at = null,
    phone_link_consent_version = null,
    note = null,
    visit_count = 0
  where id = customer.id and shop_id = p_shop;
  return true;
end;
$$;
revoke all on function public.anonymize_customer_profile(uuid, uuid) from public, anon, authenticated;
grant execute on function public.anonymize_customer_profile(uuid, uuid) to service_role;

create function public.anonymize_expired_customer_profiles()
returns int language plpgsql security definer set search_path = '' as $$
declare
  target record;
  changed int := 0;
begin
  for target in
    select customer.id, customer.shop_id
    from public.customers customer
    where greatest(
      customer.created_at,
      coalesce((select max(booking.ends_at) from public.bookings booking where booking.shop_id = customer.shop_id and booking.customer_id = customer.id), '-infinity'::timestamptz),
      coalesce((select max(order_row.pickup_at) from public.orders order_row where order_row.shop_id = customer.shop_id and order_row.customer_id = customer.id), '-infinity'::timestamptz)
    ) < now() - interval '2 years'
      and customer.line_user_id not like 'deleted:%'
      and public.customer_deletion_allowed(customer.shop_id, customer.id)
    order by customer.created_at
    limit 100
  loop
    if public.anonymize_customer_profile(target.shop_id, target.id) then changed := changed + 1; end if;
  end loop;
  return changed;
end;
$$;
revoke all on function public.anonymize_expired_customer_profiles() from public, anon, authenticated;
grant execute on function public.anonymize_expired_customer_profiles() to service_role;
