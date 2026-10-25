create table public.line_unsent_message_ids (
  shop_id uuid not null references public.shops on delete cascade,
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  line_message_id text not null check (char_length(line_message_id) between 1 and 128),
  created_at timestamptz not null default now(),
  primary key (shop_id, line_user_id, line_message_id)
);

alter table public.line_unsent_message_ids enable row level security;
revoke all on public.line_unsent_message_ids from public, anon, authenticated;
grant all on public.line_unsent_message_ids to service_role;

create or replace function public.process_line_webhook_event(
  p_shop uuid,
  p_user_id text,
  p_event_id text,
  p_event_type text,
  p_body text default null,
  p_line_message_id text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  conversation uuid;
  inserted_message uuid;
  removed_message_was_read boolean;
begin
  if p_user_id is null or p_user_id !~ '^U[0-9a-f]{32}$'
     or p_event_id is null or char_length(p_event_id) not between 1 and 128
     or p_event_type is null or p_event_type not in ('message', 'follow', 'unfollow', 'unsend')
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

  insert into public.line_conversations (shop_id, line_user_id, is_following)
  values (p_shop, p_user_id, p_event_type <> 'unfollow')
  on conflict (shop_id, line_user_id) do update set
    is_following = case
      when p_event_type = 'unfollow' then false
      when p_event_type = 'follow' then true
      else public.line_conversations.is_following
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
revoke all on function public.process_line_webhook_event(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.process_line_webhook_event(uuid, text, text, text, text, text) to service_role;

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
  delete from public.line_unsent_message_ids where created_at < now() - interval '180 days';
  return removed;
end;
$$;
revoke all on function public.purge_line_inbox_messages() from public, anon, authenticated;
grant execute on function public.purge_line_inbox_messages() to service_role;
