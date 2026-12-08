-- ============================================================
-- CEO Dashboard Widget Suite — backend
-- ============================================================
-- Read-only iPhone (Scriptable) widgets for NotJustJuice (NJJ) and
-- NotJustFriends (NJF). Everything here is ADDITIVE:
--
--   * No existing finance RPC is modified. The widget HTTP endpoints
--     reuse report_monthly_profit(), report_monthly_cashflow(),
--     billing_summary(), report_monthly_breakdown() and
--     get_daily_briefing() unchanged, called with a short-lived JWT
--     minted for the token's owner — so every existing owner/partner
--     gate and RLS policy applies exactly as in the web app.
--
--   * This migration adds two tables (widget_tokens, unit_targets),
--     their management RPCs, and a handful of small SELF-GATING read
--     helpers for figures that had no existing function (units sold by
--     SKU, finished-can stock by SKU, total cash position, payables,
--     NJF collected revenue). The helpers re-check current_user_role()
--     so they are safe even if called directly.
--
-- pgcrypto (gen_random_bytes / digest) is enabled by migration 1.
-- All dates are Asia/Manila. Idempotent where practical.
-- ============================================================

-- ── 1. widget_tokens ─────────────────────────────────────────
-- One row per issued widget credential. We store ONLY the SHA-256 hash
-- of the token; the plaintext is shown once at creation and never again.
-- The phone keeps the plaintext in its Keychain; the server only ever
-- sees the hash. Revoke = stamp revoked_at.
create table if not exists public.widget_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  label         text not null default 'iPhone widget',
  token_hash    text not null unique,         -- encode(digest(token,'sha256'),'hex')
  token_prefix  text not null,                -- first 8 chars of plaintext, for display only
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
comment on table public.widget_tokens is
  'Opaque bearer credentials for the read-only CEO widget endpoints. Only the SHA-256 hash is stored.';

create index if not exists widget_tokens_user_idx on public.widget_tokens(user_id) where revoked_at is null;

alter table public.widget_tokens enable row level security;
-- Deny-by-default: no direct table access. All reads/writes go through the
-- SECURITY DEFINER RPCs below (dashboard) or the service role (endpoint lookup).
drop policy if exists widget_tokens_no_direct on public.widget_tokens;
create policy widget_tokens_no_direct on public.widget_tokens
  for all using (false) with check (false);

-- ── 2. unit_targets ──────────────────────────────────────────
-- Monthly targets per business unit. Nothing like this existed before.
-- month is normalised to the first day of the month (Manila).
create table if not exists public.unit_targets (
  unit                 text not null check (unit in ('company','njj','njf','csm','tbm')),
  month                date not null,
  revenue_target       numeric(12,2),
  gross_profit_target  numeric(12,2),
  units_target         integer,              -- juice cans (NJJ)
  updated_by_user_id   uuid,
  updated_at           timestamptz not null default now(),
  primary key (unit, month)
);
comment on table public.unit_targets is
  'Monthly revenue / gross-profit / unit targets per business unit, set by owner/partner.';

alter table public.unit_targets enable row level security;
drop policy if exists unit_targets_no_direct on public.unit_targets;
create policy unit_targets_no_direct on public.unit_targets
  for all using (false) with check (false);

-- ── 3. Token management RPCs (dashboard, logged-in user) ─────
-- Create a token: returns the PLAINTEXT exactly once. Owner/partner only.
create or replace function public.create_widget_token(p_label text default 'iPhone widget')
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid   uuid := auth.uid();
  v_role  text := current_user_role()::text;
  v_token text;
begin
  if v_uid is null or coalesce(v_role,'') not in ('owner','partner') then
    raise exception 'only owner/partner may create widget tokens' using errcode = '42501';
  end if;
  v_token := 'njw_' || encode(gen_random_bytes(24), 'hex');   -- njw_ + 48 hex chars
  insert into public.widget_tokens (user_id, label, token_hash, token_prefix)
  values (
    v_uid,
    coalesce(nullif(btrim(p_label), ''), 'iPhone widget'),
    encode(digest(v_token, 'sha256'), 'hex'),
    left(v_token, 12)
  );
  return v_token;   -- shown once; only the hash is persisted
end; $$;
grant execute on function public.create_widget_token(text) to authenticated;

-- List my own tokens (no plaintext, no hash — display metadata only).
create or replace function public.list_widget_tokens()
returns table(id uuid, label text, token_prefix text, created_at timestamptz,
              last_used_at timestamptz, revoked boolean)
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  return query
    select t.id, t.label, t.token_prefix, t.created_at, t.last_used_at, (t.revoked_at is not null)
    from public.widget_tokens t
    where t.user_id = v_uid
    order by t.created_at desc;
