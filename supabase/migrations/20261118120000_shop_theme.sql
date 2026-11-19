alter table public.shops add constraint shops_theme_check check (
  case when jsonb_typeof(theme) = 'object' then
    (theme - 'brand') = '{}'::jsonb
    and (theme ->> 'brand' is null or theme ->> 'brand' ~ '^#[0-9a-f]{6}$')
  else false end
);

create or replace function public.guard_shop_theme() returns trigger
language plpgsql as $$
begin
  if new.theme is distinct from old.theme and auth.role() <> 'service_role' then
    raise exception 'shop theme changes only through admin_set_shop_theme' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger shops_theme_guard before update on public.shops for each row execute function public.guard_shop_theme();

create or replace function public.admin_set_shop_theme(p_shop uuid, p_actor uuid, p_brand text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_theme jsonb;
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'platform admin only' using errcode = '42501';
  end if;
  update public.shops
     set theme = case when p_brand is null then theme - 'brand' else jsonb_set(theme, '{brand}', to_jsonb(p_brand)) end
   where id = p_shop
  returning theme into v_theme;
  if not found then
    raise exception 'shop not found' using errcode = 'P0002';
  end if;
  insert into public.audit_log (shop_id, actor, action, entity, entity_id, data)
  values (p_shop, p_actor, 'update', 'shop_theme', p_shop, jsonb_build_object('theme', v_theme));
end;
$$;
revoke all on function public.admin_set_shop_theme(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_set_shop_theme(uuid, uuid, text) to service_role;
