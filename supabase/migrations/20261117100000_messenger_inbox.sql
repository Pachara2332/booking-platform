alter table public.shops
  add column messenger_page_id text check (messenger_page_id is null or messenger_page_id ~ '^\d{5,30}$'),
  add column messenger_token_secret_id uuid,
  add column messenger_app_secret_secret_id uuid;

create unique index shops_messenger_page_id_unique_idx on public.shops (messenger_page_id)
where messenger_page_id is not null;

create table public.messenger_conversations (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  psid text not null check (psid ~ '^\d{5,30}$'),
  unread_count int not null default 0 check (unread_count >= 0),
  last_customer_message_at timestamptz,
  last_event_timestamp bigint,
  last_message_at timestamptz not null default now(),
  last_message_preview text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, shop_id),
  unique (shop_id, psid)
);

create table public.messenger_messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops on delete cascade,
  conversation_id uuid not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  body text not null check (char_length(body) between 1 and 5000),
  mid text check (mid is null or char_length(mid) between 1 and 256),
  sent_by uuid references auth.users on delete set null,
  status text not null check (status in ('received', 'pending', 'processing', 'sent', 'failed')),
  is_read boolean not null default false,
  attempts int not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  foreign key (conversation_id, shop_id) references public.messenger_conversations (id, shop_id) on delete cascade,
  unique (shop_id, mid),
  check ((direction = 'inbound' and status = 'received' and mid is not null)
    or (direction = 'outbound' and status in ('pending', 'processing', 'sent', 'failed') and char_length(body) <= 2000))
);

create index messenger_conversations_shop_last_message_idx on public.messenger_conversations (shop_id, last_message_at desc);
create index messenger_messages_conversation_created_idx on public.messenger_messages (conversation_id, created_at);
create index messenger_messages_created_idx on public.messenger_messages (created_at);
create index messenger_messages_pending_idx on public.messenger_messages (next_attempt_at, created_at)
where direction = 'outbound' and status in ('pending', 'processing');

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messenger_conversations, public.messenger_messages;
  end if;
end;
$$;

alter table public.messenger_conversations enable row level security;
alter table public.messenger_messages enable row level security;

create policy messenger_conversations_select on public.messenger_conversations for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));
create policy messenger_messages_select on public.messenger_messages for select to authenticated
  using (public.is_member(shop_id, array['owner', 'staff']::public.member_role[]));

