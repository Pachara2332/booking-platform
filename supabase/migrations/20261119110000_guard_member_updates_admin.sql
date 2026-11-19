create or replace function public.guard_member_updates() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'service_role' or public.is_platform_admin() then
    return new;
  end if;
  if tg_table_name = 'menu_items' then
    if not public.is_member(new.shop_id, array['owner']::public.member_role[])
       and (to_jsonb(new) - 'sold_out') is distinct from (to_jsonb(old) - 'sold_out') then
      raise exception 'kitchen can only change sold_out' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'orders' then
    if (to_jsonb(new) - array['status', 'cancelled_at', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'cancelled_at', 'updated_at']) then
      raise exception 'members can only change order status' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'bookings' then
    if (to_jsonb(new) - array['status', 'starts_at', 'ends_at', 'staff_id', 'cancelled_at', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'starts_at', 'ends_at', 'staff_id', 'cancelled_at', 'updated_at']) then
      raise exception 'members can only change booking status or time' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'payments' then
    if (to_jsonb(new) - array['status', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'updated_at'])
       or not (old.status in ('verified', 'refund_pending') and new.status in ('refund_pending', 'refunded')) then
      raise exception 'members can only mark verified payments as refunded' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'shops' then
    if (new.slug, new.type, new.active, new.line_token_secret_id) is distinct from (old.slug, old.type, old.active, old.line_token_secret_id) then
      raise exception 'only platform admin can change slug, type, active or LINE token' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
