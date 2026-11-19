create index audit_log_entity_idx on public.audit_log (shop_id, entity, created_at desc);

create or replace function public.audit_event_reservation() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  changes jsonb := '{}'::jsonb;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is null then
      return new;
    end if;
    insert into public.audit_log (shop_id, actor, action, entity, entity_id, data)
    values (new.shop_id, auth.uid(), 'walk_in', 'event_reservation', new.id,
      jsonb_build_object('eventId', new.event_id, 'source', auth.role(), 'changes', jsonb_build_object('status', jsonb_build_array(null, new.status), 'party_size', jsonb_build_array(null, new.party_size))));
    return new;
  end if;
  if new.status is distinct from old.status then changes := changes || jsonb_build_object('status', jsonb_build_array(old.status, new.status)); end if;
  if new.table_label is distinct from old.table_label then changes := changes || jsonb_build_object('table_label', jsonb_build_array(old.table_label, new.table_label)); end if;
  if new.zone_id is distinct from old.zone_id then changes := changes || jsonb_build_object('zone_id', jsonb_build_array(old.zone_id, new.zone_id)); end if;
  if new.party_size is distinct from old.party_size then changes := changes || jsonb_build_object('party_size', jsonb_build_array(old.party_size, new.party_size)); end if;
  if new.arrived_count is distinct from old.arrived_count then changes := changes || jsonb_build_object('arrived_count', jsonb_build_array(old.arrived_count, new.arrived_count)); end if;
  if changes = '{}'::jsonb then
    return new;
  end if;
  insert into public.audit_log (shop_id, actor, action, entity, entity_id, data)
  values (new.shop_id, auth.uid(), 'update', 'event_reservation', new.id,
    jsonb_build_object('eventId', new.event_id, 'source', auth.role(), 'changes', changes));
  return new;
end;
$$;
revoke all on function public.audit_event_reservation() from public, anon, authenticated;
create trigger event_reservations_audit after insert or update on public.event_reservations for each row execute function public.audit_event_reservation();

alter table public.shops
  add column billing_plan text not null default 'trial' check (billing_plan in ('trial', 'monthly', 'per_booking', 'monthly_plus_booking')),
  add column monthly_fee_satang int not null default 0 check (monthly_fee_satang between 0 and 100000000),
  add column booking_fee_satang int not null default 0 check (booking_fee_satang between 0 and 10000000);

create or replace function public.guard_shop_billing() returns trigger
language plpgsql as $$
begin
  if (new.billing_plan, new.monthly_fee_satang, new.booking_fee_satang) is distinct from (old.billing_plan, old.monthly_fee_satang, old.booking_fee_satang)
     and auth.role() <> 'service_role' then
    raise exception 'shop billing changes only through admin_set_shop_billing' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger shops_billing_guard before update on public.shops for each row execute function public.guard_shop_billing();

create or replace function public.admin_set_shop_billing(p_shop uuid, p_actor uuid, p_plan text, p_monthly int, p_booking int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'platform admin only' using errcode = '42501';
  end if;
  update public.shops set billing_plan = p_plan, monthly_fee_satang = p_monthly, booking_fee_satang = p_booking where id = p_shop;
  if not found then
    raise exception 'shop not found' using errcode = 'P0002';
  end if;
  insert into public.audit_log (shop_id, actor, action, entity, entity_id, data)
  values (p_shop, p_actor, 'update', 'shop_billing', p_shop, jsonb_build_object('plan', p_plan, 'monthly_fee_satang', p_monthly, 'booking_fee_satang', p_booking));
end;
$$;
revoke all on function public.admin_set_shop_billing(uuid, uuid, text, int, int) from public, anon, authenticated;
grant execute on function public.admin_set_shop_billing(uuid, uuid, text, int, int) to service_role;

create or replace function public.admin_shop_usage(p_start timestamptz, p_end timestamptz)
returns table (shop_id uuid, bookings bigint, orders bigint, reservations bigint, paid_satang bigint)
language sql stable security definer set search_path = public as $$
  select s.id,
    (select count(*) from public.bookings b where b.shop_id = s.id and b.created_at >= p_start and b.created_at < p_end and b.status <> 'cancelled'),
    (select count(*) from public.orders o where o.shop_id = s.id and o.created_at >= p_start and o.created_at < p_end and o.status <> 'cancelled'),
    (select count(*) from public.event_reservations r where r.shop_id = s.id and r.created_at >= p_start and r.created_at < p_end and r.status <> 'cancelled'),
    (select coalesce(sum(p.paid_satang), 0)::bigint from public.payments p where p.shop_id = s.id and p.status = 'verified' and p.verified_at >= p_start and p.verified_at < p_end)
  from public.shops s;
$$;
revoke all on function public.admin_shop_usage(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_shop_usage(timestamptz, timestamptz) to service_role;
