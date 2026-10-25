alter table public.shops add column line_channel_secret_secret_id uuid;

create table public.line_conversations (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  is_following boolean not null default true,
  unread_count int not null default 0 check (unread_count >= 0),
  last_message_at timestamptz not null default now(),
  last_message_preview text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, shop_id),
  unique (shop_id, line_user_id)
);

create table public.line_messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  conversation_id uuid not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  body text not null check (char_length(body) between 1 and 5000),
  line_event_id text,
  sent_by uuid references auth.users on delete set null,
  status text not null check (status in ('received', 'pending', 'processing', 'sent', 'failed')),
  attempts int not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, shop_id) references public.line_conversations (id, shop_id) on delete cascade,
  unique (shop_id, line_event_id),
  check ((direction = 'inbound' and status = 'received') or (direction = 'outbound' and status in ('pending', 'processing', 'sent', 'failed')))
);

create index line_conversations_shop_last_message_idx on public.line_conversations (shop_id, last_message_at desc);
create index line_messages_conversation_created_idx on public.line_messages (conversation_id, created_at);
create index line_messages_created_idx on public.line_messages (created_at);
create index line_messages_pending_idx on public.line_messages (next_attempt_at, created_at) where direction = 'outbound' and status in ('pending', 'processing');

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.line_conversations, public.line_messages;
  end if;
end;
$$;

alter table public.line_conversations enable row level security;
alter table public.line_messages enable row level security;

create policy line_conversations_select on public.line_conversations for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy line_messages_select on public.line_messages for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

