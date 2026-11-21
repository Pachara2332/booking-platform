create table public.prepaid_products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  kind text not null check (kind in ('credit', 'course')),
  name text not null check (char_length(name) between 1 and 80),
  price_satang int not null check (price_satang between 1 and 100000000),
  credit_satang int check (credit_satang between 1 and 100000000),
  service_id uuid,
  sessions int check (sessions between 1 and 200),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, shop_id),
  check ((kind = 'credit') = (credit_satang is not null)),
  check ((kind = 'course') = (service_id is not null and sessions is not null)),
  foreign key (service_id, shop_id) references public.services (id, shop_id)
);

create table public.prepaid_ledger (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  customer_id uuid not null,
  kind text not null check (kind in ('credit', 'course', 'event_deposit')),
  entry text not null check (entry in ('sale', 'use', 'refund')),
  product_id uuid,
  service_id uuid,
  amount_satang int not null default 0,
  sessions int not null default 0,
  paid_satang int check (paid_satang >= 0),
  method text check (method in ('cash', 'promptpay')),
  booking_id uuid,
  event_reservation_id uuid,
  refund_of uuid references public.prepaid_ledger on delete restrict,
  recorded_by uuid,
  created_at timestamptz not null default now(),
  check ((kind = 'course') = (service_id is not null)),
  check ((entry = 'sale') = (method is not null and paid_satang is not null)),
  foreign key (customer_id, shop_id) references public.customers (id, shop_id) on delete cascade,
  foreign key (product_id, shop_id) references public.prepaid_products (id, shop_id),
  foreign key (booking_id, shop_id) references public.bookings (id, shop_id),
  foreign key (event_reservation_id, shop_id) references public.event_reservations (id, shop_id)
);
create index prepaid_ledger_customer_idx on public.prepaid_ledger (shop_id, customer_id);
create index prepaid_ledger_reservation_idx on public.prepaid_ledger (event_reservation_id) where event_reservation_id is not null;
create unique index prepaid_ledger_one_refund on public.prepaid_ledger (refund_of) where refund_of is not null;

alter table public.prepaid_products enable row level security;
alter table public.prepaid_ledger enable row level security;
create policy prepaid_products_select on public.prepaid_products for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy prepaid_products_write on public.prepaid_products for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (
    public.is_member(shop_id, array['owner']::public.member_role[])
    and exists (select 1 from public.shops s where s.id = shop_id and s.type in ('salon', 'barber'))
  );
create policy prepaid_ledger_select on public.prepaid_ledger for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

alter table public.event_zones add column min_spend_satang int not null default 0 check (min_spend_satang between 0 and 100000000);

create or replace function public.prepaid_balance(p_shop uuid, p_customer uuid, out credit_satang int, out courses jsonb)
language sql stable security definer set search_path = '' as $$
  select
    coalesce((select sum(l.amount_satang)::int from public.prepaid_ledger l where l.shop_id = p_shop and l.customer_id = p_customer and l.kind = 'credit'), 0),
    coalesce((
      select jsonb_agg(jsonb_build_object('service_id', c.service_id, 'name', s.name, 'sessions', c.left_sessions) order by s.name)
      from (
        select l.service_id, sum(l.sessions)::int as left_sessions
        from public.prepaid_ledger l
        where l.shop_id = p_shop and l.customer_id = p_customer and l.kind = 'course'
        group by l.service_id
      ) c
      join public.services s on s.id = c.service_id
      where c.left_sessions > 0
    ), '[]'::jsonb);
$$;
revoke all on function public.prepaid_balance(uuid, uuid) from public, anon, authenticated;
grant execute on function public.prepaid_balance(uuid, uuid) to service_role;

create or replace function public.sell_prepaid(p_product uuid, p_customer uuid, p_method text) returns public.prepaid_ledger
language plpgsql security definer set search_path = public as $$
declare
  product public.prepaid_products;
  result public.prepaid_ledger;
