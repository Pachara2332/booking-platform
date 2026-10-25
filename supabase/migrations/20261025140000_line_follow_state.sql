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
    is_following = case
      when p_event_type = 'unfollow' then false
      when p_event_type = 'follow' then true
      else public.line_conversations.is_following
    end,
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
