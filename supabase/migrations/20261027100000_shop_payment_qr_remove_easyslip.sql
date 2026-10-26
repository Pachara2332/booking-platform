alter table public.shops
  add column payment_qr_path text;

alter table public.shops
  drop constraint shops_deposits_need_promptpay,
  add constraint shops_deposits_need_payment_method check (
    not deposits_enabled or promptpay_id is not null or payment_qr_path is not null
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-payment-qrs', 'shop-payment-qrs', true, 1048576, array['image/jpeg', 'image/png', 'image/webp']);

create policy shop_payment_qrs_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-payment-qrs'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  );

create policy shop_payment_qrs_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-payment-qrs'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  );

delete from vault.secrets
where name like 'slip-provider-%'
   or id in (select slip_token_secret_id from public.shops where slip_token_secret_id is not null);

drop function public.slip_provider_settings(uuid);
drop function public.configure_slip_provider(uuid, text, text);

alter table public.shops
  drop column slip_bank_number,
  drop column slip_token_secret_id;