begin
  select * into product from public.prepaid_products where id = p_product and active;
  if not found or not public.is_member(product.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_method is null or p_method not in ('cash', 'promptpay') then
    raise exception 'invalid method' using errcode = '22023';
  end if;
  if not exists (select 1 from public.customers where id = p_customer and shop_id = product.shop_id and line_user_id not like 'deleted:%') then
    raise exception 'customer unavailable' using errcode = 'P0002';
  end if;
  insert into public.prepaid_ledger (shop_id, customer_id, kind, entry, product_id, service_id, amount_satang, sessions, paid_satang, method, recorded_by)
  values (product.shop_id, p_customer, product.kind, 'sale', product.id, product.service_id,
    coalesce(product.credit_satang, 0), coalesce(product.sessions, 0), product.price_satang, p_method, auth.uid())
  returning * into result;
  return result;
end;
$$;
revoke all on function public.sell_prepaid(uuid, uuid, text) from public, anon;
grant execute on function public.sell_prepaid(uuid, uuid, text) to authenticated;

create or replace function public.refund_prepaid_sale(p_entry uuid) returns public.prepaid_ledger
language plpgsql security definer set search_path = public as $$
declare
  sale public.prepaid_ledger;
  balance int;
  result public.prepaid_ledger;
begin
  select * into sale from public.prepaid_ledger where id = p_entry and entry = 'sale' for update;
  if not found or not public.is_member(sale.shop_id, array['owner']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  perform 1 from public.customers where id = sale.customer_id and shop_id = sale.shop_id for update;
  if exists (select 1 from public.prepaid_ledger where refund_of = sale.id) then
    raise exception 'already refunded' using errcode = 'P0007';
  end if;
  select coalesce(sum(case when sale.kind = 'credit' then amount_satang else sessions end), 0) into balance
  from public.prepaid_ledger
  where shop_id = sale.shop_id and customer_id = sale.customer_id and kind = sale.kind and service_id is not distinct from sale.service_id;
  if balance < (case when sale.kind = 'credit' then sale.amount_satang else sale.sessions end) then
    raise exception 'balance already used' using errcode = 'P0026';
  end if;
  insert into public.prepaid_ledger (shop_id, customer_id, kind, entry, product_id, service_id, amount_satang, sessions, refund_of, recorded_by)
  values (sale.shop_id, sale.customer_id, sale.kind, 'refund', sale.product_id, sale.service_id, -sale.amount_satang, -sale.sessions, sale.id, auth.uid())
  returning * into result;
  return result;
end;
$$;
revoke all on function public.refund_prepaid_sale(uuid) from public, anon;
grant execute on function public.refund_prepaid_sale(uuid) to authenticated;

create or replace function public.use_prepaid_on_booking(p_booking uuid, p_kind text, p_amount int default null) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  booking public.bookings;
  due int;
  available int;
  value int;
  result public.payments;
begin
  select * into booking from public.bookings where id = p_booking for update;
  if not found or not public.is_member(booking.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if booking.status <> 'completed' or booking.customer_id is null then
    raise exception 'booking is not completed' using errcode = 'P0007';
  end if;
  perform 1 from public.customers where id = booking.customer_id and shop_id = booking.shop_id for update;
  select booking.price_satang - coalesce(sum(paid_satang), 0) into due from public.payments where booking_id = booking.id and status = 'verified';
  if due <= 0 then
    raise exception 'nothing to pay' using errcode = 'P0026';
  end if;
  if p_kind = 'course' then
    select coalesce(sum(sessions), 0) into available from public.prepaid_ledger
      where shop_id = booking.shop_id and customer_id = booking.customer_id and kind = 'course' and service_id = booking.service_id;
    if available < 1 then
      raise exception 'no course sessions left' using errcode = 'P0026';
    end if;
    value := due;
    insert into public.prepaid_ledger (shop_id, customer_id, kind, entry, service_id, sessions, booking_id, recorded_by)
    values (booking.shop_id, booking.customer_id, 'course', 'use', booking.service_id, -1, booking.id, auth.uid());
  elsif p_kind = 'credit' then
    select coalesce(sum(amount_satang), 0) into available from public.prepaid_ledger
      where shop_id = booking.shop_id and customer_id = booking.customer_id and kind = 'credit';
    value := coalesce(p_amount, least(due, available));
    if value is null or value <= 0 or value > due or value > available then
      raise exception 'amount exceeds credit or balance' using errcode = 'P0026';
    end if;
    insert into public.prepaid_ledger (shop_id, customer_id, kind, entry, amount_satang, booking_id, recorded_by)
    values (booking.shop_id, booking.customer_id, 'credit', 'use', -value, booking.id, auth.uid());
  else
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  insert into public.payments (shop_id, booking_id, expected_satang, paid_satang, status, purpose, provider, provider_response, verified_at)
  values (booking.shop_id, booking.id, value, value, 'verified', 'balance', 'prepaid', jsonb_build_object('kind', p_kind, 'recorded_by', auth.uid()), now())
  returning * into result;
  return result;
end;
$$;
revoke all on function public.use_prepaid_on_booking(uuid, text, int) from public, anon;
grant execute on function public.use_prepaid_on_booking(uuid, text, int) to authenticated;

create or replace function public.event_bill_credit_left(p_reservation uuid) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(
    coalesce((select sum(p.paid_satang)::int from public.payments p where p.event_reservation_id = r.id and p.status = 'verified'), 0)
    + coalesce((select sum(l.amount_satang)::int from public.prepaid_ledger l where l.event_reservation_id = r.id and l.kind = 'event_deposit'), 0),
    0)
  from public.event_reservations r
  join public.event_zones z on z.id = r.zone_id and z.shop_id = r.shop_id
  where r.id = p_reservation and z.min_spend_satang > 0 and public.is_member(r.shop_id, array['owner', 'staff']::public.member_role[]);
$$;
revoke all on function public.event_bill_credit_left(uuid) from public, anon;
grant execute on function public.event_bill_credit_left(uuid) to authenticated;

create or replace function public.use_event_bill_credit(p_reservation uuid, p_amount int) returns public.prepaid_ledger
language plpgsql security definer set search_path = public as $$
declare
  r public.event_reservations;
  zone public.event_zones;
  left_satang int;
  result public.prepaid_ledger;
begin
  select * into r from public.event_reservations where id = p_reservation for update;
  if not found or not public.is_member(r.shop_id, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into zone from public.event_zones where id = r.zone_id and shop_id = r.shop_id;
  if zone.min_spend_satang <= 0 or r.status not in ('confirmed', 'arrived') then
    raise exception 'no bill credit for this reservation' using errcode = 'P0007';
  end if;
  select coalesce(sum(p.paid_satang), 0) + coalesce((select sum(l.amount_satang) from public.prepaid_ledger l where l.event_reservation_id = r.id and l.kind = 'event_deposit'), 0)
    into left_satang
  from public.payments p where p.event_reservation_id = r.id and p.status = 'verified';
  if p_amount is null or p_amount <= 0 or p_amount > left_satang then
    raise exception 'amount exceeds deposit left' using errcode = 'P0026';
  end if;
  insert into public.prepaid_ledger (shop_id, customer_id, kind, entry, amount_satang, event_reservation_id, recorded_by)
  values (r.shop_id, r.customer_id, 'event_deposit', 'use', -p_amount, r.id, auth.uid())
  returning * into result;
  return result;
end;
$$;
revoke all on function public.use_event_bill_credit(uuid, int) from public, anon;
grant execute on function public.use_event_bill_credit(uuid, int) to authenticated;

create or replace function public.shop_payment_metrics(p_shop uuid, p_start timestamptz, p_end timestamptz)
returns table (confirmed_satang bigint, pending_satang bigint, pending_count bigint, customer_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_start >= p_end or not exists (
    select 1 from public.shop_members where shop_id = p_shop and user_id = auth.uid() and role = 'owner'
    union all
    select 1 from public.platform_admins where user_id = auth.uid()
  ) then
    raise exception 'owner access required' using errcode = 'P0001';
  end if;

  return query
    select
      coalesce((select sum(paid_satang)::bigint from public.payments where shop_id = p_shop and status = 'verified' and coalesce(provider, '') not in ('counter', 'prepaid') and verified_at >= p_start and verified_at < p_end), 0),
      coalesce((select sum(reported_paid_satang)::bigint from public.payments where shop_id = p_shop and status = 'pending' and review_requested_at >= p_start and review_requested_at < p_end), 0),
      (select count(*)::bigint from public.payments where shop_id = p_shop and status = 'pending' and review_requested_at >= p_start and review_requested_at < p_end),
      (select count(distinct customer_id)::bigint from (
        select customer_id from public.bookings where shop_id = p_shop and starts_at >= p_start and starts_at < p_end and customer_id is not null
        union
        select customer_id from public.orders where shop_id = p_shop and pickup_at >= p_start and pickup_at < p_end and customer_id is not null
        union
        select r.customer_id from public.event_reservations r join public.events e on e.id = r.event_id and e.shop_id = r.shop_id
        where r.shop_id = p_shop and e.starts_at >= p_start and e.starts_at < p_end
      ) customer_rows);
end;
$$;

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
  update public.prepaid_ledger set customer_id = p_keep where shop_id = p_shop and customer_id = p_source;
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
