alter table public.services add column photo_path text;
alter table public.menu_items add column photo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-photos', 'item-photos', true, 1048576, array['image/jpeg', 'image/png', 'image/webp']);

create policy item_photos_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'item-photos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create policy item_photos_owner_update on storage.objects for update to authenticated
  using (
    bucket_id = 'item-photos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  )
  with check (
    bucket_id = 'item-photos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );

create policy item_photos_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'item-photos'
    and (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_member((storage.foldername(name))[1]::uuid, array['owner']::public.member_role[])
  );
