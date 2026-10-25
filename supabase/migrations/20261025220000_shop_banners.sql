alter table public.shops add column banner_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-banners', 'shop-banners', true, 1048576, array['image/jpeg', 'image/png', 'image/webp']);

create policy shop_banners_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-banners'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  );

create policy shop_banners_owner_update on storage.objects for update to authenticated
  using (
    bucket_id = 'shop-banners'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  )
  with check (
    bucket_id = 'shop-banners'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  );

create policy shop_banners_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'shop-banners'
    and (storage.foldername(name))[1] in (
      select m.shop_id::text from public.shop_members m
      where m.user_id = auth.uid() and m.role = 'owner'
    )
  );
