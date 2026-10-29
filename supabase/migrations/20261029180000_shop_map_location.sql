alter table public.shops
  add column contact_name text check (contact_name is null or char_length(trim(contact_name)) between 1 and 100),
  add column latitude double precision,
  add column longitude double precision,
  add constraint shops_location_pair_check check (
    (latitude is null and longitude is null)
    or (latitude between -90 and 90 and longitude between -180 and 180 and latitude is not null and longitude is not null)
  );
