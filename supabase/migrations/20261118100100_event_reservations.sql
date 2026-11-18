create type public.event_reservation_status as enum ('confirmed', 'arrived', 'no_show', 'cancelled');

create table public.events (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 2000),
  starts_at timestamptz not null,
  doors_open_at timestamptz,
  table_count int not null check (table_count between 1 and 500),
  max_party_size int not null default 10 check (max_party_size between 1 and 50),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, shop_id),
  check (doors_open_at is null or doors_open_at <= starts_at)
);
create index events_shop_starts_idx on public.events (shop_id, starts_at);
create trigger events_updated_at before update on public.events for each row execute function public.set_updated_at();

create table public.event_reservations (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  event_id uuid not null,
  customer_id uuid not null,
  party_size int not null check (party_size between 1 and 50),
  status public.event_reservation_status not null default 'confirmed',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (event_id, shop_id) references public.events (id, shop_id),
  foreign key (customer_id, shop_id) references public.customers (id, shop_id)
);
create unique index event_reservations_one_per_customer on public.event_reservations (event_id, customer_id) where status <> 'cancelled';
create index event_reservations_event_idx on public.event_reservations (event_id, status);
create index event_reservations_customer_idx on public.event_reservations (customer_id);
create trigger event_reservations_updated_at before update on public.event_reservations for each row execute function public.set_updated_at();

create or replace function public.check_event_reservation_update() returns trigger
language plpgsql as $$
begin
  if (new.shop_id, new.event_id, new.customer_id, new.party_size, new.created_at)
     is distinct from (old.shop_id, old.event_id, old.customer_id, old.party_size, old.created_at) then
    raise exception 'only reservation status can change' using errcode = 'P0001';
  end if;
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception 'cancelled reservation cannot be reopened' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger event_reservations_guard before update on public.event_reservations for each row execute function public.check_event_reservation_update();

alter table public.events enable row level security;
alter table public.event_reservations enable row level security;

create policy events_select on public.events for select to authenticated using (public.is_member(shop_id));
create policy events_write on public.events for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));
create policy event_reservations_select on public.event_reservations for select to authenticated using (public.is_member(shop_id));
create policy event_reservations_update on public.event_reservations for update to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

create or replace function public.create_event_reservation(
  p_shop uuid,
  p_customer uuid,
  p_event uuid,
  p_party_size int
) returns public.event_reservations
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  ev public.events;
  result public.event_reservations;
begin
  select * into shop from public.shops where id = p_shop and active and type = 'event';
  if not found then
    raise exception 'shop % is not an active event shop', p_shop using errcode = 'P0001';
  end if;
  select * into ev from public.events where id = p_event and shop_id = p_shop and active for update;
  if not found then
    raise exception 'event unavailable' using errcode = 'P0006';
  end if;
  if ev.starts_at <= now() then
    raise exception 'event already started' using errcode = 'P0002';
  end if;
  if p_party_size is null or p_party_size < 1 or p_party_size > ev.max_party_size then
    raise exception 'party size out of range' using errcode = 'P0015';
  end if;
  if not exists (select 1 from public.customers where id = p_customer and shop_id = p_shop) then
    raise exception 'customer not found' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.event_reservations where event_id = p_event and customer_id = p_customer and status <> 'cancelled') then
    raise exception 'already reserved' using errcode = 'P0016';
  end if;
  if (select count(*) from public.event_reservations r join public.events e on e.id = r.event_id
      where r.customer_id = p_customer and r.status = 'confirmed' and e.starts_at > now()) >= shop.max_active_per_customer then
    raise exception 'too many active reservations' using errcode = 'P0011';
  end if;
  if (select count(*) from public.event_reservations where event_id = p_event and status <> 'cancelled') >= ev.table_count then
    raise exception 'event full' using errcode = 'P0017';
  end if;
  insert into public.event_reservations (shop_id, event_id, customer_id, party_size)
  values (p_shop, p_event, p_customer, p_party_size)
  returning * into result;
  return result;
end;
$$;
revoke all on function public.create_event_reservation(uuid, uuid, uuid, int) from public, anon, authenticated;
grant execute on function public.create_event_reservation(uuid, uuid, uuid, int) to service_role;

create or replace function public.cancel_event_reservation(p_reservation uuid, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r public.event_reservations;
  ev public.events;
  shop public.shops;
begin
  select * into r from public.event_reservations where id = p_reservation and customer_id = p_customer for update;
  if not found or r.status <> 'confirmed' then
    raise exception 'reservation cannot change' using errcode = 'P0007';
  end if;
  select * into ev from public.events where id = r.event_id;
  select * into shop from public.shops where id = r.shop_id;
  if ev.starts_at - make_interval(hours => shop.cancel_before_hours) < now() then
    raise exception 'too close to event' using errcode = 'P0008';
  end if;
  update public.event_reservations set status = 'cancelled' where id = r.id;
end;
$$;
revoke all on function public.cancel_event_reservation(uuid, uuid) from public, anon, authenticated;
grant execute on function public.cancel_event_reservation(uuid, uuid) to service_role;

create or replace function public.set_opening_hours(p_shop uuid, p_days jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  shop_type public.shop_type;
begin
  if not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select type into shop_type from public.shops where id = p_shop;
  if shop_type not in ('food', 'event') and exists (
    select 1 from jsonb_array_elements(p_days) d
    where coalesce((d ->> 'is_24_hours')::boolean, false)
      or (d ->> 'closes')::time < (d ->> 'opens')::time
  ) then
    raise exception 'overnight hours are only supported for food and event shops' using errcode = 'P0001';
  end if;
  delete from public.opening_hours where shop_id = p_shop;
  insert into public.opening_hours (shop_id, weekday, opens, closes, is_24_hours)
  select p_shop, (d ->> 'weekday')::smallint, (d ->> 'opens')::time, (d ->> 'closes')::time,
    coalesce((d ->> 'is_24_hours')::boolean, false)
  from jsonb_array_elements(p_days) d;
end;
$$;
