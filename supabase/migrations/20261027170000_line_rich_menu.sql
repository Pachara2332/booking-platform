create table public.line_rich_menu_configs (
  shop_id uuid primary key references public.shops on delete cascade,
  draft_config jsonb not null default '{"buttons":[]}'::jsonb check (jsonb_typeof(draft_config) = 'object'),
  active_menu_id text,
  previous_menu_id text,
  pending_operation_id uuid,
  pending_operation_kind text check (pending_operation_kind in ('publish', 'restore')),
  pending_menu_id text,
  pending_claim_id uuid,
  pending_claimed_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((pending_operation_id is null) = (pending_operation_kind is null)),
  check (pending_operation_id is not null or pending_menu_id is null),
  check ((pending_claim_id is null) = (pending_claimed_at is null)),
  check (pending_operation_id is not null or pending_claim_id is null)
);

alter table public.line_rich_menu_configs enable row level security;

create policy line_rich_menu_configs_select on public.line_rich_menu_configs for select to authenticated
  using (public.is_member(shop_id, array['owner']::public.member_role[]));

revoke all on public.line_rich_menu_configs from public, anon, authenticated;
grant select on public.line_rich_menu_configs to authenticated;

create or replace function public.line_rich_menu_config_valid(p_config jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  button jsonb;
  action jsonb;
  destination text;
  authority text;
begin
  if jsonb_typeof(p_config) is distinct from 'object'
     or jsonb_typeof(p_config -> 'buttons') is distinct from 'array'
     or jsonb_array_length(p_config -> 'buttons') <> 6 then
    return false;
  end if;
  for button in select value from jsonb_array_elements(p_config -> 'buttons') as entry(value) loop
    if jsonb_typeof(button) is distinct from 'object'
       or jsonb_typeof(button -> 'label') is distinct from 'string'
       or char_length(btrim(button ->> 'label')) not between 1 and 20
       or jsonb_typeof(button -> 'action') is distinct from 'object' then
      return false;
    end if;
    action := button -> 'action';
    if action ->> 'type' in ('booking', 'appointments') then
      continue;
    end if;
    if action ->> 'type' is distinct from 'url'
       or jsonb_typeof(action -> 'url') is distinct from 'string' then
      return false;
    end if;
    destination := action ->> 'url';
    if char_length(destination) > 2048 or destination !~ '^https://[^/?#[:space:]]+([/?#].*)?$' then
      return false;
    end if;
    authority := substring(destination from '^https://([^/?#]+)');
    if authority is null or authority = '' or position('@' in authority) > 0
       or authority !~ '^(\[[0-9A-Fa-f:.]+\]|[[:alnum:].-]+)(:[0-9]{1,5})?$' then
      return false;
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.line_rich_menu_config_valid(jsonb) from public, anon, authenticated;

create or replace function public.save_line_rich_menu_draft(p_shop uuid, p_config jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'shop access denied' using errcode = '42501';
  end if;
  if not public.line_rich_menu_config_valid(p_config) then
    raise exception 'invalid Rich Menu draft' using errcode = '22023';
  end if;
  insert into public.line_rich_menu_configs (shop_id, draft_config)
  values (p_shop, p_config)
  on conflict (shop_id) do update set draft_config = excluded.draft_config, updated_at = now()
    where public.line_rich_menu_configs.pending_operation_id is null;
  if not found then raise exception 'Rich Menu operation is in progress' using errcode = '55000'; end if;
end;
$$;
revoke all on function public.save_line_rich_menu_draft(uuid, jsonb) from public, anon;
grant execute on function public.save_line_rich_menu_draft(uuid, jsonb) to authenticated;

create or replace function public.begin_line_rich_menu_publish(p_shop uuid, p_config jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  operation_id uuid;
begin
  if auth.uid() is null or not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'shop access denied' using errcode = '42501';
  end if;
  if not public.line_rich_menu_config_valid(p_config) then
    raise exception 'invalid Rich Menu publish' using errcode = '22023';
  end if;
  insert into public.line_rich_menu_configs (shop_id) values (p_shop) on conflict (shop_id) do nothing;
  perform 1 from public.line_rich_menu_configs where shop_id = p_shop for update;
  if exists (select 1 from public.line_rich_menu_configs where shop_id = p_shop and pending_operation_id is not null) then
    raise exception 'Rich Menu operation is in progress' using errcode = '55000';
  end if;
  operation_id := gen_random_uuid();
  update public.line_rich_menu_configs set draft_config = p_config,
    pending_operation_id = operation_id, pending_operation_kind = 'publish', pending_menu_id = null, updated_at = now()
    where shop_id = p_shop;
  return operation_id;
end;
$$;
revoke all on function public.begin_line_rich_menu_publish(uuid, jsonb) from public, anon;
grant execute on function public.begin_line_rich_menu_publish(uuid, jsonb) to authenticated;

create or replace function public.begin_line_rich_menu_restore(p_shop uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  operation_id uuid;
  previous_id text;
begin
  if auth.uid() is null or not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'shop access denied' using errcode = '42501';
  end if;
  select previous_menu_id into previous_id from public.line_rich_menu_configs where shop_id = p_shop for update;
  if previous_id is null then raise exception 'previous Rich Menu unavailable' using errcode = 'P0002'; end if;
  if exists (select 1 from public.line_rich_menu_configs where shop_id = p_shop and pending_operation_id is not null) then
    raise exception 'Rich Menu operation is in progress' using errcode = '55000';
  end if;
  operation_id := gen_random_uuid();
  update public.line_rich_menu_configs set pending_operation_id = operation_id,
    pending_operation_kind = 'restore', pending_menu_id = previous_id, updated_at = now()
    where shop_id = p_shop;
  return operation_id;
end;
$$;
revoke all on function public.begin_line_rich_menu_restore(uuid) from public, anon;
grant execute on function public.begin_line_rich_menu_restore(uuid) to authenticated;

create or replace function public.record_line_rich_menu_id(p_shop uuid, p_operation uuid, p_menu_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_shop, array['owner']::public.member_role[])
     or p_menu_id is null or char_length(p_menu_id) not between 1 and 256 then
    raise exception 'invalid Rich Menu ID' using errcode = '22023';
  end if;
  update public.line_rich_menu_configs set pending_menu_id = p_menu_id, updated_at = now()
    where shop_id = p_shop and pending_operation_id = p_operation and pending_operation_kind = 'publish';
  if not found then raise exception 'Rich Menu operation unavailable' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.record_line_rich_menu_id(uuid, uuid, text) from public, anon;
grant execute on function public.record_line_rich_menu_id(uuid, uuid, text) to authenticated;

create or replace function public.claim_line_rich_menu_operation(p_shop uuid, p_operation uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  claim_id uuid;
begin
  if auth.uid() is null or not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'shop access denied' using errcode = '42501';
  end if;
  update public.line_rich_menu_configs set pending_claim_id = gen_random_uuid(), pending_claimed_at = now(), updated_at = now()
    where shop_id = p_shop and pending_operation_id = p_operation
      and (pending_claim_id is null or pending_claimed_at < now() - interval '2 minutes')
    returning pending_claim_id into claim_id;
  return claim_id;
end;
$$;
revoke all on function public.claim_line_rich_menu_operation(uuid, uuid) from public, anon;
grant execute on function public.claim_line_rich_menu_operation(uuid, uuid) to authenticated;

create or replace function public.release_line_rich_menu_operation(p_shop uuid, p_operation uuid, p_claim uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'shop access denied' using errcode = '42501';
  end if;
  update public.line_rich_menu_configs set pending_claim_id = null, pending_claimed_at = null, updated_at = now()
    where shop_id = p_shop and pending_operation_id = p_operation and pending_claim_id = p_claim;
end;
$$;
revoke all on function public.release_line_rich_menu_operation(uuid, uuid, uuid) from public, anon;
grant execute on function public.release_line_rich_menu_operation(uuid, uuid, uuid) to authenticated;

create or replace function public.complete_line_rich_menu_operation(p_shop uuid, p_operation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'shop access denied' using errcode = '42501';
  end if;
  update public.line_rich_menu_configs set previous_menu_id = active_menu_id, active_menu_id = pending_menu_id,
    pending_operation_id = null, pending_operation_kind = null, pending_menu_id = null,
    pending_claim_id = null, pending_claimed_at = null, updated_at = now()
    where shop_id = p_shop and pending_operation_id = p_operation and pending_menu_id is not null;
  if not found then raise exception 'Rich Menu operation unavailable' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.complete_line_rich_menu_operation(uuid, uuid) from public, anon;
grant execute on function public.complete_line_rich_menu_operation(uuid, uuid) to authenticated;

create or replace function public.abort_line_rich_menu_operation(p_shop uuid, p_operation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_member(p_shop, array['owner']::public.member_role[]) then
    raise exception 'shop access denied' using errcode = '42501';
  end if;
  update public.line_rich_menu_configs set pending_operation_id = null, pending_operation_kind = null,
    pending_menu_id = null, pending_claim_id = null, pending_claimed_at = null, updated_at = now()
    where shop_id = p_shop and pending_operation_id = p_operation;
  if not found then raise exception 'Rich Menu operation unavailable' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.abort_line_rich_menu_operation(uuid, uuid) from public, anon;
grant execute on function public.abort_line_rich_menu_operation(uuid, uuid) to authenticated;
