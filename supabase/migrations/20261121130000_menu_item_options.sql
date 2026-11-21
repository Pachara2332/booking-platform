create table public.menu_option_groups (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  menu_item_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  min_select int not null default 0 check (min_select between 0 and 20),
  max_select int not null default 1 check (max_select between 1 and 20),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  check (min_select <= max_select),
  unique (id, shop_id),
  foreign key (menu_item_id, shop_id) references public.menu_items (id, shop_id) on delete cascade
);
create index menu_option_groups_item_idx on public.menu_option_groups (menu_item_id);

create table public.menu_option_choices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  group_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  price_delta_satang int not null default 0 check (price_delta_satang between 0 and 10000000),
  sold_out boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (id, shop_id),
  foreign key (group_id, shop_id) references public.menu_option_groups (id, shop_id) on delete cascade
);
create index menu_option_choices_group_idx on public.menu_option_choices (group_id);

alter table public.menu_option_groups enable row level security;
alter table public.menu_option_choices enable row level security;

create policy menu_option_groups_select on public.menu_option_groups for select to authenticated using (public.is_member(shop_id));
create policy menu_option_groups_write on public.menu_option_groups for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));
create policy menu_option_choices_select on public.menu_option_choices for select to authenticated using (public.is_member(shop_id));
create policy menu_option_choices_write on public.menu_option_choices for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (public.is_member(shop_id, array['owner']::public.member_role[]));

alter table public.order_items
  add column options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  add column note text check (char_length(note) between 1 and 140);

create or replace function public.clear_order_item_notes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.order_items item set note = null
  from public.orders order_row
  where order_row.shop_id = new.shop_id and order_row.customer_id = new.id
    and item.shop_id = order_row.shop_id and item.order_id = order_row.id and item.note is not null;
  return new;
end;
$$;
revoke all on function public.clear_order_item_notes() from public, anon, authenticated;

create trigger customers_anonymized_order_item_notes after update of line_user_id on public.customers
  for each row when (new.line_user_id like 'deleted:%' and old.line_user_id is distinct from new.line_user_id)
  execute function public.clear_order_item_notes();

