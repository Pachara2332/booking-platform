create function public.customer_complete_booking(p_booking uuid, p_customer uuid)
returns public.bookings
language plpgsql security definer set search_path = public as $$
declare
  booking public.bookings;
begin
  select * into booking from public.bookings
    where id = p_booking and customer_id = p_customer
    for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0001';
  end if;
  if booking.status <> 'arrived' then
    raise exception 'service is not in progress' using errcode = 'P0007';
  end if;
  update public.bookings set status = 'completed' where id = booking.id returning * into booking;
  return booking;
end;
$$;
revoke all on function public.customer_complete_booking(uuid, uuid) from public, anon, authenticated;
grant execute on function public.customer_complete_booking(uuid, uuid) to service_role;
