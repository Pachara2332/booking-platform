alter table public.services
  add column category text,
  add constraint services_category_check check (
    category is null or char_length(btrim(category)) between 1 and 60
  );
