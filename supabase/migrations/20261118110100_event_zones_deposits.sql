alter table public.events add column poster_path text;

create table public.event_zones (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  event_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  table_count int not null check (table_count between 1 and 500),
  max_party_size int not null check (max_party_size between 1 and 50),
  deposit_satang int not null default 0 check (deposit_satang between 0 and 100000000),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, shop_id),
  unique (id, event_id),
  foreign key (event_id, shop_id) references public.events (id, shop_id) on delete cascade
);
create index event_zones_event_idx on public.event_zones (event_id, sort);
create trigger event_zones_updated_at before update on public.event_zones for each row execute function public.set_updated_at();

insert into public.event_zones (shop_id, event_id, name, table_count, max_party_size)
select shop_id, id, 'ทั่วไป', table_count, max_party_size from public.events;

alter table public.event_reservations
  add column zone_id uuid,
  add column table_label text check (table_label is null or char_length(table_label) between 1 and 20),
  add column deposit_satang int not null default 0 check (deposit_satang >= 0),
  add column hold_expires_at timestamptz,
  add constraint event_reservations_id_shop_key unique (id, shop_id);

update public.event_reservations r set zone_id = z.id
from public.event_zones z where z.event_id = r.event_id;

alter table public.event_reservations
  alter column zone_id set not null,
  add constraint event_reservations_zone_fkey foreign key (zone_id, event_id) references public.event_zones (id, event_id);
create index event_reservations_zone_idx on public.event_reservations (zone_id, status);

alter table public.events drop column table_count, drop column max_party_size;

alter table public.event_zones enable row level security;
create policy event_zones_select on public.event_zones for select to authenticated using (public.is_member(shop_id));
create policy event_zones_write on public.event_zones for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

create or replace function public.check_event_reservation_update() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.shop_id, new.event_id, new.zone_id, new.customer_id, new.party_size, new.deposit_satang, new.hold_expires_at, new.created_at)
     is distinct from (old.shop_id, old.event_id, old.zone_id, old.customer_id, old.party_size, old.deposit_satang, old.hold_expires_at, old.created_at) then
    raise exception 'only reservation status and table can change' using errcode = 'P0001';
  end if;
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'cancelled reservation cannot be reopened' using errcode = 'P0001';
  end if;
  if new.status = 'pending_payment' and old.status <> 'pending_payment' then
    raise exception 'reservation cannot return to pending payment' using errcode = 'P0001';
  end if;
  if old.status = 'pending_payment' and new.status not in ('pending_payment', 'confirmed', 'cancelled') then
    raise exception 'unpaid reservation can only be confirmed or cancelled' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger event_reservations_guard_customer_profile_active before insert or update of customer_id on public.event_reservations
for each row execute function public.guard_customer_profile_active();

alter table public.payments add column event_reservation_id uuid;
alter table public.payments drop constraint payments_check;
alter table public.payments
  add constraint payments_one_reference check (num_nonnulls(booking_id, order_id, event_reservation_id) = 1),
  add constraint payments_event_reservation_fkey foreign key (event_reservation_id, shop_id) references public.event_reservations (id, shop_id);
create unique index payments_one_pending_event_reservation on public.payments (event_reservation_id) where status = 'pending' and event_reservation_id is not null;
create index payments_shop_event_reservation_idx on public.payments (shop_id, event_reservation_id) where event_reservation_id is not null;

drop function public.create_event_reservation(uuid, uuid, uuid, int);

create function public.create_event_reservation(
  p_shop uuid,
  p_customer uuid,
  p_event uuid,
  p_zone uuid,
  p_party_size int
) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  ev public.events;
  zone public.event_zones;
  result public.event_reservations;
