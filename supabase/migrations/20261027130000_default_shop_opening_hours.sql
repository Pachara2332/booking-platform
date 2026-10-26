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
