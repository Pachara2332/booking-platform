create or replace function public.cancel_event(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  ev public.events;
  unpaid uuid[];
  n int;
begin
  select * into ev from public.events where id = p_event for update;
  if not found or not public.is_member(ev.shop_id, array['owner']::public.member_role[]) then
    raise exception 'owner access required' using errcode = '42501';
  end if;
  if ev.cancelled_at is not null then
    return 0;
  end if;
  if ev.starts_at <= now() then
    raise exception 'event already started' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(id), '{}') into unpaid from public.event_reservations
    where event_id = ev.id and status = 'pending_payment' and hold_expires_at > now();
  update public.events set cancelled_at = now(), active = false where id = ev.id;
  update public.event_reservations set status = 'cancelled'
    where event_id = ev.id and status in ('pending_payment', 'confirmed');
  get diagnostics n = row_count;
  perform public.enqueue_line_notification(r.shop_id, c.line_user_id, 'event_reservation_cancelled', jsonb_build_object('reservationId', r.id, 'startsAt', ev.starts_at))
    from public.event_reservations r join public.customers c on c.id = r.customer_id and c.shop_id = r.shop_id
   where r.id = any(unpaid);
  return n;
end;
$$;
revoke all on function public.cancel_event(uuid) from public, anon;
grant execute on function public.cancel_event(uuid) to authenticated;

create or replace function public.event_rescheduled() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  if new.starts_at = old.starts_at or new.cancelled_at is not null then
    return new;
  end if;
  for r in
    select res.id, res.shop_id, res.status, c.line_user_id
      from public.event_reservations res join public.customers c on c.id = res.customer_id and c.shop_id = res.shop_id
     where res.event_id = new.id and res.status in ('pending_payment', 'confirmed')
  loop
    update public.notifications_outbox set status = 'cancelled'
      where shop_id = r.shop_id and template = 'event_reservation_reminder' and payload ->> 'reservationId' = r.id::text and status = 'pending';
    update public.messenger_notifications set status = 'cancelled'
      where shop_id = r.shop_id and template = 'event_reservation_reminder' and payload ->> 'reservationId' = r.id::text and status = 'pending';
    perform public.enqueue_line_notification(r.shop_id, r.line_user_id, 'event_reservation_rescheduled', jsonb_build_object('reservationId', r.id, 'startsAt', new.starts_at));
    if r.status = 'confirmed' and new.starts_at > now() + interval '1 day' then
      perform public.enqueue_line_notification(r.shop_id, r.line_user_id, 'event_reservation_reminder', jsonb_build_object('reservationId', r.id, 'startsAt', new.starts_at), new.starts_at - interval '1 day');
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.event_rescheduled() from public, anon, authenticated;
create trigger events_rescheduled after update of starts_at on public.events for each row execute function public.event_rescheduled();

create or replace function public.staff_update_event_reservation(p_reservation uuid, p_zone uuid, p_party_size int) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  r public.event_reservations;
  zone public.event_zones;
  units int;
  result public.event_reservations;
begin
  select * into r from public.event_reservations where id = p_reservation for update;
  if not found or not public.is_member(r.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if r.status not in ('pending_payment', 'confirmed') then
    raise exception 'reservation cannot change' using errcode = 'P0007';
  end if;
  select * into zone from public.event_zones where id = p_zone and event_id = r.event_id and shop_id = r.shop_id for update;
  if not found then
    raise exception 'zone unavailable' using errcode = 'P0006';
  end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > zone.max_party_size then
    raise exception 'party size out of range' using errcode = 'P0015';
  end if;
  units := case when zone.kind = 'ticket' then p_party_size else 1 end;
  if zone.deposit_satang * units <> r.deposit_satang then
    raise exception 'price changes' using errcode = 'P0021';
  end if;
  if (select coalesce(sum(case when zone.kind = 'ticket' then party_size else 1 end), 0) from public.event_reservations
      where zone_id = p_zone and status <> 'cancelled' and id <> r.id) + units > zone.table_count then
    raise exception 'zone full' using errcode = 'P0017';
  end if;
  update public.event_reservations
     set zone_id = p_zone, party_size = p_party_size, table_label = case when p_zone = r.zone_id then table_label end
   where id = r.id
  returning * into result;
  return result;
end;
$$;
revoke all on function public.staff_update_event_reservation(uuid, uuid, int) from public, anon;
grant execute on function public.staff_update_event_reservation(uuid, uuid, int) to authenticated;

create or replace function public.guard_event_reservation_per_phone() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_phone text;
begin
  if new.status = 'arrived' then
    return new;
  end if;
  select phone into v_phone from public.customers where id = new.customer_id and shop_id = new.shop_id;
  if v_phone is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.event_id::text || v_phone, 5));
  if exists (
    select 1 from public.event_reservations r join public.customers c on c.id = r.customer_id and c.shop_id = r.shop_id
     where r.event_id = new.event_id and r.id <> new.id and r.status <> 'cancelled' and c.phone = v_phone
       and not (r.status = 'pending_payment' and r.hold_expires_at < now())
  ) then
    raise exception 'phone already reserved this event' using errcode = 'P0016';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_event_reservation_per_phone() from public, anon, authenticated;
create trigger event_reservations_per_phone before insert on public.event_reservations for each row execute function public.guard_event_reservation_per_phone();
