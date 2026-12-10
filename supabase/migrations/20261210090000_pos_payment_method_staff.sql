-- Add a "Staff" payment method for free staff water at the booth: records the
-- sale (so stock is deducted and it's counted in the shift reconciliation) at
-- ₱0, flagged as staff consumption rather than a missing bottle.
alter type public.pos_payment_method add value if not exists 'Staff';
