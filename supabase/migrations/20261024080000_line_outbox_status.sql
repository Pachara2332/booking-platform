alter type public.outbox_status add value if not exists 'processing';
alter type public.outbox_status add value if not exists 'cancelled';
