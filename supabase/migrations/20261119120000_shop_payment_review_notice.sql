create or replace function public.notify_shop_payment_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.review_requested_at is not null and old.review_requested_at is null and new.status = 'pending' then
    perform public.enqueue_line_notification(new.shop_id, (select line_notify_user_id from public.shops where id = new.shop_id), 'shop_payment_review', jsonb_build_object('paymentId', new.id));
  end if;
  return new;
end;
$$;
revoke all on function public.notify_shop_payment_review() from public, anon, authenticated;
create trigger payments_notify_shop_review after update of review_requested_at on public.payments for each row execute function public.notify_shop_payment_review();