begin
  select * into shop from public.shops where id = p_shop and active and type = 'event';
  if not found then
    raise exception 'shop % is not an active event shop', p_shop using errcode = 'P0001';
  end if;
  select * into ev from public.events where id = p_event and shop_id = p_shop and active;
  if not found then
    raise exception 'event unavailable' using errcode = 'P0006';
  end if;
  select * into zone from public.event_zones where id = p_zone and event_id = p_event and shop_id = p_shop for update;
  if not found then
    raise exception 'zone unavailable' using errcode = 'P0006';
  end if;
  if ev.starts_at <= now() then
    raise exception 'event already started' using errcode = 'P0002';
  end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > zone.max_party_size then
    raise exception 'party size out of range' using errcode = 'P0015';
  end if;
  if zone.deposit_satang > 0 and not shop.deposits_enabled then
    raise exception 'event deposits are not configured' using errcode = 'P0014';
  end if;
  if not exists (select 1 from public.customers where id = p_customer and shop_id = p_shop) then
    raise exception 'customer not found' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 4));
  update public.event_reservations set status = 'cancelled'
    where event_id = p_event and status = 'pending_payment' and hold_expires_at < now();
  if exists (select 1 from public.event_reservations where event_id = p_event and customer_id = p_customer and status <> 'cancelled') then
    raise exception 'already reserved' using errcode = 'P0016';
  end if;
  if (select count(*) from public.event_reservations r join public.events e on e.id = r.event_id
      where r.customer_id = p_customer and r.status in ('pending_payment', 'confirmed') and e.starts_at > now()) >= shop.max_active_per_customer then
    raise exception 'too many active reservations' using errcode = 'P0011';
  end if;
  if (select count(*) from public.event_reservations where zone_id = p_zone and status <> 'cancelled') >= zone.table_count then
    raise exception 'zone full' using errcode = 'P0017';
  end if;

  insert into public.event_reservations (shop_id, event_id, zone_id, customer_id, party_size, status, deposit_satang, hold_expires_at)
  values (
    p_shop, p_event, p_zone, p_customer, p_party_size,
    case when zone.deposit_satang > 0 then 'pending_payment' else 'confirmed' end::public.event_reservation_status,
    zone.deposit_satang,
    case when zone.deposit_satang > 0 then now() + make_interval(mins => shop.hold_minutes) end
  )
  returning * into result;
  return result;
end;
$$;
revoke all on function public.create_event_reservation(uuid, uuid, uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.create_event_reservation(uuid, uuid, uuid, uuid, int) to service_role;

create or replace function public.cancel_event_reservation(p_reservation uuid, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.event_reservations;
  ev public.events;
  shop public.shops;
begin
  select * into r from public.event_reservations where id = p_reservation and customer_id = p_customer for update;
  if not found or r.status not in ('pending_payment', 'confirmed') then
    raise exception 'reservation cannot change' using errcode = 'P0007';
  end if;
  select * into ev from public.events where id = r.event_id;
  select * into shop from public.shops where id = r.shop_id;
  if r.status = 'confirmed' and ev.starts_at - make_interval(hours => shop.cancel_before_hours) < now() then
    raise exception 'too close to event' using errcode = 'P0008';
  end if;
  update public.event_reservations set status = 'cancelled' where id = r.id;
end;
$$;

create or replace function public.begin_event_payment(p_customer uuid, p_reservation uuid)
returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  r public.event_reservations;
  result public.payments;
begin
  select * into r from public.event_reservations where id = p_reservation and customer_id = p_customer for update;
  if not found then
    raise exception 'not found' using errcode = 'P0001';
  end if;
  if r.status <> 'pending_payment' or r.deposit_satang <= 0 then
    raise exception 'nothing to pay' using errcode = 'P0007';
  end if;
  if r.hold_expires_at < now() then
    raise exception 'payment window expired' using errcode = 'P0012';
  end if;
  select * into result from public.payments where status = 'pending' and event_reservation_id = p_reservation;
  if found then
    return result;
  end if;
  insert into public.payments (shop_id, event_reservation_id, expected_satang, purpose)
  values (r.shop_id, r.id, r.deposit_satang, 'deposit')
  returning * into result;
  return result;
end;
$$;
revoke all on function public.begin_event_payment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_event_payment(uuid, uuid) to service_role;

create or replace function public.settle_event_reservation_payment(p_payment public.payments, p_require_hold boolean)
returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  r public.event_reservations;
  result public.payments := p_payment;
begin
  select * into r from public.event_reservations where id = p_payment.event_reservation_id for update;
  if r.status = 'pending_payment' and (not p_require_hold or r.hold_expires_at > now()) then
    update public.event_reservations set status = 'confirmed', hold_expires_at = null where id = r.id;
  else
    update public.payments set status = 'refund_pending' where id = p_payment.id returning * into result;
  end if;
  return result;
end;
$$;
revoke all on function public.settle_event_reservation_payment(public.payments, boolean) from public, anon, authenticated, service_role;

create or replace function public.customer_payment(p_payment uuid, p_customer uuid)
returns public.payments
language sql stable security definer set search_path = public as $$
  select p.* from public.payments p
  left join public.bookings b on b.id = p.booking_id
  left join public.orders o on o.id = p.order_id
  left join public.event_reservations r on r.id = p.event_reservation_id
  where p.id = p_payment and coalesce(b.customer_id, o.customer_id, r.customer_id) = p_customer;
$$;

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

  if pay.event_reservation_id is not null then
    return public.settle_event_reservation_payment(result, false);
  elsif pay.booking_id is not null then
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
    union all
    select 1 from public.event_reservations where id = pay.event_reservation_id and customer_id = p_customer and shop_id = pay.shop_id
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

  if pay.event_reservation_id is not null then
    return public.settle_event_reservation_payment(result, true);
  elsif pay.booking_id is not null then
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

create or replace function public.flag_refunds() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    if tg_table_name = 'bookings' then
      update public.payments set status = 'refund_pending' where booking_id = new.id and status = 'verified';
    elsif tg_table_name = 'event_reservations' then
      update public.payments set status = 'refund_pending' where event_reservation_id = new.id and status = 'verified';
    else
      update public.payments set status = 'refund_pending' where order_id = new.id and status = 'verified';
    end if;
  end if;
  return new;
end;
$$;
create trigger event_reservations_flag_refunds after update on public.event_reservations for each row execute function public.flag_refunds();

create or replace function public.release_expired_holds() returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
  m int;
  e int;
begin
  update public.bookings set status = 'cancelled'
    where status = 'pending_payment' and hold_expires_at < now();
  get diagnostics n = row_count;
  update public.orders set status = 'cancelled'
    where status = 'pending_payment' and hold_expires_at < now();
  get diagnostics m = row_count;
  update public.event_reservations set status = 'cancelled'
    where status = 'pending_payment' and hold_expires_at < now();
  get diagnostics e = row_count;
  return n + m + e;
end;
$$;

create or replace function public.event_reservation_line_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  customer_line text;
  shop_line text;
  starts timestamptz;
  event_payload jsonb;
begin
  select line_user_id into customer_line from public.customers where id = new.customer_id and shop_id = new.shop_id;
  select line_notify_user_id into shop_line from public.shops where id = new.shop_id;
  select starts_at into starts from public.events where id = new.event_id;
  event_payload := jsonb_build_object('reservationId', new.id, 'startsAt', starts);

  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status = 'pending_payment') then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'event_reservation_confirmed', event_payload);
    perform public.enqueue_line_notification(new.shop_id, shop_line, 'shop_event_reservation_new', event_payload);
    if starts > now() + interval '1 day' then
      perform public.enqueue_line_notification(new.shop_id, customer_line, 'event_reservation_reminder', event_payload, starts - interval '1 day');
    end if;
  end if;

  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status in ('confirmed', 'arrived') then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'event_reservation_cancelled', event_payload);
    update public.notifications_outbox set status = 'cancelled'
      where shop_id = new.shop_id and template = 'event_reservation_reminder' and payload ->> 'reservationId' = new.id::text and status = 'pending';
  end if;

  if tg_op = 'UPDATE' and new.table_label is distinct from old.table_label and new.table_label is not null and new.status = 'confirmed' then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'event_reservation_table', event_payload);
  end if;
  return new;
