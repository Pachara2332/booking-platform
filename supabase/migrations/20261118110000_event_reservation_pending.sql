alter type public.event_reservation_status add value if not exists 'pending_payment' before 'confirmed';
