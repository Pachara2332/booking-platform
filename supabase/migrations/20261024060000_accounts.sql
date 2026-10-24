create table public.account_flags (
  user_id uuid primary key references auth.users on delete cascade,
  must_change_password boolean not null default true,
  created_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.account_flags enable row level security;
create policy account_flags_own on public.account_flags for select to authenticated using (user_id = auth.uid());

alter table public.auth_events drop constraint auth_events_event_check;
alter table public.auth_events add constraint auth_events_event_check check (event in (
  'code_requested', 'code_failed', 'code_blocked',
  'login_success', 'login_failed', 'login_blocked', 'logout',
  'account_created', 'password_changed', 'password_reset', 'member_added', 'member_removed'
));

create or replace function public.shop_member_list(p_shop uuid)
returns table (user_id uuid, email text, role public.member_role, created_at timestamptz, must_change_password boolean)
language sql stable security definer set search_path = public, auth as $$
  select m.user_id, u.email::text, m.role, m.created_at, coalesce(f.must_change_password, false)
  from public.shop_members m
  join auth.users u on u.id = m.user_id
  left join public.account_flags f on f.user_id = m.user_id
  where m.shop_id = p_shop and public.is_member(p_shop, array['owner']::public.member_role[])
  order by m.role, u.email;
$$;
revoke all on function public.shop_member_list(uuid) from public, anon;
grant execute on function public.shop_member_list(uuid) to authenticated;

create or replace function public.can_manage_account(p_actor uuid, p_shop uuid, p_target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select
    exists (select 1 from public.platform_admins where user_id = p_actor)
    or (
      p_actor <> p_target
      and exists (select 1 from public.shop_members where shop_id = p_shop and user_id = p_actor and role = 'owner')
      and exists (select 1 from public.shop_members where shop_id = p_shop and user_id = p_target and role <> 'owner')
      and not exists (select 1 from public.platform_admins where user_id = p_target)
      and not exists (
        select 1 from public.shop_members t
        where t.user_id = p_target
          and not exists (select 1 from public.shop_members o where o.shop_id = t.shop_id and o.user_id = p_actor and o.role = 'owner')
      )
    );
$$;
revoke all on function public.can_manage_account(uuid, uuid, uuid) from public, anon, authenticated;