create or replace function public.create_order(
  p_shop uuid,
  p_customer uuid,
  p_pickup_at timestamptz,
  p_pay_method public.pay_method,
  p_notes text[],
  p_items jsonb
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  cfg public.pickup_settings;
  shop public.shops;
  biz_date date;
  active_count int;
  next_no int;
  total int := 0;
  item jsonb;
  menu public.menu_items;
  qty int;
  choice_ids uuid[];
  line_note text;
  line_options jsonb;
  extra int;
  result public.orders;
begin
  select * into cfg from public.pickup_settings where shop_id = p_shop;
  if not found then
    raise exception 'shop % has no pickup settings', p_shop using errcode = 'P0001';
  end if;
  select * into shop from public.shops where id = p_shop and active and type = 'food';
  if not found then
    raise exception 'shop % is not an active food shop', p_shop using errcode = 'P0001';
  end if;
  if p_pay_method is distinct from 'prepaid'::public.pay_method then
    raise exception 'food orders require prepayment' using errcode = 'P0013';
  end if;
  if not shop.deposits_enabled then
    raise exception 'food shop online payment is not configured' using errcode = 'P0014';
  end if;
  if p_pickup_at < now() + make_interval(mins => cfg.lead_min) then
    raise exception 'pickup time too soon' using errcode = 'P0002';
  end if;
  perform public.check_pickup(p_shop, p_pickup_at, cfg.interval_min);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'order has no items' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 3));
  if (select count(*) from public.orders
      where customer_id = p_customer and status in ('pending_payment', 'wait', 'cooking', 'ready')
        and not (status = 'pending_payment' and hold_expires_at < now())) >= shop.max_active_per_customer then
    raise exception 'too many active orders' using errcode = 'P0011';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_shop::text || p_pickup_at::text, 0));
  update public.orders set status = 'cancelled'
    where shop_id = p_shop and status = 'pending_payment' and hold_expires_at < now();
  select count(*) into active_count from public.orders
    where shop_id = p_shop and pickup_at = p_pickup_at and status <> 'cancelled';
  if active_count >= cfg.capacity then
    raise exception 'pickup slot full' using errcode = 'P0003';
  end if;

  biz_date := (p_pickup_at at time zone shop.timezone)::date;
  perform pg_advisory_xact_lock(hashtextextended(p_shop::text || biz_date::text, 1));
  select coalesce(max(queue_no), 0) + 1 into next_no from public.orders
    where shop_id = p_shop and business_date = biz_date;

  insert into public.orders (shop_id, customer_id, business_date, queue_no, pickup_at, status, pay_method, notes, total_satang, hold_expires_at)
  values (
    p_shop, p_customer, biz_date, next_no, p_pickup_at,
    'pending_payment',
    'prepaid', coalesce(p_notes, '{}'), 0,
    now() + make_interval(mins => shop.hold_minutes)
  )
  returning * into result;

  for item in select * from jsonb_array_elements(p_items) loop
    qty := (item ->> 'qty')::int;
    select * into menu from public.menu_items
      where id = (item ->> 'menu_item_id')::uuid and shop_id = p_shop and active and not sold_out;
    if not found then
      raise exception 'menu item % unavailable', item ->> 'menu_item_id' using errcode = 'P0004';
    end if;
    if jsonb_typeof(coalesce(item -> 'choice_ids', '[]'::jsonb)) <> 'array'
       or jsonb_typeof(coalesce(item -> 'note', '""'::jsonb)) <> 'string' then
      raise exception 'invalid item options' using errcode = 'P0001';
    end if;
    choice_ids := array(select jsonb_array_elements_text(coalesce(item -> 'choice_ids', '[]'::jsonb))::uuid);
    line_note := nullif(btrim(item ->> 'note'), '');
    if char_length(line_note) > 140 or cardinality(choice_ids) <> (select count(distinct c) from unnest(choice_ids) c) then
      raise exception 'invalid item options' using errcode = 'P0001';
    end if;
    if (select count(*) from public.menu_option_choices choice
        join public.menu_option_groups grp on grp.id = choice.group_id and grp.shop_id = choice.shop_id
        where choice.id = any(choice_ids) and choice.shop_id = p_shop and grp.menu_item_id = menu.id and not choice.sold_out) <> cardinality(choice_ids) then
      raise exception 'option unavailable for menu item %', menu.id using errcode = 'P0004';
    end if;
    if exists (
      select 1 from public.menu_option_groups grp
      where grp.menu_item_id = menu.id and grp.shop_id = p_shop
        and (select count(*) from public.menu_option_choices choice where choice.group_id = grp.id and choice.id = any(choice_ids))
          not between grp.min_select and grp.max_select
    ) then
      raise exception 'option selection does not match menu item %', menu.id using errcode = 'P0004';
    end if;
    select
      coalesce(jsonb_agg(jsonb_build_object('group', grp.name, 'name', choice.name, 'price_satang', choice.price_delta_satang)
        order by grp.sort, grp.created_at, grp.id, choice.sort, choice.created_at, choice.id), '[]'::jsonb),
      coalesce(sum(choice.price_delta_satang), 0)
    into line_options, extra
    from public.menu_option_choices choice
    join public.menu_option_groups grp on grp.id = choice.group_id and grp.shop_id = choice.shop_id
    where choice.id = any(choice_ids);
    insert into public.order_items (shop_id, order_id, menu_item_id, name_snapshot, qty, unit_price_satang, options, note)
    values (p_shop, result.id, menu.id, menu.name, qty, menu.price_satang + extra, line_options, line_note);
    total := total + qty * (menu.price_satang + extra);
  end loop;

  update public.orders set total_satang = total where id = result.id returning * into result;
  return result;
end;
$$;

revoke all on function public.create_order(uuid, uuid, timestamptz, public.pay_method, text[], jsonb) from public, anon, authenticated;
grant execute on function public.create_order(uuid, uuid, timestamptz, public.pay_method, text[], jsonb) to service_role;