create function public.configure_messenger_channel(p_shop uuid, p_page_id text, p_token text, p_app_secret text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  token_id uuid;
  app_secret_id uuid;
  previous_page_id text;
begin
  if p_page_id is null or p_page_id !~ '^\d{5,30}$'
     or (p_token is not null and char_length(p_token) not between 20 and 1024)
     or (p_app_secret is not null and p_app_secret !~ '^[0-9a-f]{32}$') then
    raise exception 'invalid Messenger settings' using errcode = '22023';
  end if;
  select messenger_token_secret_id, messenger_app_secret_secret_id, messenger_page_id
    into token_id, app_secret_id, previous_page_id
    from public.shops where id = p_shop for update;
  if not found then raise exception 'shop not found' using errcode = 'P0001'; end if;
  if p_token is null and (token_id is null or p_page_id is distinct from previous_page_id) then
    raise exception 'Messenger page token required' using errcode = '22023';
  end if;
  if p_app_secret is null and (app_secret_id is null or p_page_id is distinct from previous_page_id) then
    raise exception 'Messenger app secret required' using errcode = '22023';
  end if;
  if token_id is null then
    token_id := vault.create_secret(p_token, 'messenger-page-token-' || p_shop::text);
  elsif p_token is not null then
    perform vault.update_secret(token_id, p_token);
  end if;
  if app_secret_id is null then
    app_secret_id := vault.create_secret(p_app_secret, 'messenger-app-secret-' || p_shop::text);
  elsif p_app_secret is not null then
    perform vault.update_secret(app_secret_id, p_app_secret);
  end if;
  update public.shops set messenger_page_id = p_page_id,
    messenger_token_secret_id = token_id,
    messenger_app_secret_secret_id = app_secret_id
    where id = p_shop;
end;
$$;
revoke all on function public.configure_messenger_channel(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.configure_messenger_channel(uuid, text, text, text) to service_role;

create function public.messenger_app_secret(p_shop uuid)
returns text language sql stable security definer set search_path = '' as $$
  select v.decrypted_secret from public.shops s
  join vault.decrypted_secrets v on v.id = s.messenger_app_secret_secret_id
  where s.id = p_shop and s.active and s.messenger_page_id is not null
$$;
revoke all on function public.messenger_app_secret(uuid) from public, anon, authenticated;
grant execute on function public.messenger_app_secret(uuid) to service_role;

create function public.messenger_delivery_token(p_shop uuid)
returns text language sql stable security definer set search_path = '' as $$
  select v.decrypted_secret from public.shops s
  join vault.decrypted_secrets v on v.id = s.messenger_token_secret_id
  where s.id = p_shop and s.active and s.messenger_page_id is not null
$$;
revoke all on function public.messenger_delivery_token(uuid) from public, anon, authenticated;
grant execute on function public.messenger_delivery_token(uuid) to service_role;

create function public.process_messenger_event(p_shop uuid, p_psid text, p_mid text, p_body text, p_event_timestamp bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  conversation uuid;
  inserted_message uuid;
begin
  if p_psid is null or p_psid !~ '^\d{5,30}$'
     or p_event_timestamp is null or p_event_timestamp < 1
     or (p_mid is not null and char_length(p_mid) not between 1 and 256)
     or (p_mid is not null and (p_body is null or char_length(p_body) not between 1 and 5000))
     or (p_mid is null and p_body is not null) then
    raise exception 'invalid Messenger webhook event' using errcode = '22023';
  end if;
  insert into public.messenger_conversations (shop_id, psid, last_event_timestamp, last_customer_message_at)
  values (p_shop, p_psid, p_event_timestamp, to_timestamp(p_event_timestamp / 1000.0))
  on conflict (shop_id, psid) do update set
    last_event_timestamp = greatest(coalesce(public.messenger_conversations.last_event_timestamp, 0), p_event_timestamp),
    last_customer_message_at = greatest(
      coalesce(public.messenger_conversations.last_customer_message_at, '-infinity'::timestamptz),
      to_timestamp(p_event_timestamp / 1000.0)
    ),
    updated_at = now()
  returning id into conversation;
  if p_mid is null then return false; end if;
  insert into public.messenger_messages (shop_id, conversation_id, direction, body, mid, status)
  values (p_shop, conversation, 'inbound', p_body, p_mid, 'received')
  on conflict do nothing
  returning id into inserted_message;
  if inserted_message is null then return false; end if;
  update public.messenger_conversations set unread_count = unread_count + 1,
    last_message_at = now(), last_message_preview = left(p_body, 140), updated_at = now()
    where id = conversation and shop_id = p_shop;
  return true;
end;
$$;
revoke all on function public.process_messenger_event(uuid, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.process_messenger_event(uuid, text, text, text, bigint) to service_role;

create function public.can_reply_messenger_conversation(p_conversation uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.messenger_conversations c
    join public.shops s on s.id = c.shop_id and s.active and s.messenger_page_id is not null and s.messenger_token_secret_id is not null
    where c.id = p_conversation
      and c.last_customer_message_at > now() - interval '24 hours'
      and public.is_member(c.shop_id, array['owner', 'staff']::public.member_role[])
  )
$$;
revoke all on function public.can_reply_messenger_conversation(uuid) from public, anon;
grant execute on function public.can_reply_messenger_conversation(uuid) to authenticated;

create function public.queue_messenger_reply(p_conversation uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  shop uuid;
  created uuid;
begin
  if auth.uid() is null or p_body is null or char_length(trim(p_body)) not between 1 and 2000 then
    raise exception 'invalid reply' using errcode = '22023';
  end if;
  select c.shop_id into shop from public.messenger_conversations c
  where c.id = p_conversation and public.can_reply_messenger_conversation(c.id)
  for update;
  if shop is null then raise exception 'conversation unavailable' using errcode = 'P0002'; end if;
  insert into public.messenger_messages (shop_id, conversation_id, direction, body, sent_by, status)
  values (shop, p_conversation, 'outbound', trim(p_body), auth.uid(), 'pending') returning id into created;
  update public.messenger_conversations set last_message_at = now(), last_message_preview = left(trim(p_body), 140), updated_at = now()
    where id = p_conversation and shop_id = shop;
  return created;
end;
$$;
revoke all on function public.queue_messenger_reply(uuid, text) from public, anon;
grant execute on function public.queue_messenger_reply(uuid, text) to authenticated;

create function public.mark_messenger_conversation_read_if_current(p_conversation uuid, p_last_message_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  current_shop uuid;
begin
  select c.shop_id into current_shop from public.messenger_conversations c
  where c.id = p_conversation and c.last_message_at = p_last_message_at
    and public.is_member(c.shop_id, array['owner', 'staff']::public.member_role[])
  for update;
  if current_shop is null then return; end if;
  update public.messenger_messages set is_read = true
  where conversation_id = p_conversation and shop_id = current_shop and direction = 'inbound' and not is_read;
  update public.messenger_conversations set unread_count = 0
  where id = p_conversation and shop_id = current_shop;
end;
$$;
revoke all on function public.mark_messenger_conversation_read_if_current(uuid, timestamptz) from public, anon;
grant execute on function public.mark_messenger_conversation_read_if_current(uuid, timestamptz) to authenticated;

create function public.claim_messenger_replies(p_limit int default 20)
returns table (id uuid, shop_id uuid, to_psid text, body text, lease_token uuid)
language plpgsql security definer set search_path = '' as $$
begin
  update public.messenger_messages m set status = 'failed', last_error = 'customer reply window expired', lease_token = null, lease_until = null
  from public.messenger_conversations c
  where c.id = m.conversation_id and c.shop_id = m.shop_id and m.direction = 'outbound'
    and (m.status = 'pending' or (m.status = 'processing' and m.lease_until < now()))
    and (c.last_customer_message_at is null or c.last_customer_message_at <= now() - interval '24 hours');

  update public.messenger_messages set status = 'failed', last_error = 'delivery attempts exhausted', lease_token = null, lease_until = null
  where direction = 'outbound' and attempts >= 8 and ((status = 'processing' and lease_until < now()) or status = 'pending');

  return query
  with claimed as (
    update public.messenger_messages m set status = 'processing', attempts = m.attempts + 1,
      lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
    where m.id in (
      select q.id from public.messenger_messages q
      join public.messenger_conversations c on c.id = q.conversation_id and c.shop_id = q.shop_id
      where q.direction = 'outbound' and ((q.status = 'pending' and q.next_attempt_at <= now()) or (q.status = 'processing' and q.lease_until < now()))
        and c.last_customer_message_at > now() - interval '24 hours'
      order by q.next_attempt_at, q.created_at for update of q skip locked limit least(greatest(p_limit, 1), 100)
    ) returning m.id, m.shop_id, m.conversation_id, m.body, m.lease_token
  )
  select claimed.id, claimed.shop_id, conversation.psid, claimed.body, claimed.lease_token
  from claimed join public.messenger_conversations conversation on conversation.id = claimed.conversation_id and conversation.shop_id = claimed.shop_id;
end;
$$;
revoke all on function public.claim_messenger_replies(int) from public, anon, authenticated;
grant execute on function public.claim_messenger_replies(int) to service_role;

create function public.claim_messenger_reply_now(p_shop uuid, p_id uuid)
returns table (id uuid, shop_id uuid, to_psid text, body text, lease_token uuid)
language sql security definer set search_path = '' as $$
  with claimed as (
    update public.messenger_messages m set status = 'processing', attempts = m.attempts + 1,
      lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
    from public.messenger_conversations c
    where m.id = p_id and m.shop_id = p_shop and m.conversation_id = c.id and c.shop_id = m.shop_id
      and m.direction = 'outbound' and m.status = 'pending' and m.next_attempt_at <= now() and m.attempts < 8
      and c.last_customer_message_at > now() - interval '24 hours'
    returning m.id, m.shop_id, c.psid, m.body, m.lease_token
  )
  select claimed.id, claimed.shop_id, claimed.psid, claimed.body, claimed.lease_token from claimed;
$$;
revoke all on function public.claim_messenger_reply_now(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_messenger_reply_now(uuid, uuid) to service_role;

create function public.finish_messenger_reply(p_id uuid, p_lease uuid, p_outcome text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome is null or p_outcome not in ('sent', 'retry', 'failed') then
    raise exception 'invalid reply outcome' using errcode = '22023';
  end if;
  update public.messenger_messages set
    status = case when p_outcome = 'sent' then 'sent' when p_outcome = 'retry' and attempts < 8 then 'pending' else 'failed' end,
    next_attempt_at = case when p_outcome = 'retry' then now() + make_interval(secs => least(3600, (power(2, attempts) * 30)::int)) else next_attempt_at end,
    sent_at = case when p_outcome = 'sent' then now() else sent_at end,
    last_error = case when p_outcome = 'sent' then null else left(p_error, 300) end,
    lease_token = null, lease_until = null
  where id = p_id and lease_token = p_lease and status = 'processing' and direction = 'outbound';
end;
$$;
revoke all on function public.finish_messenger_reply(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.finish_messenger_reply(uuid, uuid, text, text) to service_role;

create function public.purge_messenger_inbox_messages()
returns int language plpgsql security definer set search_path = '' as $$
declare
  removed int;
begin
  with expired as (
    select id from public.messenger_messages where created_at < now() - interval '180 days'
    order by created_at limit 5000
  ), deleted as (
    delete from public.messenger_messages where id in (select id from expired) returning id
  )
  select count(*) into removed from deleted;
  delete from public.messenger_conversations conversation
  where conversation.updated_at < now() - interval '180 days'
    and not exists (select 1 from public.messenger_messages message where message.conversation_id = conversation.id and message.shop_id = conversation.shop_id);
  update public.messenger_conversations conversation set
    unread_count = 0, last_message_at = conversation.created_at, last_message_preview = '', updated_at = now()
  where conversation.last_message_at < now() - interval '180 days'
    and not exists (select 1 from public.messenger_messages message where message.conversation_id = conversation.id and message.shop_id = conversation.shop_id);
  return removed;
end;
$$;
revoke all on function public.purge_messenger_inbox_messages() from public, anon, authenticated;
grant execute on function public.purge_messenger_inbox_messages() to service_role;

create function public.shop_chat_metrics(p_shop uuid, p_start timestamptz, p_end timestamptz)
returns table (channel text, customer_count int, new_conversation_count int, inbound_count int, unread_count int)
language sql stable security definer set search_path = '' as $$
  select 'line',
    (select count(distinct m.conversation_id)::int from public.line_messages m
      where m.shop_id = p_shop and m.direction = 'inbound' and m.created_at >= p_start and m.created_at < p_end),
    (select count(*)::int from public.line_conversations c where c.shop_id = p_shop and c.created_at >= p_start and c.created_at < p_end),
    (select count(*)::int from public.line_messages m
      where m.shop_id = p_shop and m.direction = 'inbound' and m.created_at >= p_start and m.created_at < p_end),
    (select coalesce(sum(c.unread_count), 0)::int from public.line_conversations c where c.shop_id = p_shop)
  where public.is_member(p_shop, array['owner', 'staff']::public.member_role[])
  union all
  select 'messenger',
    (select count(distinct m.conversation_id)::int from public.messenger_messages m
      where m.shop_id = p_shop and m.direction = 'inbound' and m.created_at >= p_start and m.created_at < p_end),
    (select count(*)::int from public.messenger_conversations c where c.shop_id = p_shop and c.created_at >= p_start and c.created_at < p_end),
    (select count(*)::int from public.messenger_messages m
      where m.shop_id = p_shop and m.direction = 'inbound' and m.created_at >= p_start and m.created_at < p_end),
    (select coalesce(sum(c.unread_count), 0)::int from public.messenger_conversations c where c.shop_id = p_shop)
  where public.is_member(p_shop, array['owner', 'staff']::public.member_role[])
$$;
revoke all on function public.shop_chat_metrics(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.shop_chat_metrics(uuid, timestamptz, timestamptz) to authenticated;
