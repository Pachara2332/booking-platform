alter table public.shops
  add column address text check (address is null or char_length(address) between 1 and 300),
  add column phone text check (phone is null or char_length(phone) between 6 and 30),
  add column logo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-logos', 'shop-logos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp']);

create policy shop_logos_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-logos'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  );

create policy shop_logos_owner_update on storage.objects for update to authenticated
  using (
    bucket_id = 'shop-logos'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  )
  with check (
    bucket_id = 'shop-logos'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  );

create policy shop_logos_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-logos'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  );
