alter table public.line_conversations add column last_customer_message_at timestamptz;
alter table public.line_conversations alter column is_following set default false;

create or replace function public.process_line_webhook_event(
  p_shop uuid,
  p_user_id text,
  p_event_id text,
  p_event_type text,
  p_body text default null,
  p_line_message_id text default null,
  p_event_timestamp bigint default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  conversation uuid;
  inserted_message uuid;
  removed_message_was_read boolean;
begin
  if p_user_id is null or p_user_id !~ '^U[0-9a-f]{32}$'
     or p_event_id is null or char_length(p_event_id) not between 1 and 128
     or p_event_type is null or p_event_type not in ('message', 'follow', 'unfollow', 'unsend')
     or p_event_timestamp is null or p_event_timestamp < 1
     or (p_event_type = 'message' and (p_body is null or char_length(p_body) not between 1 and 5000
       or p_line_message_id is null or char_length(p_line_message_id) not between 1 and 128))
     or (p_event_type = 'unsend' and (p_body is not null or p_line_message_id is null
       or char_length(p_line_message_id) not between 1 and 128))
     or (p_event_type in ('follow', 'unfollow') and (p_body is not null or p_line_message_id is not null)) then
    raise exception 'invalid LINE webhook event' using errcode = '22023';
  end if;

  if p_event_type = 'unsend' then
    insert into public.line_unsent_message_ids (shop_id, line_user_id, line_message_id)
    values (p_shop, p_user_id, p_line_message_id) on conflict do nothing;
    delete from public.line_messages m
    using public.line_conversations c
    where m.conversation_id = c.id and m.shop_id = c.shop_id
      and c.shop_id = p_shop and c.line_user_id = p_user_id
      and m.line_message_id = p_line_message_id and m.direction = 'inbound'
    returning m.conversation_id, m.is_read into conversation, removed_message_was_read;
    if conversation is not null then
      update public.line_conversations c set
        unread_count = greatest(c.unread_count - case when removed_message_was_read then 0 else 1 end, 0),
        last_message_at = coalesce((
          select m.created_at from public.line_messages m
          where m.conversation_id = c.id and m.shop_id = c.shop_id
          order by m.created_at desc, m.id desc limit 1
        ), c.created_at),
        last_message_preview = coalesce((
          select left(m.body, 140) from public.line_messages m
          where m.conversation_id = c.id and m.shop_id = c.shop_id
          order by m.created_at desc, m.id desc limit 1
        ), ''),
        updated_at = now()
      where c.id = conversation and c.shop_id = p_shop;
    end if;
    return;
  end if;

  if p_event_type = 'message' and exists (
    select 1 from public.line_unsent_message_ids
    where shop_id = p_shop and line_user_id = p_user_id and line_message_id = p_line_message_id
  ) then
    return;
  end if;

  insert into public.line_conversations (shop_id, line_user_id, is_following, last_line_event_timestamp, last_customer_message_at)
  values (
    p_shop,
    p_user_id,
    p_event_type = 'follow',
    p_event_timestamp,
    case when p_event_type = 'message' then to_timestamp(p_event_timestamp / 1000.0) else null end
  )
  on conflict (shop_id, line_user_id) do update set
    is_following = case
      when p_event_type in ('follow', 'unfollow') and p_event_timestamp > coalesce(public.line_conversations.last_line_event_timestamp, 0)
        then p_event_type = 'follow'
      else public.line_conversations.is_following
    end,
    last_line_event_timestamp = greatest(coalesce(public.line_conversations.last_line_event_timestamp, 0), p_event_timestamp),
    last_customer_message_at = case
      when p_event_type = 'message' then greatest(
        coalesce(public.line_conversations.last_customer_message_at, '-infinity'::timestamptz),
        to_timestamp(p_event_timestamp / 1000.0)
      )
      else public.line_conversations.last_customer_message_at
    end,
    updated_at = now()
  returning id into conversation;

  if p_event_type = 'message' then
    insert into public.line_messages (shop_id, conversation_id, direction, body, line_event_id, line_message_id, status)
    values (p_shop, conversation, 'inbound', p_body, p_event_id, p_line_message_id, 'received')
    on conflict do nothing
    returning id into inserted_message;
    if inserted_message is not null then
      update public.line_conversations set unread_count = unread_count + 1,
        last_message_at = now(), last_message_preview = left(p_body, 140), updated_at = now()
        where id = conversation and shop_id = p_shop;
    end if;
  end if;
end;
$$;

create function public.can_reply_line_conversation(p_conversation uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.line_conversations c
    join public.shops s on s.id = c.shop_id and s.active and s.line_token_secret_id is not null
    where c.id = p_conversation
      and (c.is_following or c.last_customer_message_at > now() - interval '7 days')
      and public.is_member(c.shop_id, array['owner', 'staff']::public.member_role[])
  )
$$;
revoke all on function public.can_reply_line_conversation(uuid) from public, anon;
grant execute on function public.can_reply_line_conversation(uuid) to authenticated;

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
  where c.id = p_conversation and public.can_reply_line_conversation(c.id);
  if shop is null then raise exception 'conversation unavailable' using errcode = 'P0002'; end if;
  insert into public.line_messages (shop_id, conversation_id, direction, body, sent_by, status)
  values (shop, p_conversation, 'outbound', trim(p_body), auth.uid(), 'pending') returning id into created;
  update public.line_conversations set last_message_at = now(), last_message_preview = left(trim(p_body), 140), updated_at = now()
    where id = p_conversation and shop_id = shop;
  return created;
end;
$$;

create or replace function public.claim_line_replies(p_limit int default 20)
returns table (id uuid, shop_id uuid, to_line_user_id text, body text, lease_token uuid)
language plpgsql security definer set search_path = '' as $$
begin
  update public.line_messages m set status = 'failed', last_error = 'customer reply window expired', lease_token = null, lease_until = null
  from public.line_conversations c
  where c.id = m.conversation_id and c.shop_id = m.shop_id and m.direction = 'outbound'
    and m.status in ('pending', 'processing')
    and (m.status = 'pending' or m.lease_until < now())
    and not c.is_following and (c.last_customer_message_at is null or c.last_customer_message_at <= now() - interval '7 days');

  update public.line_messages m set status = 'failed', last_error = 'delivery attempts exhausted', lease_token = null, lease_until = null
  where direction = 'outbound' and attempts >= 8 and ((status = 'processing' and lease_until < now()) or status = 'pending');

  return query
  with claimed as (
    update public.line_messages m set status = 'processing', attempts = attempts + 1,
      lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
    where m.id in (
      select q.id from public.line_messages q
      join public.line_conversations c on c.id = q.conversation_id and c.shop_id = q.shop_id
      where q.direction = 'outbound' and ((q.status = 'pending' and q.next_attempt_at <= now()) or (q.status = 'processing' and q.lease_until < now()))
        and (c.is_following or c.last_customer_message_at > now() - interval '7 days')
      order by q.next_attempt_at, q.created_at for update of q skip locked limit least(greatest(p_limit, 1), 100)
    ) returning m.id, m.shop_id, m.conversation_id, m.body, m.lease_token
  )
  select claimed.id, claimed.shop_id, conversation.line_user_id, claimed.body, claimed.lease_token
  from claimed join public.line_conversations conversation on conversation.id = claimed.conversation_id and conversation.shop_id = claimed.shop_id;
end;
$$;
