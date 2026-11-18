create table public.shop_slug_redirects (
  slug text primary key check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  shop_id uuid not null references public.shops (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.shop_slug_redirects enable row level security;
revoke all on public.shop_slug_redirects from public, anon, authenticated;

create or replace function public.admin_update_shop(p_shop uuid, p_actor uuid, p_slug text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old public.shops;
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception 'platform admin only' using errcode = '42501';
  end if;
  select * into v_old from public.shops where id = p_shop for update;
  if not found then
    raise exception 'shop not found' using errcode = 'P0002';
  end if;
  update public.shops set slug = p_slug, active = p_active where id = p_shop;
  if p_slug is distinct from v_old.slug then
    delete from public.shop_slug_redirects where slug = p_slug;
    insert into public.shop_slug_redirects (slug, shop_id) values (v_old.slug, p_shop)
    on conflict (slug) do update set shop_id = excluded.shop_id, created_at = now();
  end if;
  insert into public.audit_log (shop_id, actor, action, entity, entity_id, data)
  values (p_shop, p_actor, 'update', 'shop_identity', p_shop, jsonb_build_object('slug', jsonb_build_object('from', v_old.slug, 'to', p_slug), 'active', jsonb_build_object('from', v_old.active, 'to', p_active)));
end;
$$;
revoke all on function public.admin_update_shop(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_update_shop(uuid, uuid, text, boolean) to service_role;
