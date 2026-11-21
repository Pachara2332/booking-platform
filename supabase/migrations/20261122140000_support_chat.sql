create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  sender_id uuid not null default auth.uid(),
  from_admin boolean not null,
  body text not null check (char_length(body) between 1 and 2000 and body = btrim(body)),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index support_messages_shop_idx on public.support_messages (shop_id, created_at);

alter table public.support_messages enable row level security;
create policy support_messages_select on public.support_messages for select to authenticated
  using (
    public.is_platform_admin()
    or exists (select 1 from public.shop_members m where m.shop_id = support_messages.shop_id and m.user_id = auth.uid() and m.role = 'owner')
  );
create policy support_messages_insert on public.support_messages for insert to authenticated
  with check (
    sender_id = auth.uid() and read_at is null
    and (
      (from_admin and public.is_platform_admin())
      or (not from_admin and exists (select 1 from public.shop_members m where m.shop_id = support_messages.shop_id and m.user_id = auth.uid() and m.role = 'owner'))
    )
  );

create or replace function public.mark_support_read(p_shop uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  changed int;
begin
  if public.is_platform_admin() then
    update public.support_messages set read_at = now() where shop_id = p_shop and not from_admin and read_at is null;
  elsif exists (select 1 from public.shop_members where shop_id = p_shop and user_id = auth.uid() and role = 'owner') then
    update public.support_messages set read_at = now() where shop_id = p_shop and from_admin and read_at is null;
  else
    raise exception 'not allowed' using errcode = '42501';
  end if;
  get diagnostics changed = row_count;
  return changed;
end;
$$;
revoke all on function public.mark_support_read(uuid) from public, anon;
grant execute on function public.mark_support_read(uuid) to authenticated;

create or replace function public.admin_support_inbox()
returns table (shop_id uuid, shop_name text, shop_slug text, last_body text, last_at timestamptz, last_from_admin boolean, unread bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select s.id, s.name, s.slug, last.body, last.created_at, last.from_admin,
      (select count(*) from public.support_messages u where u.shop_id = s.id and not u.from_admin and u.read_at is null)
    from public.shops s
    join lateral (
      select m.body, m.created_at, m.from_admin from public.support_messages m
      where m.shop_id = s.id order by m.created_at desc limit 1
    ) last on true
    order by last.created_at desc;
end;
$$;
revoke all on function public.admin_support_inbox() from public, anon;
grant execute on function public.admin_support_inbox() to authenticated;

create or replace function public.notify_shop_support_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.from_admin then
    perform public.enqueue_line_notification(new.shop_id, (select line_notify_user_id from public.shops where id = new.shop_id), 'shop_support_reply', jsonb_build_object('messageId', new.id));
  end if;
  return new;
end;
$$;
revoke all on function public.notify_shop_support_reply() from public, anon, authenticated;
create trigger support_messages_notify_shop after insert on public.support_messages for each row execute function public.notify_shop_support_reply();
