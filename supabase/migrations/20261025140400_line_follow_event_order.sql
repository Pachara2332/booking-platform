alter table public.line_conversations add column last_line_event_timestamp bigint;
update public.line_conversations set last_line_event_timestamp = floor(extract(epoch from now()) * 1000)::bigint;

drop function public.process_line_webhook_event(uuid, text, text, text, text, text);

create function public.process_line_webhook_event(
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

  insert into public.line_conversations (shop_id, line_user_id, is_following, last_line_event_timestamp)
  values (p_shop, p_user_id, p_event_type <> 'unfollow', p_event_timestamp)
  on conflict (shop_id, line_user_id) do update set
    is_following = case
      when p_event_type in ('follow', 'unfollow') and p_event_timestamp > public.line_conversations.last_line_event_timestamp
        then p_event_type = 'follow'
      else public.line_conversations.is_following
    end,
    last_line_event_timestamp = greatest(public.line_conversations.last_line_event_timestamp, p_event_timestamp),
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

revoke all on function public.process_line_webhook_event(uuid, text, text, text, text, text, bigint) from public, anon, authenticated;
grant execute on function public.process_line_webhook_event(uuid, text, text, text, text, text, bigint) to service_role;
