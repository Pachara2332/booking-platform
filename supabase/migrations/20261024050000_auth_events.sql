create table public.auth_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  event text not null check (event in ('code_requested', 'code_failed', 'code_blocked', 'login_success', 'login_failed', 'login_blocked', 'logout')),
  email_hash text not null,
  email_masked text not null,
  user_id uuid references auth.users on delete set null,
  ip_hash text,
  error_code text,
  error_message text
);
create index auth_events_created_idx on public.auth_events (created_at desc);
create index auth_events_email_idx on public.auth_events (email_hash, created_at desc);
alter table public.auth_events enable row level security;

create policy auth_events_admin_select on public.auth_events for select to authenticated using (public.is_platform_admin());
