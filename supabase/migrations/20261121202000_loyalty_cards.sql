create table public.loyalty_cards (
  shop_id uuid primary key references public.shops on delete cascade,
  enabled boolean not null default false,
  stamps_required int not null default 10 check (stamps_required between 2 and 20),
  reward text not null check (char_length(reward) between 1 and 100),
  updated_at timestamptz not null default now()
);
create trigger loyalty_cards_updated_at before update on public.loyalty_cards for each row execute function public.set_updated_at();

create table public.loyalty_redemptions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  stamps_used int not null check (stamps_used > 0),
  reward text not null,
  redeemed_by uuid,
  created_at timestamptz not null default now(),
  unique (id, shop_id)
);
create index loyalty_redemptions_shop_idx on public.loyalty_redemptions (shop_id, created_at);

create table public.loyalty_stamps (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  customer_id uuid not null,
  source text not null check (source in ('booking', 'order', 'event_reservation')),
  source_id uuid not null,
  redemption_id uuid,
  created_at timestamptz not null default now(),
  unique (source, source_id),
  foreign key (customer_id, shop_id) references public.customers (id, shop_id) on delete cascade,
  foreign key (redemption_id, shop_id) references public.loyalty_redemptions (id, shop_id)
);
create index loyalty_stamps_customer_idx on public.loyalty_stamps (shop_id, customer_id) where redemption_id is null;

alter table public.loyalty_cards enable row level security;
alter table public.loyalty_redemptions enable row level security;
alter table public.loyalty_stamps enable row level security;

create policy loyalty_cards_select on public.loyalty_cards for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy loyalty_cards_write on public.loyalty_cards for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));
create policy loyalty_redemptions_select on public.loyalty_redemptions for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy loyalty_stamps_select on public.loyalty_stamps for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

create or replace function public.loyalty_stamp_on_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  kind text := case tg_table_name when 'bookings' then 'booking' when 'orders' then 'order' else 'event_reservation' end;
  target text := case tg_table_name when 'bookings' then 'completed' when 'orders' then 'picked' else 'arrived' end;
begin
  if new.customer_id is distinct from old.customer_id and new.customer_id is not null then
    update public.loyalty_stamps set customer_id = new.customer_id where source = kind and source_id = new.id;
  end if;
  if new.status::text = old.status::text then
    return new;
  end if;
  if new.status::text = target then
    if new.customer_id is not null and exists (select 1 from public.loyalty_cards card where card.shop_id = new.shop_id and card.enabled) then
      insert into public.loyalty_stamps (shop_id, customer_id, source, source_id)
      values (new.shop_id, new.customer_id, kind, new.id)
      on conflict (source, source_id) do nothing;
    end if;
  elsif old.status::text = target then
    delete from public.loyalty_stamps where source = kind and source_id = new.id and redemption_id is null;
  end if;
  return new;
end;
$$;
revoke all on function public.loyalty_stamp_on_status() from public, anon, authenticated;

create trigger bookings_loyalty_stamp after update of status, customer_id on public.bookings
  for each row execute function public.loyalty_stamp_on_status();
create trigger orders_loyalty_stamp after update of status, customer_id on public.orders
  for each row execute function public.loyalty_stamp_on_status();
create trigger event_reservations_loyalty_stamp after update of status, customer_id on public.event_reservations
  for each row execute function public.loyalty_stamp_on_status();

create or replace function public.clear_loyalty_stamps() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.loyalty_stamps where shop_id = new.shop_id and customer_id = new.id;
  return new;
end;
$$;
revoke all on function public.clear_loyalty_stamps() from public, anon, authenticated;

create trigger customers_anonymized_loyalty_stamps after update of line_user_id on public.customers
  for each row when (new.line_user_id like 'deleted:%' and old.line_user_id is distinct from new.line_user_id)
  execute function public.clear_loyalty_stamps();

create or replace function public.customer_loyalty_card(p_shop uuid, p_customer uuid)
returns table (stamps_required int, reward text, stamps int)
language sql stable security definer set search_path = '' as $$
  select card.stamps_required, card.reward, (
    select count(*)::int from public.loyalty_stamps stamp
    where stamp.shop_id = p_shop and stamp.customer_id = p_customer and stamp.redemption_id is null
  )
  from public.loyalty_cards card
  where card.shop_id = p_shop and card.enabled;
$$;
revoke all on function public.customer_loyalty_card(uuid, uuid) from public, anon, authenticated;
grant execute on function public.customer_loyalty_card(uuid, uuid) to service_role;

create or replace function public.redeem_loyalty_reward(p_shop uuid, p_customer uuid) returns public.loyalty_redemptions
language plpgsql security definer set search_path = '' as $$
declare
  card public.loyalty_cards;
  result public.loyalty_redemptions;
begin
  if not public.is_member(p_shop, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform 1 from public.customers where id = p_customer and shop_id = p_shop for update;
  if not found then
    raise exception 'customer unavailable' using errcode = 'P0002';
  end if;
  select * into card from public.loyalty_cards where shop_id = p_shop;
  if not found or (
    select count(*) from public.loyalty_stamps
    where shop_id = p_shop and customer_id = p_customer and redemption_id is null
  ) < card.stamps_required then
    raise exception 'card not full' using errcode = 'P0040';
  end if;
  insert into public.loyalty_redemptions (shop_id, stamps_used, reward, redeemed_by)
  values (p_shop, card.stamps_required, card.reward, auth.uid())
  returning * into result;
  update public.loyalty_stamps set redemption_id = result.id
  where id in (
    select id from public.loyalty_stamps
    where shop_id = p_shop and customer_id = p_customer and redemption_id is null
    order by created_at, id
    limit card.stamps_required
  );
  return result;
end;
$$;
revoke all on function public.redeem_loyalty_reward(uuid, uuid) from public, anon;
grant execute on function public.redeem_loyalty_reward(uuid, uuid) to authenticated;
