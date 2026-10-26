create unique index shops_line_channel_id_unique_idx on public.shops (line_channel_id)
where line_channel_id is not null;
