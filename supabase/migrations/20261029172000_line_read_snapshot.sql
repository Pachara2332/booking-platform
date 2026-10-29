create function public.mark_line_conversation_read_if_current(p_conversation uuid, p_last_message_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  current_shop uuid;
begin
  select c.shop_id into current_shop from public.line_conversations c
  where c.id = p_conversation and c.last_message_at = p_last_message_at
    and public.is_member(c.shop_id, array['owner', 'staff']::public.member_role[])
  for update;
  if current_shop is null then return; end if;
  update public.line_messages set is_read = true
  where conversation_id = p_conversation and shop_id = current_shop and direction = 'inbound' and not is_read;
  update public.line_conversations set unread_count = 0
  where id = p_conversation and shop_id = current_shop;
end;
$$;
revoke all on function public.mark_line_conversation_read_if_current(uuid, timestamptz) from public, anon;
grant execute on function public.mark_line_conversation_read_if_current(uuid, timestamptz) to authenticated;