create or replace function public.configure_line_channel(
  p_shop uuid, p_channel_id text, p_token text, p_channel_secret text, p_notify_user_id text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  token_id uuid;
  channel_secret_id uuid;
  previous_channel_id text;
begin
  if p_channel_id !~ '^\d{8,20}$'
     or (p_token is not null and (char_length(p_token) < 20 or char_length(p_token) > 1024))
     or (p_channel_secret is not null and (char_length(p_channel_secret) < 10 or char_length(p_channel_secret) > 256))
     or (p_notify_user_id is not null and p_notify_user_id !~ '^U[0-9a-f]{32}$') then
    raise exception 'invalid LINE channel settings' using errcode = '22023';
  end if;
  select line_token_secret_id, line_channel_secret_secret_id, line_channel_id
    into token_id, channel_secret_id, previous_channel_id
    from public.shops where id = p_shop for update;
  if not found then raise exception 'shop not found' using errcode = 'P0001'; end if;
  if p_token is null and (token_id is null or p_channel_id is distinct from previous_channel_id) then
    raise exception 'LINE token required' using errcode = '22023';
  end if;
  if p_channel_secret is null and (channel_secret_id is null or p_channel_id is distinct from previous_channel_id) then
    raise exception 'LINE channel secret required' using errcode = '22023';
  end if;
  if token_id is null then
    token_id := vault.create_secret(p_token, 'line-channel-' || p_shop::text);
  elsif p_token is not null then
    perform vault.update_secret(token_id, p_token);
  end if;
  if channel_secret_id is null then
    channel_secret_id := vault.create_secret(p_channel_secret, 'line-channel-secret-' || p_shop::text);
  elsif p_channel_secret is not null then
    perform vault.update_secret(channel_secret_id, p_channel_secret);
  end if;
  update public.shops set line_channel_id = p_channel_id,
    line_token_secret_id = token_id,
    line_channel_secret_secret_id = channel_secret_id,
    line_notify_user_id = p_notify_user_id
    where id = p_shop;
end;
$$;
revoke all on function public.configure_line_channel(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.configure_line_channel(uuid, text, text, text, text) to service_role;

create or replace function public.line_webhook_secret(p_shop uuid)
returns text language sql stable security definer set search_path = '' as $$
  select v.decrypted_secret from public.shops s
  join vault.decrypted_secrets v on v.id = s.line_channel_secret_secret_id
  where s.id = p_shop and s.active
$$;
revoke all on function public.line_webhook_secret(uuid) from public, anon, authenticated;
grant execute on function public.line_webhook_secret(uuid) to service_role;

create or replace function public.process_line_webhook_event(p_shop uuid, p_user_id text, p_event_id text, p_event_type text, p_body text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  conversation uuid;
  inserted_message uuid;
begin
  if p_user_id !~ '^U[0-9a-f]{32}$' or p_event_id is null or char_length(p_event_id) not between 1 and 128
     or p_event_type not in ('message', 'follow', 'unfollow')
     or (p_event_type = 'message' and p_body is not null and char_length(p_body) not between 1 and 5000) then
    raise exception 'invalid LINE webhook event' using errcode = '22023';
  end if;
  insert into public.line_conversations (shop_id, line_user_id, is_following)
  values (p_shop, p_user_id, p_event_type <> 'unfollow')
  on conflict (shop_id, line_user_id) do update set
    is_following = case when p_event_type = 'unfollow' then false else true end,
    updated_at = now()
  returning id into conversation;
  if p_event_type = 'message' and p_body is not null then
    insert into public.line_messages (shop_id, conversation_id, direction, body, line_event_id, status)
    values (p_shop, conversation, 'inbound', p_body, p_event_id, 'received')
    on conflict (shop_id, line_event_id) do nothing
    returning id into inserted_message;
    if inserted_message is not null then
      update public.line_conversations set unread_count = unread_count + 1,
        last_message_at = now(), last_message_preview = left(p_body, 140), updated_at = now()
        where id = conversation and shop_id = p_shop;
    end if;
  end if;
end;
$$;
revoke all on function public.process_line_webhook_event(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.process_line_webhook_event(uuid, text, text, text, text) to service_role;

create or replace function public.queue_line_reply(p_conversation uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  shop uuid;
  created uuid;
begin
  if auth.uid() is null or p_body is null or char_length(trim(p_body)) not between 1 and 5000 then
    raise exception 'invalid reply' using errcode = '22023';
  end if;
  select c.shop_id into shop from public.line_conversations c
  join public.shops s on s.id = c.shop_id and s.line_token_secret_id is not null
  where c.id = p_conversation and c.is_following
    and public.is_member(c.shop_id, array['owner', 'staff']::public.member_role[]);
  if shop is null then raise exception 'conversation unavailable' using errcode = 'P0002'; end if;
  insert into public.line_messages (shop_id, conversation_id, direction, body, sent_by, status)
  values (shop, p_conversation, 'outbound', trim(p_body), auth.uid(), 'pending') returning id into created;
  update public.line_conversations set last_message_at = now(), last_message_preview = left(trim(p_body), 140), updated_at = now()
    where id = p_conversation and shop_id = shop;
  return created;
end;
$$;
revoke all on function public.queue_line_reply(uuid, text) from public, anon;
grant execute on function public.queue_line_reply(uuid, text) to authenticated;

create or replace function public.mark_line_conversation_read(p_conversation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.line_conversations set unread_count = 0
  where id = p_conversation and public.is_member(shop_id, array['owner', 'staff']::public.member_role[]);
end;
$$;
revoke all on function public.mark_line_conversation_read(uuid) from public, anon;
grant execute on function public.mark_line_conversation_read(uuid) to authenticated;

create or replace function public.claim_line_replies(p_limit int default 20)
returns table (id uuid, shop_id uuid, to_line_user_id text, body text, lease_token uuid)
language plpgsql security definer set search_path = '' as $$
begin
  update public.line_messages m set status = 'failed', last_error = 'delivery attempts exhausted', lease_token = null, lease_until = null
  where direction = 'outbound' and attempts >= 8 and ((status = 'processing' and lease_until < now()) or status = 'pending');
  return query
  with claimed as (
    update public.line_messages m set status = 'processing', attempts = attempts + 1,
      lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
    where m.id in (
      select q.id from public.line_messages q
      where q.direction = 'outbound' and ((q.status = 'pending' and q.next_attempt_at <= now()) or (q.status = 'processing' and q.lease_until < now()))
      order by q.next_attempt_at, q.created_at for update skip locked limit least(greatest(p_limit, 1), 100)
    ) returning m.id, m.shop_id, m.conversation_id, m.body, m.lease_token
  )
  select claimed.id, claimed.shop_id, conversation.line_user_id, claimed.body, claimed.lease_token
  from claimed join public.line_conversations conversation on conversation.id = claimed.conversation_id and conversation.shop_id = claimed.shop_id;
end;
$$;
revoke all on function public.claim_line_replies(int) from public, anon, authenticated;
grant execute on function public.claim_line_replies(int) to service_role;

create or replace function public.finish_line_reply(p_id uuid, p_lease uuid, p_outcome text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome not in ('sent', 'retry', 'failed') then raise exception 'invalid reply outcome' using errcode = '22023'; end if;
  update public.line_messages set
    status = case when p_outcome = 'sent' then 'sent' when p_outcome = 'retry' and attempts < 8 then 'pending' else 'failed' end,
    next_attempt_at = case when p_outcome = 'retry' then now() + make_interval(secs => least(3600, (power(2, attempts) * 30)::int)) else next_attempt_at end,
    sent_at = case when p_outcome = 'sent' then now() else sent_at end,
    last_error = case when p_outcome = 'sent' then null else left(p_error, 300) end,
    lease_token = null, lease_until = null
  where id = p_id and lease_token = p_lease and status = 'processing' and direction = 'outbound';
end;
$$;
revoke all on function public.finish_line_reply(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_line_reply(uuid, uuid, text, text) to service_role;

create or replace function public.purge_line_inbox_messages()
returns int language plpgsql security definer set search_path = '' as $$
declare
  removed int;
begin
  with expired as (
    select id from public.line_messages where created_at < now() - interval '180 days'
    order by created_at limit 5000
  ), deleted as (
    delete from public.line_messages where id in (select id from expired) returning conversation_id, shop_id
  )
  select count(*) into removed from deleted;
  update public.line_conversations conversation set
    unread_count = 0, last_message_at = conversation.created_at, last_message_preview = '', updated_at = now()
  where conversation.last_message_at < now() - interval '180 days'
    and not exists (select 1 from public.line_messages message where message.conversation_id = conversation.id and message.shop_id = conversation.shop_id);
  delete from public.line_conversations conversation
  where conversation.created_at < now() - interval '180 days'
    and not exists (select 1 from public.line_messages message where message.conversation_id = conversation.id and message.shop_id = conversation.shop_id);
  return removed;
end;
$$;
revoke all on function public.purge_line_inbox_messages() from public, anon, authenticated;
grant execute on function public.purge_line_inbox_messages() to service_role;
