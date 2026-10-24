create or replace function public.set_staff_weekly_hours(p_staff uuid, p_enabled boolean, p_days jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_shop uuid;
  v_booking public.bookings;
begin
  select shop_id into v_shop from public.staff where id = p_staff for update;
  if v_shop is null or not public.is_member(v_shop, array['owner']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_enabled is null or p_days is null or jsonb_typeof(p_days) <> 'array' then
    raise exception 'invalid weekly hours' using errcode = 'P0001';
  end if;
  if (p_enabled and jsonb_array_length(p_days) = 0) or exists (
    select 1 from jsonb_array_elements(p_days) as x(day)
    where (day ->> 'weekday')::int not between 0 and 6
       or (day ->> 'opens')::time >= (day ->> 'closes')::time
  ) or (select count(*) from jsonb_array_elements(p_days)) <> (select count(distinct (day ->> 'weekday')::int) from jsonb_array_elements(p_days) as x(day)) then
    raise exception 'invalid weekly hours' using errcode = 'P0001';
  end if;

  delete from public.staff_weekly_hours where staff_id = p_staff;
  if p_enabled then
    insert into public.staff_weekly_hours (shop_id, staff_id, weekday, opens, closes)
    select v_shop, p_staff, (day ->> 'weekday')::smallint, (day ->> 'opens')::time, (day ->> 'closes')::time
    from jsonb_array_elements(p_days) as x(day);
  end if;
  update public.staff set weekly_hours_enabled = p_enabled where id = p_staff;

  for v_booking in
    select * from public.bookings
    where staff_id = p_staff and starts_at > now()
      and status in ('pending_payment', 'confirmed')
      and not (status = 'pending_payment' and hold_expires_at < now())
  loop
    perform public.check_slot(v_booking.shop_id, p_staff, v_booking.starts_at, v_booking.ends_at);
  end loop;
end;
$$;

revoke all on function public.set_staff_weekly_hours(uuid, boolean, jsonb) from public, anon;
grant execute on function public.set_staff_weekly_hours(uuid, boolean, jsonb) to authenticated;
