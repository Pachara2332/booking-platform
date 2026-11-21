alter table public.shops add column cancel_policy text
  constraint shops_cancel_policy_length check (cancel_policy is null or char_length(cancel_policy) between 1 and 500);