end;
$$;
create trigger event_reservations_line_events after insert or update of status, table_label on public.event_reservations
for each row execute function public.event_reservation_line_events();

create or replace function public.merge_customer_records(p_shop uuid, p_keep uuid, p_source uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  keep_row public.customers;
  source_row public.customers;
begin
  if p_keep = p_source then return; end if;
  select * into keep_row from public.customers where id = p_keep and shop_id = p_shop for update;
  select * into source_row from public.customers where id = p_source and shop_id = p_shop for update;
  if keep_row.id is null or source_row.id is null then raise exception 'customer unavailable' using errcode = 'P0002'; end if;
  if keep_row.phone_verified_at is not null and source_row.phone_verified_at is not null
     and keep_row.phone is distinct from source_row.phone then
    raise exception 'verified phone conflict' using errcode = '23514';
  end if;
  update public.customer_identities set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  delete from public.waitlist w where w.shop_id = p_shop and w.customer_id = p_source
    and exists (select 1 from public.waitlist x where x.staff_id = w.staff_id and x.customer_id = p_keep and x.day = w.day);
  update public.bookings set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.orders set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.waitlist set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.reviews set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.event_reservations source_reservation set status = 'cancelled'
    where source_reservation.shop_id = p_shop and source_reservation.customer_id = p_source and source_reservation.status <> 'cancelled'
      and exists (
        select 1 from public.event_reservations kept
        where kept.event_id = source_reservation.event_id and kept.customer_id = p_keep and kept.status <> 'cancelled'
      );
  update public.event_reservations set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
  update public.customers target set
    display_name = coalesce(target.display_name, source_row.display_name),
    phone = case when target.phone_verified_at is not null then target.phone else coalesce(source_row.phone, target.phone) end,
    phone_verified_at = coalesce(target.phone_verified_at, source_row.phone_verified_at),
    phone_link_consent_at = coalesce(target.phone_link_consent_at, source_row.phone_link_consent_at),
    phone_link_consent_version = coalesce(target.phone_link_consent_version, source_row.phone_link_consent_version),
    note = coalesce(target.note, source_row.note),
    visit_count = target.visit_count + source_row.visit_count,
    consented_at = coalesce(target.consented_at, source_row.consented_at),
    consent_version = coalesce(target.consent_version, source_row.consent_version)
  where target.id = p_keep and target.shop_id = p_shop;
  delete from public.customers where id = p_source and shop_id = p_shop;
end;
$$;

create or replace function public.customer_has_open_event_reservations(p_shop uuid, p_customer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.event_reservations reservation
    join public.events event on event.id = reservation.event_id
    where reservation.shop_id = p_shop and reservation.customer_id = p_customer
      and ((reservation.status in ('pending_payment', 'confirmed') and event.starts_at >= now() - interval '12 hours') or reservation.status = 'arrived' and event.starts_at >= now() - interval '12 hours')
  ) or exists (
    select 1 from public.payments payment
    join public.event_reservations reservation on reservation.id = payment.event_reservation_id and reservation.shop_id = payment.shop_id
    where payment.shop_id = p_shop and reservation.customer_id = p_customer and payment.status = 'refund_pending'
  )
$$;
revoke all on function public.customer_has_open_event_reservations(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.customer_deletion_allowed(p_shop uuid, p_customer uuid)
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
    and not public.customer_has_open_event_reservations(p_shop, p_customer)
$$;

create or replace function public.anonymize_customer_profile(p_shop uuid, p_customer uuid)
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
  ) or public.customer_has_open_event_reservations(p_shop, p_customer) then return false; end if;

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

create or replace function public.anonymize_expired_customer_profiles()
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
      coalesce((select max(order_row.pickup_at) from public.orders order_row where order_row.shop_id = customer.shop_id and order_row.customer_id = customer.id), '-infinity'::timestamptz),
      coalesce((select max(event.starts_at) from public.event_reservations reservation join public.events event on event.id = reservation.event_id where reservation.shop_id = customer.shop_id and reservation.customer_id = customer.id), '-infinity'::timestamptz)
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

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-posters', 'event-posters', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']);

