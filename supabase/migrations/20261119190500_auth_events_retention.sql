create function public.purge_auth_events()
returns int language plpgsql security definer set search_path = '' as $$
declare
  removed int;
begin
  with expired as (
    select id from public.auth_events where created_at < now() - interval '1 year'
    order by created_at limit 5000
  ), deleted as (
    delete from public.auth_events where id in (select id from expired) returning id
  )
  select count(*) into removed from deleted;
  return removed;
end;
$$;
revoke all on function public.purge_auth_events() from public, anon, authenticated;
grant execute on function public.purge_auth_events() to service_role;
