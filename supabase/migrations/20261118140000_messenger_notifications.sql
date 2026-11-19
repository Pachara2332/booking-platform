create table public.messenger_notifications (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  psid text not null check (psid ~ '^\d{5,30}$'),
  customer_id uuid not null,
  template text not null,
  payload jsonb not null default '{}'::jsonb,
  status public.outbox_status not null default 'pending',
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index messenger_notifications_pending_idx on public.messenger_notifications (next_attempt_at, created_at)
where status in ('pending', 'processing');
create index messenger_notifications_shop_psid_idx on public.messenger_notifications (shop_id, psid);

alter table public.messenger_notifications enable row level security;
create policy messenger_notifications_select on public.messenger_notifications for select to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]));

create table public.messenger_link_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  customer_id uuid not null,
  expires_at timestamptz not null default now() + interval '10 minutes',
  used_at timestamptz,
  foreign key (customer_id, shop_id) references public.customers (id, shop_id) on delete cascade
);
alter table public.messenger_link_requests enable row level security;

create function public.create_messenger_link_request(p_shop uuid, p_customer uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  result uuid;
begin
  if not exists (select 1 from public.shops where id = p_shop and active and messenger_page_id is not null)
     or not exists (select 1 from public.customers where id = p_customer and shop_id = p_shop and line_user_id not like 'deleted:%') then
    return null;
  end if;
  delete from public.messenger_link_requests where expires_at < now() - interval '1 day';
  insert into public.messenger_link_requests (shop_id, customer_id) values (p_shop, p_customer) returning id into result;
  return result;
end;
$$;
revoke all on function public.create_messenger_link_request(uuid, uuid) from public, anon, authenticated;
grant execute on function public.create_messenger_link_request(uuid, uuid) to service_role;

create function public.link_messenger_customer(p_shop uuid, p_request uuid, p_psid text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  if p_shop is null or p_request is null or p_psid is null or p_psid !~ '^\d{5,30}$' then
    raise exception 'invalid Messenger link' using errcode = '22023';
  end if;
  update public.messenger_link_requests set used_at = now()
    where id = p_request and shop_id = p_shop and used_at is null and expires_at > now()
    returning customer_id into target;
  if target is null
     or not exists (select 1 from public.shops where id = p_shop and active and messenger_page_id is not null)
     or not exists (select 1 from public.customers where id = target and shop_id = p_shop and line_user_id not like 'deleted:%') then
    return false;
  end if;
  update public.messenger_notifications set status = 'cancelled', last_error = 'Messenger link moved', lease_token = null, lease_until = null
    where shop_id = p_shop and psid = p_psid and customer_id <> target and status in ('pending', 'processing');
  insert into public.customer_identities (shop_id, identity_id, customer_id)
  values (p_shop, 'messenger:' || p_psid, target)
  on conflict (shop_id, identity_id) do update set customer_id = excluded.customer_id;
  return true;
end;
$$;
revoke all on function public.link_messenger_customer(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.link_messenger_customer(uuid, uuid, text) to service_role;

create or replace function public.enqueue_line_notification(p_shop uuid, p_to text, p_template text, p_payload jsonb, p_at timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_to ~ '^U[0-9a-f]{32}$' and exists (
    select 1 from public.shops where id = p_shop and active and line_channel_id is not null and line_token_secret_id is not null
  ) then
    insert into public.notifications_outbox (shop_id, to_line_user_id, template, payload, next_attempt_at)
    values (p_shop, p_to, p_template, p_payload, p_at);
  end if;
  if p_template !~ '^shop_' then
    insert into public.messenger_notifications (shop_id, psid, customer_id, template, payload, next_attempt_at)
    select p_shop, substr(identity.identity_id, 11), customer.id, p_template, p_payload, p_at
    from public.customers customer
    join public.customer_identities identity on identity.shop_id = customer.shop_id and identity.customer_id = customer.id
    join public.shops shop on shop.id = customer.shop_id
    where customer.shop_id = p_shop and customer.line_user_id = p_to
      and identity.identity_id ~ '^messenger:\d{5,30}$'
      and shop.active and shop.messenger_page_id is not null and shop.messenger_token_secret_id is not null and shop.messenger_app_secret_secret_id is not null;
  end if;
end;
$$;
revoke all on function public.enqueue_line_notification(uuid, text, text, jsonb, timestamptz) from public, anon, authenticated, service_role;

create function public.claim_messenger_notifications(p_limit int default 20)
returns setof public.messenger_notifications
language plpgsql security definer set search_path = '' as $$
begin
  update public.messenger_notifications notification set status = 'cancelled', last_error = 'outside 24-hour messaging window',
    lease_token = null, lease_until = null
  where ((notification.status = 'pending' and notification.next_attempt_at <= now())
      or (notification.status = 'processing' and notification.lease_until < now()))
    and not exists (
      select 1 from public.messenger_conversations conversation
      where conversation.shop_id = notification.shop_id and conversation.psid = notification.psid
        and conversation.last_customer_message_at > now() - interval '24 hours'
    );
  update public.messenger_notifications notification set status = 'cancelled', last_error = 'Messenger link moved',
    lease_token = null, lease_until = null
  where notification.status in ('pending', 'processing')
    and not exists (
      select 1 from public.customer_identities identity
      where identity.shop_id = notification.shop_id and identity.identity_id = 'messenger:' || notification.psid
        and identity.customer_id = notification.customer_id
    );
  update public.messenger_notifications set status = 'failed', last_error = 'delivery attempts exhausted', lease_token = null, lease_until = null
    where attempts >= 8 and ((status = 'processing' and lease_until < now()) or status = 'pending');
  return query
  update public.messenger_notifications notification set
    status = 'processing', attempts = notification.attempts + 1,
    lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
  where notification.id in (
    select queued.id from public.messenger_notifications queued
    where (queued.status = 'pending' and queued.next_attempt_at <= now())
       or (queued.status = 'processing' and queued.lease_until < now())
    order by queued.next_attempt_at, queued.created_at
    for update skip locked limit least(greatest(p_limit, 1), 100)
  ) returning notification.*;
end;
$$;
revoke all on function public.claim_messenger_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_messenger_notifications(int) to service_role;

create function public.finish_messenger_notification(p_id uuid, p_lease uuid, p_outcome text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome is null or p_outcome not in ('sent', 'retry', 'failed', 'cancelled') then
    raise exception 'invalid notification outcome' using errcode = '22023';
  end if;
  update public.messenger_notifications set
    status = case when p_outcome = 'sent' then 'sent'::public.outbox_status
                  when p_outcome = 'retry' and attempts < 8 then 'pending'::public.outbox_status
                  when p_outcome = 'cancelled' then 'cancelled'::public.outbox_status
                  else 'failed'::public.outbox_status end,
    next_attempt_at = case when p_outcome = 'retry' then now() + make_interval(secs => least(3600, (power(2, attempts) * 30)::int))
      else next_attempt_at end,
    sent_at = case when p_outcome = 'sent' then now() else sent_at end,
    last_error = case when p_outcome = 'sent' then null else left(p_error, 300) end,
    lease_token = null, lease_until = null
  where id = p_id and lease_token = p_lease and status = 'processing';
end;
$$;
revoke all on function public.finish_messenger_notification(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_messenger_notification(uuid, uuid, text, text) to service_role;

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
  delete from public.messenger_conversations conversation
  where conversation.shop_id = p_shop and 'messenger:' || conversation.psid = any(identities);
  delete from public.messenger_notifications notification
  where notification.shop_id = p_shop and 'messenger:' || notification.psid = any(identities);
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
    ), '[]'::jsonb),
    'messenger_messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'direction', message.direction,
        'message', message.body,
        'status', message.status,
        'created_at', message.created_at,
        'sent_at', message.sent_at
      ) order by message.created_at)
      from public.messenger_messages message
      join public.messenger_conversations conversation on conversation.id = message.conversation_id and conversation.shop_id = message.shop_id
      where message.shop_id = p_shop and 'messenger:' || conversation.psid = any(identities)
    ), '[]'::jsonb)
  ) into result
  from public.shops shop
  join public.customers customer on customer.shop_id = shop.id and customer.id = v_customer_id
  where shop.id = p_shop;

  return result;
end;
$$;
