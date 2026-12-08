-- ============================================================
-- CEO Widget — Pending Payments & Reimbursements read helper
-- ============================================================
-- Additive. One self-gating (owner/partner) read helper for the new
-- "Pending Payments & Reimbursements" widget. No existing object is
-- modified. Mirrors the payments queue the web app shows at
-- /dashboard/finance/payments and /dashboard/finance/reimbursements:
-- outstanding = status in ('pending','approved'), split by type
-- ('general' = payments, 'reimbursement' = reimbursements). Payments
-- have no due date, so "age" is measured from purchase_date (fallback
-- created_at), Manila basis — the honest stand-in for ageing/overdue.
-- ============================================================

create or replace function public.ceo_pending_payments(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v jsonb;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if coalesce(current_user_role()::text, '') not in ('owner','partner') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;

  with q as (
    select
      p.external_id,
      p.type::text                                   as type,
      p.status::text                                 as status,
      p.amount::numeric                              as amount,
      coalesce(nullif(btrim(p.payee), ''),
               nullif(btrim(p.requested_by_name), ''),
               nullif(btrim(p.purpose), ''),
               'Payment')                            as label,
      coalesce(p.purchase_date, (p.created_at at time zone 'Asia/Manila')::date) as basis_date
    from public.payments p
    where p.deleted_at is null
      and p.type in ('general','reimbursement')
      and p.status in ('pending','approved')
  ),
  agg as (
    select
      coalesce(sum(amount), 0)                                            as total_outstanding,
      coalesce(sum(amount) filter (where status = 'pending'), 0)          as pending_total,
      coalesce(sum(amount) filter (where status = 'approved'), 0)         as approved_total,
      count(*)                                                            as cnt,
      -- payments (general)
      coalesce(sum(amount) filter (where type = 'general'), 0)            as pay_total,
      coalesce(sum(amount) filter (where type = 'general' and status='pending'), 0)  as pay_pending,
      coalesce(sum(amount) filter (where type = 'general' and status='approved'), 0) as pay_approved,
      count(*) filter (where type = 'general')                           as pay_cnt,
      -- reimbursements
      coalesce(sum(amount) filter (where type = 'reimbursement'), 0)      as rb_total,
      coalesce(sum(amount) filter (where type = 'reimbursement' and status='pending'), 0)  as rb_pending,
      coalesce(sum(amount) filter (where type = 'reimbursement' and status='approved'), 0) as rb_approved,
      count(*) filter (where type = 'reimbursement')                     as rb_cnt,
      max(v_today - basis_date)                                          as oldest_days
    from q
  ),
  top as (
    select jsonb_agg(x order by x_amount desc) as items
    from (
      select jsonb_build_object(
               'external_id', external_id,
               'type', type,
               'status', status,
               'label', label,
               'amount', amount,
               'age_days', greatest(0, v_today - basis_date)
             ) as x,
             amount as x_amount
      from q
      order by amount desc
      limit 6
    ) s
  )
  select jsonb_build_object(
    'total_outstanding', agg.total_outstanding,
    'pending_total',     agg.pending_total,
    'approved_total',    agg.approved_total,
    'count',             agg.cnt,
    'oldest_days',       agg.oldest_days,
    'payments', jsonb_build_object(
      'total', agg.pay_total, 'pending', agg.pay_pending, 'approved', agg.pay_approved, 'count', agg.pay_cnt),
    'reimbursements', jsonb_build_object(
      'total', agg.rb_total, 'pending', agg.rb_pending, 'approved', agg.rb_approved, 'count', agg.rb_cnt),
    'items', coalesce((select items from top), '[]'::jsonb)
  ) into v
  from agg;

  return v;
end; $$;
grant execute on function public.ceo_pending_payments(date, date) to authenticated;
revoke all on function public.ceo_pending_payments(date, date) from anon;
