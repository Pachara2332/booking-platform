alter table public.shops add column line_notify_user_id text
  check (line_notify_user_id is null or line_notify_user_id ~ '^U[0-9a-f]{32}$');

alter table public.notifications_outbox
  add column lease_token uuid,
  add column lease_until timestamptz,
  add column sent_at timestamptz;

create index outbox_processing_lease_idx on public.notifications_outbox (lease_until) where status = 'processing';

create or replace function public.enqueue_line_notification(p_shop uuid, p_to text, p_template text, p_payload jsonb, p_at timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_to ~ '^U[0-9a-f]{32}$' and exists (
    select 1 from public.shops where id = p_shop and active and line_channel_id is not null and line_token_secret_id is not null
  ) then
    insert into public.notifications_outbox (shop_id, to_line_user_id, template, payload, next_attempt_at)
    values (p_shop, p_to, p_template, p_payload, p_at);
  end if;
end;
$$;
revoke all on function public.enqueue_line_notification(uuid, text, text, jsonb, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.booking_line_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  customer_line text;
  shop_line text;
  event_payload jsonb;
begin
  select line_user_id into customer_line from public.customers where id = new.customer_id and shop_id = new.shop_id;
  select line_notify_user_id into shop_line from public.shops where id = new.shop_id;
  event_payload := jsonb_build_object('bookingId', new.id, 'code', new.code, 'startsAt', new.starts_at);

  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status = 'pending_payment') then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'booking_confirmed', event_payload);
    perform public.enqueue_line_notification(new.shop_id, shop_line, 'shop_booking_new', event_payload);
  end if;

  if tg_op = 'UPDATE' and old.status = 'confirmed' and new.status = 'confirmed' and new.starts_at is distinct from old.starts_at then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'booking_rescheduled', event_payload);
  end if;

  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status in ('confirmed', 'arrived') then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'booking_cancelled', event_payload);
  end if;

  if tg_op = 'UPDATE' and (new.status = 'cancelled' or new.starts_at is distinct from old.starts_at) then
    update public.notifications_outbox set status = 'cancelled'
      where shop_id = new.shop_id and template = 'booking_reminder' and payload ->> 'bookingId' = new.id::text and status = 'pending';
  end if;

  if new.status = 'confirmed' and new.starts_at > now() + interval '1 day'
     and (tg_op = 'INSERT' or old.status = 'pending_payment' or new.starts_at is distinct from old.starts_at) then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'booking_reminder', event_payload, new.starts_at - interval '1 day');
  end if;
  return new;
end;
$$;
create trigger bookings_line_events after insert or update of status, starts_at on public.bookings
for each row execute function public.booking_line_events();

create or replace function public.order_line_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  customer_line text;
  shop_line text;
  event_payload jsonb;
begin
  select line_user_id into customer_line from public.customers where id = new.customer_id and shop_id = new.shop_id;
  select line_notify_user_id into shop_line from public.shops where id = new.shop_id;
  event_payload := jsonb_build_object('orderId', new.id, 'queueNo', new.queue_no, 'pickupAt', new.pickup_at);
  if new.status = 'wait' and (tg_op = 'INSERT' or old.status = 'pending_payment') then
    perform public.enqueue_line_notification(new.shop_id, shop_line, 'shop_order_new', event_payload);
  end if;
  if tg_op = 'UPDATE' and new.status = 'ready' and old.status <> 'ready' then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'order_ready', event_payload);
  end if;
  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status in ('wait', 'cooking', 'ready') then
    perform public.enqueue_line_notification(new.shop_id, customer_line, 'order_cancelled', event_payload);
  end if;
  return new;
end;
$$;
create trigger orders_line_events after insert or update of status on public.orders
for each row execute function public.order_line_events();

create or replace function public.claim_line_notifications(p_limit int default 20)
returns setof public.notifications_outbox
language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications_outbox set status = 'failed', last_error = 'delivery attempts exhausted'
    where attempts >= 8 and ((status = 'processing' and lease_until < now()) or status = 'pending');
  return query
  update public.notifications_outbox outbox set
    status = 'processing', attempts = outbox.attempts + 1,
    lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
  where id in (
    select id from public.notifications_outbox
    where (status = 'pending' and next_attempt_at <= now())
       or (status = 'processing' and lease_until < now())
    order by next_attempt_at, created_at
    for update skip locked limit least(greatest(p_limit, 1), 100)
  ) returning outbox.*;
end;
$$;
revoke all on function public.claim_line_notifications(int) from public, anon, authenticated;
grant execute on function public.claim_line_notifications(int) to service_role;

create or replace function public.finish_line_notification(p_id uuid, p_lease uuid, p_outcome text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'cancelled') then
    raise exception 'invalid notification outcome' using errcode = '22023';
  end if;
  update public.notifications_outbox set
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
revoke all on function public.finish_line_notification(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_line_notification(uuid, uuid, text, text) to service_role;

create or replace function public.configure_line_channel(p_shop uuid, p_channel_id text, p_token text, p_notify_user_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  secret_id uuid;
  previous_channel_id text;
begin
  if p_channel_id !~ '^\d{8,20}$' or (p_token is not null and (char_length(p_token) < 20 or char_length(p_token) > 1024))
     or (p_notify_user_id is not null and p_notify_user_id !~ '^U[0-9a-f]{32}$') then
    raise exception 'invalid LINE channel settings' using errcode = '22023';
  end if;
  select line_token_secret_id, line_channel_id into secret_id, previous_channel_id from public.shops where id = p_shop for update;
  if not found then
    raise exception 'shop not found' using errcode = 'P0001';
  end if;
  if p_token is null and (secret_id is null or p_channel_id is distinct from previous_channel_id) then
    raise exception 'LINE token required' using errcode = '22023';
  end if;
  if secret_id is null then
    secret_id := vault.create_secret(p_token, 'line-channel-' || p_shop::text);
  elsif p_token is not null then
    perform vault.update_secret(secret_id, p_token);
  end if;
  update public.shops set line_channel_id = p_channel_id, line_token_secret_id = secret_id,
    line_notify_user_id = p_notify_user_id where id = p_shop;
end;
$$;
revoke all on function public.configure_line_channel(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.configure_line_channel(uuid, text, text, text) to service_role;

create or replace function public.line_delivery_token(p_shop uuid)
returns text language sql stable security definer set search_path = '' as $$
  select v.decrypted_secret from public.shops s
  join vault.decrypted_secrets v on v.id = s.line_token_secret_id
  where s.id = p_shop and s.active
$$;
revoke all on function public.line_delivery_token(uuid) from public, anon, authenticated;
grant execute on function public.line_delivery_token(uuid) to service_role;
