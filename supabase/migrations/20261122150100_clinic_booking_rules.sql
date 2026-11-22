create or replace function public.create_booking(p_shop uuid, p_customer uuid, p_service uuid, p_staff uuid, p_starts_at timestamptz)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  svc public.services;
  ends timestamptz;
  pending boolean;
  result public.bookings;
  attempt int := 0;
begin
  select * into shop from public.shops where id = p_shop and active and type in ('salon', 'barber', 'clinic');
  if not found then
    raise exception 'shop not bookable' using errcode = 'P0001';
  end if;
  select * into svc from public.services where id = p_service and shop_id = p_shop and active;
  if not found then
    raise exception 'service unavailable' using errcode = 'P0006';
  end if;
  perform public.check_staff_offers(p_shop, p_staff, p_service);
  ends := p_starts_at + make_interval(mins => svc.duration_min);
  perform public.check_slot(p_shop, p_staff, p_starts_at, ends);
  perform public.check_booking_window(p_shop, p_starts_at);

  perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 2));
  if (select count(*) from public.bookings
      where customer_id = p_customer and status in ('pending_payment', 'confirmed') and starts_at > now()
        and not (status = 'pending_payment' and hold_expires_at < now())) >= shop.max_active_per_customer then
    raise exception 'too many active bookings' using errcode = 'P0011';
  end if;

  update public.bookings set status = 'cancelled'
    where staff_id = p_staff and status = 'pending_payment' and hold_expires_at < now();

  pending := shop.deposits_enabled and svc.deposit_satang > 0;
  loop
    attempt := attempt + 1;
    begin
      insert into public.bookings (shop_id, customer_id, staff_id, service_id, starts_at, ends_at, status, source, price_satang, deposit_satang, code, hold_expires_at)
      values (
        p_shop, p_customer, p_staff, p_service, p_starts_at, ends,
        case when pending then 'pending_payment'::public.booking_status else 'confirmed'::public.booking_status end,
        'online', svc.price_satang, case when pending then svc.deposit_satang else 0 end,
        public.random_code(6),
        case when pending then now() + make_interval(mins => shop.hold_minutes) end
      )
      returning * into result;
      return result;
    exception when unique_violation then
      if attempt >= 5 then
        raise;
      end if;
    end;
  end loop;
end;
$$;

create or replace function public.create_walkin_booking(p_shop uuid, p_staff uuid, p_service uuid, p_starts_at timestamptz, p_name text)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  shop public.shops;
  svc public.services;
  result public.bookings;
  ends timestamptz;
begin
  select * into shop from public.shops where id = p_shop and active and type in ('salon', 'barber', 'clinic');
  if not found or not public.is_member(p_shop, array['owner', 'staff']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into svc from public.services where id = p_service and shop_id = p_shop and active;
  if not found then
    raise exception 'service unavailable' using errcode = 'P0006';
  end if;
  perform public.check_staff_offers(p_shop, p_staff, p_service);
  if p_starts_at < now() then
    raise exception 'time already passed' using errcode = 'P0002';
  end if;
  ends := p_starts_at + make_interval(mins => svc.duration_min);
  perform public.check_slot(p_shop, p_staff, p_starts_at, ends);
  perform public.check_booking_window(p_shop, p_starts_at);
  insert into public.bookings (shop_id, staff_id, service_id, starts_at, ends_at, status, source, walkin_name, price_satang, code)
  values (p_shop, p_staff, p_service, p_starts_at, ends, 'confirmed', 'walkin', nullif(trim(p_name), ''), svc.price_satang, 'W' || public.random_code(5))
  returning * into result;
  return result;
end;
$$;

create or replace function public.attach_booking_details(
  p_booking uuid,
  p_shop uuid,
  p_customer uuid,
  p_service uuid,
  p_customer_request text,
  p_reference_photo_id uuid
) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_customer_request is null or char_length(trim(p_customer_request)) > 500 then
    raise exception 'invalid booking request' using errcode = '22023';
  end if;
  if exists (select 1 from public.shops where id = p_shop and type = 'clinic') and (trim(p_customer_request) <> '' or p_reference_photo_id is not null) then
    raise exception 'clinic booking details unavailable' using errcode = 'P0001';
  end if;
  if p_reference_photo_id is not null and not exists (
    select 1 from public.booking_reference_photos photo
    join public.services service on service.id = p_service and service.shop_id = p_shop and service.accepts_reference_photo
    where photo.id = p_reference_photo_id and photo.shop_id = p_shop and photo.customer_id = p_customer
      and photo.booking_id is null and photo.created_at > now() - interval '1 hour'
  ) then
    raise exception 'reference photo unavailable' using errcode = 'P0006';
  end if;
  update public.bookings set customer_request = trim(p_customer_request)
  where id = p_booking and shop_id = p_shop and customer_id = p_customer and service_id = p_service;
  if not found then
    raise exception 'booking unavailable' using errcode = 'P0001';
  end if;
  if p_reference_photo_id is not null then
    update public.booking_reference_photos set booking_id = p_booking
    where id = p_reference_photo_id and shop_id = p_shop and customer_id = p_customer and booking_id is null;
    if not found then
      raise exception 'reference photo unavailable' using errcode = 'P0006';
    end if;
  end if;
end;
$$;

drop policy prepaid_products_write on public.prepaid_products;
create policy prepaid_products_write on public.prepaid_products for all to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]))
  with check (
    public.is_member(shop_id, array['owner']::public.member_role[])
    and exists (select 1 from public.shops s where s.id = shop_id and s.type in ('salon', 'barber', 'clinic'))
  );
