alter table public.events
  add column booking_opens_at timestamptz,
  add column booking_closes_at timestamptz,
  add constraint events_booking_window_check check (booking_opens_at is null or booking_closes_at is null or booking_opens_at < booking_closes_at),
  add constraint events_booking_closes_before_start check (booking_closes_at is null or booking_closes_at <= starts_at);

create or replace function public.guard_event_booking_window() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ev public.events;
begin
  select * into ev from public.events where id = new.event_id;
  if ev.booking_opens_at is not null and ev.booking_opens_at > now() then
    raise exception 'booking not open yet' using errcode = 'P0018';
  end if;
  if ev.booking_closes_at is not null and ev.booking_closes_at <= now() then
    raise exception 'booking closed' using errcode = 'P0019';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_event_booking_window() from public, anon, authenticated;
create trigger event_reservations_booking_window before insert on public.event_reservations for each row execute function public.guard_event_booking_window();
