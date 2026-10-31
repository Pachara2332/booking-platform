drop policy shop_logos_owner_insert on storage.objects;
drop policy shop_logos_owner_update on storage.objects;
drop policy shop_logos_owner_delete on storage.objects;

create policy shop_logos_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-logos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create policy shop_logos_owner_update on storage.objects for update to authenticated
  using (
    bucket_id = 'shop-logos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  )
  with check (
    bucket_id = 'shop-logos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create policy shop_logos_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-logos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

drop policy shop_banners_owner_insert on storage.objects;
drop policy shop_banners_owner_update on storage.objects;
drop policy shop_banners_owner_delete on storage.objects;

create policy shop_banners_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-banners'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create policy shop_banners_owner_update on storage.objects for update to authenticated
  using (
    bucket_id = 'shop-banners'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  )
  with check (
    bucket_id = 'shop-banners'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create policy shop_banners_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-banners'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

drop policy shop_payment_qrs_owner_insert on storage.objects;
drop policy shop_payment_qrs_owner_delete on storage.objects;

create policy shop_payment_qrs_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-payment-qrs'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create policy shop_payment_qrs_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-payment-qrs'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );
