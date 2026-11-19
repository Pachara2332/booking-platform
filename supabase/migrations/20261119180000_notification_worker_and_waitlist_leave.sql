create or replace function public.invoke_notification_worker() returns void
language plpgsql security definer set search_path = public as $$
declare
  worker_url text;
  worker_secret text;
begin
  select decrypted_secret into worker_url from vault.decrypted_secrets where name = 'notification_worker_url' limit 1;
  select decrypted_secret into worker_secret from vault.decrypted_secrets where name = 'notification_worker_secret' limit 1;
  if coalesce(worker_url, '') = '' or coalesce(worker_secret, '') = '' then
    return;
  end if;
  perform net.http_get(worker_url, headers := jsonb_build_object('Authorization', 'Bearer ' || worker_secret), timeout_milliseconds := 30000);
end;
$$;
revoke all on function public.invoke_notification_worker() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_net;
    create extension if not exists pg_cron;
    perform cron.schedule('notification-worker', '* * * * *', 'select public.invoke_notification_worker()');
  end if;
end;
$$;

create or replace function public.notify_event_waitlist(p_zone uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  zone public.event_zones;
  free int;
  w record;
begin
  select * into zone from public.event_zones where id = p_zone;
  if not found or exists (select 1 from public.events where id = zone.event_id and (cancelled_at is not null or starts_at <= now() or (booking_closes_at is not null and booking_closes_at <= now()))) then
    return;
  end if;
  select zone.table_count - coalesce(sum(case when zone.kind = 'ticket' then party_size else 1 end), 0) into free
    from public.event_reservations where zone_id = zone.id and status <> 'cancelled' and not (status = 'pending_payment' and hold_expires_at < now());
  for w in
    select wl.id, wl.shop_id, wl.party_size, c.line_user_id
      from public.event_waitlist wl join public.customers c on c.id = wl.customer_id and c.shop_id = wl.shop_id
     where wl.zone_id = zone.id and wl.status = 'waiting'
     order by wl.created_at
  loop
    exit when free <= 0;
    continue when zone.kind = 'ticket' and w.party_size > free;
    update public.event_waitlist set status = 'notified', notified_at = now() where id = w.id;
    perform public.enqueue_line_notification(w.shop_id, w.line_user_id, 'event_waitlist_open', jsonb_build_object('waitlistId', w.id));
    free := free - case when zone.kind = 'ticket' then w.party_size else 1 end;
  end loop;
end;
$$;
revoke all on function public.notify_event_waitlist(uuid) from public, anon, authenticated;

create or replace function public.event_waitlist_on_reservation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.event_waitlist set status = 'booked'
      where event_id = new.event_id and customer_id = new.customer_id and status in ('waiting', 'notified');
    return new;
  end if;
  if new.status <> 'cancelled' or old.status = 'cancelled' then
    return new;
  end if;
  perform public.notify_event_waitlist(new.zone_id);
  return new;
end;
$$;

create or replace function public.event_waitlist_on_zone_growth() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.table_count > old.table_count then
    perform public.notify_event_waitlist(new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.event_waitlist_on_zone_growth() from public, anon, authenticated;
create trigger event_zones_waitlist after update of table_count on public.event_zones
  for each row execute function public.event_waitlist_on_zone_growth();

create or replace function public.leave_event_waitlist(p_customer uuid, p_entry uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  entry public.event_waitlist;
begin
  update public.event_waitlist set status = 'cancelled'
    where id = p_entry and customer_id = p_customer and status in ('waiting', 'notified')
    returning * into entry;
  if not found then
    raise exception 'waitlist entry not found' using errcode = 'P0001';
  end if;
  if entry.notified_at is not null then
    perform public.notify_event_waitlist(entry.zone_id);
  end if;
end;
$$;
revoke all on function public.leave_event_waitlist(uuid, uuid) from public, anon, authenticated;
grant execute on function public.leave_event_waitlist(uuid, uuid) to service_role;
