alter table public.event_reservations
  add column ticket_code text not null default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
    check (ticket_code ~ '^[0-9A-F]{10}$');
create unique index event_reservations_ticket_code_key on public.event_reservations (shop_id, ticket_code);

create or replace function public.check_event_reservation_update() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.shop_id, new.event_id, new.zone_id, new.customer_id, new.party_size, new.deposit_satang, new.hold_expires_at, new.created_at, new.ticket_code)
     is distinct from (old.shop_id, old.event_id, old.zone_id, old.customer_id, old.party_size, old.deposit_satang, old.hold_expires_at, old.created_at, old.ticket_code) then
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
