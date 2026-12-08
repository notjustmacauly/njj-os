-- Phone-login shop-floor role. Restricted like `marketing` — NOT in ALL_ROLES
-- or TRACKER_ROLES; whitelisted only on Time-in, Register (POS), My Payroll
-- (payslips) and My Profile. Enum value must be added in its own transaction
-- before anything casts to it (see the access migration).
alter type public.app_role add value if not exists 'production';