end; $$;
grant execute on function public.list_widget_tokens() to authenticated;

-- Revoke one of my tokens.
create or replace function public.revoke_widget_token(p_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  update public.widget_tokens
     set revoked_at = now()
   where id = p_id and user_id = v_uid and revoked_at is null;
end; $$;
grant execute on function public.revoke_widget_token(uuid) to authenticated;

-- Endpoint-side resolver: service role calls this with the SHA-256 hash of the
-- presented bearer token. Returns the owning user + role and stamps last_used_at.
-- SECURITY DEFINER so it can read widget_tokens despite deny-all RLS; it takes a
-- hash (not the plaintext) and never exposes the token.
create or replace function public.widget_token_identity(p_token_hash text)
returns table(user_id uuid, role text)
language plpgsql
security definer
set search_path to 'public'
as $$
declare v_uid uuid;
begin
  select t.user_id into v_uid
  from public.widget_tokens t
  where t.token_hash = p_token_hash and t.revoked_at is null
  limit 1;

  if v_uid is null then return; end if;

  update public.widget_tokens set last_used_at = now() where token_hash = p_token_hash;

  return query
    select v_uid, (select ur.role::text from public.user_roles ur where ur.user_id = v_uid);
end; $$;
-- Only the service role should call this (the endpoint). Lock out anon/authenticated,
-- and grant explicitly to service_role (the endpoint's admin client).
revoke all on function public.widget_token_identity(text) from public, anon, authenticated;
grant execute on function public.widget_token_identity(text) to service_role;

-- ── 4. Target management RPCs (owner/partner) ────────────────
create or replace function public.set_unit_target(
  p_unit text, p_month date,
  p_revenue numeric default null,
  p_gross_profit numeric default null,
  p_units integer default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_role text := current_user_role()::text;
  v_m    date := date_trunc('month', p_month)::date;
begin
  if coalesce(v_role,'') not in ('owner','partner') then
    raise exception 'only owner/partner may set targets' using errcode = '42501';
  end if;
  insert into public.unit_targets (unit, month, revenue_target, gross_profit_target, units_target, updated_by_user_id, updated_at)
  values (p_unit, v_m, p_revenue, p_gross_profit, p_units, v_uid, now())
  on conflict (unit, month) do update
    set revenue_target      = excluded.revenue_target,
        gross_profit_target = excluded.gross_profit_target,
        units_target        = excluded.units_target,
        updated_by_user_id  = excluded.updated_by_user_id,
        updated_at          = now();
end; $$;
grant execute on function public.set_unit_target(text, date, numeric, numeric, integer) to authenticated;

create or replace function public.get_unit_targets(p_month date default null)
returns table(unit text, month date, revenue_target numeric, gross_profit_target numeric,
              units_target integer, updated_at timestamptz)
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_role text := current_user_role()::text;
  v_m    date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Manila')::date))::date;
begin
  if coalesce(v_role,'') not in ('owner','partner') then
    raise exception 'only owner/partner may read targets' using errcode = '42501';
  end if;
  return query
    select t.unit, t.month, t.revenue_target, t.gross_profit_target, t.units_target, t.updated_at
    from public.unit_targets t
    where t.month = v_m
    order by t.unit;
end; $$;
grant execute on function public.get_unit_targets(date) to authenticated;

-- ── 5. Additive read helpers (self-gating owner/partner) ─────
-- Figures that had no existing RPC. Each re-checks role so it is safe to
-- expose to the authenticated role and call directly via the user JWT.

-- Finished juice cans SOLD in a date range, per SKU — aligned with the profit
-- report (B2B Delivered/Received counts; POS juice counts). Date basis:
-- delivery_date (fallback order_date) for orders, transaction_at for POS.
create or replace function public.ceo_units_sold(p_from date, p_to date)
returns table(sku_code text, cans_orders bigint, cans_pos bigint, cans_total bigint)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if coalesce(current_user_role()::text,'') not in ('owner','partner') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  return query
  select s.code,
         coalesce(o.q, 0)::bigint,
         coalesce(p.q, 0)::bigint,
         (coalesce(o.q, 0) + coalesce(p.q, 0))::bigint
  from public.skus s
  left join (
    select oi.sku_code, sum(oi.qty) as q
    from public.order_items oi
    join public.orders ord on ord.id = oi.order_id and ord.deleted_at is null
    where ord.fulfillment_status in ('Delivered','Received')
      and coalesce(ord.delivery_date, ord.order_date) between p_from and p_to
    group by oi.sku_code
  ) o on o.sku_code = s.code
  left join (
    select pi.sku_code, sum(pi.qty) as q
    from public.pos_transaction_items pi
    join public.pos_transactions t on t.id = pi.transaction_id and t.deleted_at is null
    where pi.item_type = 'juice'
      and (t.transaction_at at time zone 'Asia/Manila')::date between p_from and p_to
    group by pi.sku_code
  ) p on p.sku_code = s.code
  where s.code in ('PCL','ACG','WPM')
  order by s.code;
end; $$;
grant execute on function public.ceo_units_sold(date, date) to authenticated;

-- Finished-can stock on hand, per SKU (from the inventory_summary view).
create or replace function public.ceo_juice_stock()
returns table(sku_code text, remaining bigint)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if coalesce(current_user_role()::text,'') not in ('owner','partner') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  return query
  select iv.sku_code, sum(iv.remaining)::bigint
  from public.inventory_summary iv
  group by iv.sku_code
  order by iv.sku_code;
end; $$;
grant execute on function public.ceo_juice_stock() to authenticated;

-- Total cash position across active accounts (+ per-account breakdown).
create or replace function public.ceo_cash_position()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare v jsonb;
begin
  if coalesce(current_user_role()::text,'') not in ('owner','partner') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'total', coalesce(sum(current_balance) filter (where is_active), 0),
    'accounts', coalesce(jsonb_agg(
        jsonb_build_object('code', code, 'name', name, 'balance', current_balance)
        order by current_balance desc) filter (where is_active), '[]'::jsonb),
    'as_of', max(last_activity_at)
  ) into v
  from public.account_balances;
  return v;
end; $$;
grant execute on function public.ceo_cash_position() to authenticated;

-- Accounts payable from the payments queue (no due date exists → no overdue).
create or replace function public.ceo_payables()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare v jsonb;
begin
  if coalesce(current_user_role()::text,'') not in ('owner','partner') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'outstanding', coalesce(sum(amount) filter (where status in ('pending','approved')), 0),
    'pending',     coalesce(sum(amount) filter (where status = 'pending'), 0),
    'approved',    coalesce(sum(amount) filter (where status = 'approved'), 0),
    'count',       count(*) filter (where status in ('pending','approved'))
  ) into v
  from public.payments
  where deleted_at is null and type in ('general','reimbursement');
  return v;
end; $$;
grant execute on function public.ceo_payables() to authenticated;

-- Company money flow in a date range (COLLECTED cash view): ledger in/out with
-- internal transfers excluded, Manila date basis — the same definition as the
-- owner's daily Pulse. Returns headline + the finance-landing source buckets so
-- a widget can show where the money came from.
create or replace function public.ceo_money_flow(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare v jsonb;
begin
  if coalesce(current_user_role()::text,'') not in ('owner','partner') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  with le as (
    select direction, amount, ref_type
    from public.ledger_entries
    where ref_type <> 'transfer'
      and (occurred_at at time zone 'Asia/Manila')::date between p_from and p_to
  )
  select jsonb_build_object(
    'revenue_in',   coalesce(sum(amount) filter (where direction = 'in'), 0),
    'expenses_out', coalesce(sum(amount) filter (where direction = 'out'), 0),
    'net',          coalesce(sum(amount) filter (where direction = 'in'), 0)
                    - coalesce(sum(amount) filter (where direction = 'out'), 0),
    'by_source', jsonb_build_object(
      'b2b',        coalesce(sum(amount) filter (where direction='in' and ref_type in ('order','bill','receivable')), 0),
      'pos',        coalesce(sum(amount) filter (where direction='in' and ref_type = 'pos_shift'), 0),
      'standalone', coalesce(sum(amount) filter (where direction='in' and ref_type = 'revenue'), 0),
      'other',      coalesce(sum(amount) filter (where direction='in' and ref_type not in ('order','bill','receivable','pos_shift','revenue')), 0)
    )
  ) into v from le;
  return v;
end; $$;
grant execute on function public.ceo_money_flow(date, date) to authenticated;

-- NJF collected revenue in a range (manually-logged revenue_entries only:
-- category 'njf' = weekly, 'event' = big hosted events). NOT online passes/POS.
create or replace function public.ceo_njf_revenue(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare v jsonb;
begin
  if coalesce(current_user_role()::text,'') not in ('owner','partner') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'revenue',    coalesce(sum(amount), 0),
    'njf_weekly', coalesce(sum(amount) filter (where category::text = 'njf'), 0),
    'events',     coalesce(sum(amount) filter (where category::text = 'event'), 0),
    'count',      count(*)
  ) into v
  from public.revenue_entries
  where deleted_at is null and voided_at is null
    and category::text in ('njf','event')
    and revenue_date between p_from and p_to;
  return v;
end; $$;
grant execute on function public.ceo_njf_revenue(date, date) to authenticated;