create policy event_posters_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'event-posters'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create policy event_posters_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'event-posters'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create or replace function public.export_customer_data(p_shop uuid, p_identity text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_customer_id uuid;
  result jsonb;
  identities text[];
begin
  if p_shop is null or p_identity is null or char_length(p_identity) not between 1 and 128
     or (p_identity !~ '^guest:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and p_identity !~ '^U[0-9a-f]{32}$') then
    raise exception 'invalid customer identity' using errcode = '22023';
  end if;

  select identity.customer_id into v_customer_id
  from public.customer_identities identity
  where identity.shop_id = p_shop and identity.identity_id = p_identity;
  if v_customer_id is null then
    select customer.id into v_customer_id
    from public.customers customer
    where customer.shop_id = p_shop and customer.line_user_id = p_identity;
  end if;
  if v_customer_id is null then return null; end if;

  select coalesce(array_agg(identity_id), array[]::text[]) into identities
  from (
    select identity.identity_id from public.customer_identities identity
    where identity.shop_id = p_shop and identity.customer_id = v_customer_id
    union
    select customer.line_user_id from public.customers customer
    where customer.shop_id = p_shop and customer.id = v_customer_id
  ) customer_identities;

  select jsonb_build_object(
    'version', 1,
    'exported_at', now(),
    'shop', jsonb_build_object('name', shop.name, 'slug', shop.slug),
    'customer', jsonb_build_object(
      'display_name', customer.display_name,
      'phone', customer.phone,
      'phone_verified_at', customer.phone_verified_at,
      'phone_link_consent_at', customer.phone_link_consent_at,
      'phone_link_consent_version', customer.phone_link_consent_version,
      'consented_at', customer.consented_at,
      'consent_version', customer.consent_version,
      'created_at', customer.created_at
    ),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', booking.code,
        'starts_at', booking.starts_at,
        'ends_at', booking.ends_at,
        'status', booking.status,
        'source', booking.source,
        'service', service.name,
        'staff', staff.name,
        'price_satang', booking.price_satang,
        'deposit_satang', booking.deposit_satang,
        'customer_request', booking.customer_request
      ) order by booking.starts_at)
      from public.bookings booking
      left join public.services service on service.id = booking.service_id and service.shop_id = booking.shop_id
      left join public.staff staff on staff.id = booking.staff_id and staff.shop_id = booking.shop_id
      where booking.shop_id = p_shop and booking.customer_id = customer.id
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'business_date', order_row.business_date,
        'queue_no', order_row.queue_no,
        'pickup_at', order_row.pickup_at,
        'status', order_row.status,
        'pay_method', order_row.pay_method,
        'notes', order_row.notes,
        'total_satang', order_row.total_satang,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', item.name_snapshot,
            'quantity', item.qty,
            'unit_price_satang', item.unit_price_satang
          ) order by item.id)
          from public.order_items item
          where item.shop_id = order_row.shop_id and item.order_id = order_row.id
        ), '[]'::jsonb)
      ) order by order_row.pickup_at)
      from public.orders order_row
      where order_row.shop_id = p_shop and order_row.customer_id = customer.id
    ), '[]'::jsonb),
    'event_reservations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'event', event.title,
        'starts_at', event.starts_at,
        'zone', zone.name,
        'table', reservation.table_label,
        'party_size', reservation.party_size,
        'status', reservation.status,
        'deposit_satang', reservation.deposit_satang,
        'created_at', reservation.created_at
      ) order by event.starts_at)
      from public.event_reservations reservation
      join public.events event on event.id = reservation.event_id and event.shop_id = reservation.shop_id
      join public.event_zones zone on zone.id = reservation.zone_id and zone.shop_id = reservation.shop_id
      where reservation.shop_id = p_shop and reservation.customer_id = customer.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', payment.status,
        'expected_satang', payment.expected_satang,
        'paid_satang', payment.paid_satang,
        'verified_at', payment.verified_at,
        'created_at', payment.created_at
      ) order by payment.created_at)
      from public.payments payment
      where payment.shop_id = p_shop and (
        payment.booking_id in (select booking.id from public.bookings booking where booking.shop_id = p_shop and booking.customer_id = customer.id)
        or payment.order_id in (select order_row.id from public.orders order_row where order_row.shop_id = p_shop and order_row.customer_id = customer.id)
        or payment.event_reservation_id in (select reservation.id from public.event_reservations reservation where reservation.shop_id = p_shop and reservation.customer_id = customer.id)
      )
    ), '[]'::jsonb),
    'waitlist', coalesce((
      select jsonb_agg(jsonb_build_object('day', waitlist.day, 'staff', staff.name, 'created_at', waitlist.created_at) order by waitlist.day)
      from public.waitlist waitlist
      left join public.staff staff on staff.id = waitlist.staff_id and staff.shop_id = waitlist.shop_id
      where waitlist.shop_id = p_shop and waitlist.customer_id = customer.id
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('stars', review.stars, 'tags', review.tags, 'created_at', review.created_at) order by review.created_at)
      from public.reviews review
      where review.shop_id = p_shop and review.customer_id = customer.id
    ), '[]'::jsonb),
    'reference_photos', coalesce((
      select jsonb_agg(jsonb_build_object('object_path', photo.object_path, 'uploaded_at', photo.created_at, 'booking_code', booking.code) order by photo.created_at)
      from public.booking_reference_photos photo
      left join public.bookings booking on booking.id = photo.booking_id and booking.shop_id = photo.shop_id
      where photo.shop_id = p_shop and photo.customer_id = customer.id
    ), '[]'::jsonb),
    'line_messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'direction', message.direction,
        'message', message.body,
        'status', message.status,
        'created_at', message.created_at,
        'sent_at', message.sent_at
      ) order by message.created_at)
      from public.line_messages message
      join public.line_conversations conversation on conversation.id = message.conversation_id and conversation.shop_id = message.shop_id
      where message.shop_id = p_shop and conversation.line_user_id = any(identities)
    ), '[]'::jsonb)
  ) into result
  from public.shops shop
  join public.customers customer on customer.shop_id = shop.id and customer.id = v_customer_id
  where shop.id = p_shop;

  return result;
end;
$$;

alter table public.events
  add column venue_name text check (char_length(venue_name) between 1 and 120),
  add column venue_address text check (char_length(venue_address) between 1 and 300),
  add column venue_map_url text check (venue_map_url ~ '^https://' and char_length(venue_map_url) <= 500);
