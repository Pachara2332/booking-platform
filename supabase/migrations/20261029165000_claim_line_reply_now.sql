create function public.claim_line_reply_now(p_shop uuid, p_id uuid)
returns table (id uuid, shop_id uuid, to_line_user_id text, body text, lease_token uuid)
language sql security definer set search_path = '' as $$
  with claimed as (
    update public.line_messages m set status = 'processing', attempts = m.attempts + 1,
      lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
    from public.line_conversations c
    where m.id = p_id and m.shop_id = p_shop and m.conversation_id = c.id and c.shop_id = m.shop_id
      and m.direction = 'outbound' and m.status = 'pending' and m.next_attempt_at <= now() and m.attempts < 8
      and (c.is_following or c.last_customer_message_at > now() - interval '7 days')
    returning m.id, m.shop_id, c.line_user_id, m.body, m.lease_token
  )
  select claimed.id, claimed.shop_id, claimed.line_user_id, claimed.body, claimed.lease_token from claimed;
$$;
revoke all on function public.claim_line_reply_now(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_line_reply_now(uuid, uuid) to service_role;
