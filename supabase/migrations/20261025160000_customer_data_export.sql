create index customer_identities_shop_customer_idx on public.customer_identities (shop_id, customer_id);
create index bookings_shop_customer_idx on public.bookings (shop_id, customer_id) where customer_id is not null;
create index orders_shop_customer_idx on public.orders (shop_id, customer_id);
create index waitlist_shop_customer_idx on public.waitlist (shop_id, customer_id);
create index reviews_shop_customer_idx on public.reviews (shop_id, customer_id);
create index payments_shop_booking_idx on public.payments (shop_id, booking_id) where booking_id is not null;
create index payments_shop_order_idx on public.payments (shop_id, order_id) where order_id is not null;
create index booking_reference_photos_shop_customer_idx on public.booking_reference_photos (shop_id, customer_id);

create function public.export_customer_data(p_shop uuid, p_identity text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_customer_id uuid;
  result jsonb;
  identities text[];
begin
  if p_shop is null or p_identity is null or char_length(p_identity) not between 1 and 128
     or (p_identity !~ '^guest:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and p_identity !~ '^U[0-9a-f]{32}$') then
    raise exception 'invalid customer identity' using errcode = '22023';
  end if;

  select identity.customer_id into v_customer_id
  from public.customer_identities identity
  where identity.shop_id = p_shop and identity.identity_id = p_identity;
  if v_customer_id is null then
    select customer.id into v_customer_id
    from public.customers customer
    where customer.shop_id = p_shop and customer.line_user_id = p_identity;
  end if;
  if v_customer_id is null then return null; end if;

  select coalesce(array_agg(identity_id), array[]::text[]) into identities
  from (
    select identity.identity_id from public.customer_identities identity
    where identity.shop_id = p_shop and identity.customer_id = v_customer_id
    union
    select customer.line_user_id from public.customers customer
    where customer.shop_id = p_shop and customer.id = v_customer_id
  ) customer_identities;

  select jsonb_build_object(
    'version', 1,
    'exported_at', now(),
    'shop', jsonb_build_object('name', shop.name, 'slug', shop.slug),
    'customer', jsonb_build_object(
      'display_name', customer.display_name,
      'phone', customer.phone,
      'phone_verified_at', customer.phone_verified_at,
      'phone_link_consent_at', customer.phone_link_consent_at,
      'phone_link_consent_version', customer.phone_link_consent_version,
      'consented_at', customer.consented_at,
      'consent_version', customer.consent_version,
      'created_at', customer.created_at
    ),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', booking.code,
        'starts_at', booking.starts_at,
        'ends_at', booking.ends_at,
        'status', booking.status,
        'source', booking.source,
        'service', service.name,
        'staff', staff.name,
        'price_satang', booking.price_satang,
        'deposit_satang', booking.deposit_satang,
        'customer_request', booking.customer_request
      ) order by booking.starts_at)
      from public.bookings booking
      left join public.services service on service.id = booking.service_id and service.shop_id = booking.shop_id
      left join public.staff staff on staff.id = booking.staff_id and staff.shop_id = booking.shop_id
      where booking.shop_id = p_shop and booking.customer_id = customer.id
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'business_date', order_row.business_date,
        'queue_no', order_row.queue_no,
        'pickup_at', order_row.pickup_at,
        'status', order_row.status,
        'pay_method', order_row.pay_method,
        'notes', order_row.notes,
        'total_satang', order_row.total_satang,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'name', item.name_snapshot,
            'quantity', item.qty,
            'unit_price_satang', item.unit_price_satang
          ) order by item.id)
          from public.order_items item
          where item.shop_id = order_row.shop_id and item.order_id = order_row.id
        ), '[]'::jsonb)
      ) order by order_row.pickup_at)
      from public.orders order_row
      where order_row.shop_id = p_shop and order_row.customer_id = customer.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'status', payment.status,
        'expected_satang', payment.expected_satang,
        'paid_satang', payment.paid_satang,
        'verified_at', payment.verified_at,
        'created_at', payment.created_at
      ) order by payment.created_at)
      from public.payments payment
      where payment.shop_id = p_shop and (
        payment.booking_id in (select booking.id from public.bookings booking where booking.shop_id = p_shop and booking.customer_id = customer.id)
        or payment.order_id in (select order_row.id from public.orders order_row where order_row.shop_id = p_shop and order_row.customer_id = customer.id)
      )
    ), '[]'::jsonb),
    'waitlist', coalesce((
      select jsonb_agg(jsonb_build_object('day', waitlist.day, 'staff', staff.name, 'created_at', waitlist.created_at) order by waitlist.day)
      from public.waitlist waitlist
      left join public.staff staff on staff.id = waitlist.staff_id and staff.shop_id = waitlist.shop_id
      where waitlist.shop_id = p_shop and waitlist.customer_id = customer.id
    ), '[]'::jsonb),
    'reviews', coalesce((
      select jsonb_agg(jsonb_build_object('stars', review.stars, 'tags', review.tags, 'created_at', review.created_at) order by review.created_at)
      from public.reviews review
      where review.shop_id = p_shop and review.customer_id = customer.id
    ), '[]'::jsonb),
    'reference_photos', coalesce((
      select jsonb_agg(jsonb_build_object('object_path', photo.object_path, 'uploaded_at', photo.created_at, 'booking_code', booking.code) order by photo.created_at)
      from public.booking_reference_photos photo
      left join public.bookings booking on booking.id = photo.booking_id and booking.shop_id = photo.shop_id
      where photo.shop_id = p_shop and photo.customer_id = customer.id
    ), '[]'::jsonb),
    'line_messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'direction', message.direction,
        'message', message.body,
        'status', message.status,
        'created_at', message.created_at,
        'sent_at', message.sent_at
      ) order by message.created_at)
      from public.line_messages message
      join public.line_conversations conversation on conversation.id = message.conversation_id and conversation.shop_id = message.shop_id
      where message.shop_id = p_shop and conversation.line_user_id = any(identities)
    ), '[]'::jsonb)
  ) into result
  from public.shops shop
  join public.customers customer on customer.shop_id = shop.id and customer.id = v_customer_id
  where shop.id = p_shop;

  return result;
end;
$$;

revoke all on function public.export_customer_data(uuid, text) from public, anon, authenticated;
grant execute on function public.export_customer_data(uuid, text) to service_role;
