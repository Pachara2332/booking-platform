alter table public.platform_admins add column created_at timestamptz not null default now();

create or replace function public.admin_list_platform_admins(p_actor uuid)
returns table (user_id uuid, email text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not exists (select 1 from public.platform_admins where platform_admins.user_id = p_actor) then
    raise exception 'platform admin only' using errcode = '42501';
  end if;
  return query select a.user_id, u.email::text, a.created_at from public.platform_admins a join auth.users u on u.id = a.user_id order by a.created_at;
end;
$$;
revoke all on function public.admin_list_platform_admins(uuid) from public, anon, authenticated;
grant execute on function public.admin_list_platform_admins(uuid) to service_role;

create or replace function public.admin_add_platform_admin(p_actor uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'platform admin only' using errcode = '42501';
  end if;
  insert into public.platform_admins (user_id) values (p_user) on conflict (user_id) do nothing;
  insert into public.audit_log (shop_id, actor, action, entity, entity_id, data)
  values (null, p_actor, 'create', 'platform_admin', p_user, '{}'::jsonb);
end;
$$;
revoke all on function public.admin_add_platform_admin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_add_platform_admin(uuid, uuid) to service_role;

create or replace function public.admin_remove_platform_admin(p_actor uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'platform admin only' using errcode = '42501';
  end if;
  if p_actor = p_user then
    raise exception 'cannot remove yourself' using errcode = 'P0025';
  end if;
  perform 1 from public.platform_admins for update;
  if (select count(*) from public.platform_admins) <= 1 then
    raise exception 'last platform admin' using errcode = 'P0025';
  end if;
  delete from public.platform_admins where user_id = p_user;
  if not found then
    raise exception 'not a platform admin' using errcode = 'P0002';
  end if;
  insert into public.audit_log (shop_id, actor, action, entity, entity_id, data)
  values (null, p_actor, 'delete', 'platform_admin', p_user, '{}'::jsonb);
end;
$$;
revoke all on function public.admin_remove_platform_admin(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_remove_platform_admin(uuid, uuid) to service_role;
