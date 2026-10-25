alter table public.line_messages add column line_message_id text;
alter table public.line_messages add column is_read boolean not null default false;

with ranked as (
  select m.id, row_number() over (partition by m.shop_id, m.conversation_id order by m.created_at desc, m.id desc) as position
  from public.line_messages m
  where m.direction = 'inbound'
)
update public.line_messages m set is_read = true
from ranked r, public.line_conversations c
where m.id = r.id and c.id = m.conversation_id and c.shop_id = m.shop_id and r.position > c.unread_count;

create unique index line_messages_line_message_id_idx
  on public.line_messages (shop_id, line_message_id)
  where line_message_id is not null;

drop function public.process_line_webhook_event(uuid, text, text, text, text);

create function public.process_line_webhook_event(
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

create or replace function public.mark_line_conversation_read(p_conversation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.line_messages m set is_read = true
  where m.conversation_id = p_conversation and m.direction = 'inbound' and not m.is_read
    and exists (
      select 1 from public.line_conversations c
      where c.id = p_conversation and c.shop_id = m.shop_id
        and public.is_member(c.shop_id, array['owner', 'staff']::public.member_role[])
    );
  update public.line_conversations set unread_count = 0
  where id = p_conversation and public.is_member(shop_id, array['owner', 'staff']::public.member_role[]);
end;
$$;
revoke all on function public.mark_line_conversation_read(uuid) from public, anon;
grant execute on function public.mark_line_conversation_read(uuid) to authenticated;
