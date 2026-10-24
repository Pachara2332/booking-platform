alter table public.shops
  add column slip_bank_number text check (slip_bank_number is null or slip_bank_number ~ '^[0-9]{8,15}$'),
  add column slip_token_secret_id uuid;

create or replace function public.configure_slip_provider(p_shop uuid, p_bank_number text, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  secret_id uuid;
begin
  if p_bank_number !~ '^[0-9]{8,15}$' or (p_token is not null and (char_length(p_token) < 20 or char_length(p_token) > 1024)) then
    raise exception 'invalid slip provider settings' using errcode = '22023';
  end if;
  select slip_token_secret_id into secret_id from public.shops where id = p_shop for update;
  if not found then
    raise exception 'shop not found' using errcode = 'P0001';
  end if;
  if secret_id is null and p_token is null then
    raise exception 'slip provider token required' using errcode = '22023';
  end if;
  if secret_id is null then
    secret_id := vault.create_secret(p_token, 'slip-provider-' || p_shop::text);
  elsif p_token is not null then
    perform vault.update_secret(secret_id, p_token);
  end if;
  update public.shops set slip_bank_number = p_bank_number, slip_token_secret_id = secret_id where id = p_shop;
end;
$$;
revoke all on function public.configure_slip_provider(uuid, text, text) from public, anon, authenticated;
grant execute on function public.configure_slip_provider(uuid, text, text) to service_role;

create or replace function public.slip_provider_settings(p_shop uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('token', v.decrypted_secret, 'bankNumber', s.slip_bank_number)
  from public.shops s join vault.decrypted_secrets v on v.id = s.slip_token_secret_id
  where s.id = p_shop and s.active and s.slip_bank_number is not null
$$;
revoke all on function public.slip_provider_settings(uuid) from public, anon, authenticated;
grant execute on function public.slip_provider_settings(uuid) to service_role;
