create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_platform_admin() from public;
grant execute on function public.is_platform_admin() to authenticated;

create or replace function public.find_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public, auth as $$
  select u.id from auth.users u where lower(u.email) = lower(p_email) limit 1;
$$;
revoke all on function public.find_user_id_by_email(text) from public, anon, authenticated;

create or replace function public.admin_create_shop(
  p_slug text,
  p_type public.shop_type,
  p_name text,
  p_owner uuid,
  p_actor uuid
) returns public.shops
language plpgsql security definer set search_path = public as $$
declare
  result public.shops;
begin
  insert into public.shops (slug, type, name) values (p_slug, p_type, p_name) returning * into result;

  insert into public.opening_hours (shop_id, weekday, opens, closes)
  select result.id, d,
    case when p_type = 'food' then time '10:30' else time '10:00' end,
    case when p_type = 'food' then time '14:00' else time '19:00' end
  from generate_series(0, 6) d;

  if p_type = 'food' then
    insert into public.pickup_settings (shop_id) values (result.id);
  end if;

  insert into public.shop_members (shop_id, user_id, role) values (result.id, p_owner, 'owner');
  insert into public.audit_log (shop_id, actor, action, entity, entity_id, data)
  values (result.id, p_actor, 'create', 'shop', result.id, jsonb_build_object('slug', p_slug, 'type', p_type, 'owner', p_owner));
  return result;
end;
$$;
revoke all on function public.admin_create_shop(text, public.shop_type, text, uuid, uuid) from public, anon, authenticated;

create or replace function public.set_service_staff(p_service uuid, p_staff uuid[]) returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_shop uuid;
begin
  select shop_id into v_shop from public.services where id = p_service;
  if v_shop is null or not public.is_member(v_shop, array['owner']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.staff_services where service_id = p_service;
  insert into public.staff_services (shop_id, staff_id, service_id)
  select v_shop, s, p_service from unnest(coalesce(p_staff, '{}')) s;
end;
$$;
revoke all on function public.set_service_staff(uuid, uuid[]) from public, anon;
grant execute on function public.set_service_staff(uuid, uuid[]) to authenticated;

create or replace function public.set_opening_hours(p_shop uuid, p_days jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.opening_hours where shop_id = p_shop;
  insert into public.opening_hours (shop_id, weekday, opens, closes)
  select p_shop, (d ->> 'weekday')::smallint, (d ->> 'opens')::time, (d ->> 'closes')::time
  from jsonb_array_elements(p_days) d;
end;
$$;
revoke all on function public.set_opening_hours(uuid, jsonb) from public, anon;
grant execute on function public.set_opening_hours(uuid, jsonb) to authenticated;
