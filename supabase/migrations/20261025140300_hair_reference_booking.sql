alter table public.services add column accepts_reference_photo boolean not null default false;
update public.services set accepts_reference_photo = true where lower(name) ~ '(ตัดผม|hair.?cut|barber)';
alter table public.bookings add column customer_request text not null default '' check (char_length(customer_request) <= 500);

create table public.booking_reference_photos (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  customer_id uuid not null,
  booking_id uuid unique references public.bookings on delete set null,
  object_path text not null unique,
  created_at timestamptz not null default now(),
  foreign key (customer_id, shop_id) references public.customers (id, shop_id) on delete cascade,
  check (object_path = shop_id::text || '/' || customer_id::text || '/' || id::text || '.jpg')
);

create index booking_reference_photos_shop_booking_idx on public.booking_reference_photos (shop_id, booking_id);
create index booking_reference_photos_created_idx on public.booking_reference_photos (created_at);

alter table public.booking_reference_photos enable row level security;
create policy booking_reference_photos_staff_select on public.booking_reference_photos for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
revoke all on public.booking_reference_photos from public, anon, authenticated;
grant select on public.booking_reference_photos to authenticated;
grant all on public.booking_reference_photos to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('booking-reference-photos', 'booking-reference-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy booking_reference_photos_storage_staff_select on storage.objects for select to authenticated
using (
  bucket_id = 'booking-reference-photos'
  and case
    when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then public.is_member((storage.foldername(name))[1]::uuid, array['owner', 'staff']::public.member_role[])
    else false
  end
);

create function public.attach_booking_details(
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
revoke all on function public.attach_booking_details(uuid, uuid, uuid, uuid, text, uuid) from public, anon, authenticated;

create function public.create_booking_with_details(
  p_shop uuid,
  p_customer uuid,
  p_service uuid,
  p_staff uuid,
  p_starts_at timestamptz,
  p_customer_request text default '',
  p_reference_photo_id uuid default null
) returns public.bookings language plpgsql security definer set search_path = public as $$
declare
  result public.bookings;
begin
  result := public.create_booking(p_shop, p_customer, p_service, p_staff, p_starts_at);
  perform public.attach_booking_details(result.id, p_shop, p_customer, p_service, p_customer_request, p_reference_photo_id);
  select * into result from public.bookings where id = result.id;
  return result;
end;
$$;
revoke all on function public.create_booking_with_details(uuid, uuid, uuid, uuid, timestamptz, text, uuid) from public, anon, authenticated;
grant execute on function public.create_booking_with_details(uuid, uuid, uuid, uuid, timestamptz, text, uuid) to service_role;

create function public.create_booking_any_staff_with_details(
  p_shop uuid,
  p_customer uuid,
  p_service uuid,
  p_starts_at timestamptz,
  p_customer_request text default '',
  p_reference_photo_id uuid default null
) returns public.bookings language plpgsql security definer set search_path = public as $$
declare
  result public.bookings;
begin
  result := public.create_booking_any_staff(p_shop, p_customer, p_service, p_starts_at);
  perform public.attach_booking_details(result.id, p_shop, p_customer, p_service, p_customer_request, p_reference_photo_id);
  select * into result from public.bookings where id = result.id;
  return result;
end;
$$;
revoke all on function public.create_booking_any_staff_with_details(uuid, uuid, uuid, timestamptz, text, uuid) from public, anon, authenticated;
grant execute on function public.create_booking_any_staff_with_details(uuid, uuid, uuid, timestamptz, text, uuid) to service_role;

create function public.expired_booking_reference_photos()
returns table (id uuid, object_path text) language sql stable security definer set search_path = public as $$
  select photo.id, photo.object_path
  from public.booking_reference_photos photo
  left join public.bookings booking on booking.id = photo.booking_id and booking.shop_id = photo.shop_id
  where (photo.booking_id is null and photo.created_at < now() - interval '1 hour')
     or booking.status = 'cancelled'
     or booking.ends_at < now() - interval '30 days'
  order by photo.created_at
  limit 100
$$;
revoke all on function public.expired_booking_reference_photos() from public, anon, authenticated;
grant execute on function public.expired_booking_reference_photos() to service_role;
