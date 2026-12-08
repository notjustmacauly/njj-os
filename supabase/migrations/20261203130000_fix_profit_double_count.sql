-- Fix a long-standing double-count in report_monthly_profit.
--
-- deliver_order writes batch allocation rows AND stamps order_items.batch_id
-- with the primary batch. The profit report's "sold" CTE unioned BOTH the
-- order_items (where batch_id is not null) and the allocation rows, so almost
-- every B2B sale was counted twice in revenue AND COGS.
--
-- Fix: allocations are the source of truth. Count order_items.batch_id ONLY for
-- legacy items that have no allocation rows; count allocation rows otherwise.
-- No underlying data changes — this only corrects what the report sums.
create or replace function public.report_monthly_profit()
 returns table(month date, revenue numeric, cogs numeric, gross_profit numeric, opex numeric, operating_profit numeric)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if coalesce(current_user_role()::text, '') not in ('owner','partner') then
    raise exception 'insufficient privileges to view financial reports' using errcode = '42501';
  end if;

  return query
  with sold as (
    -- Legacy items: a batch_id but no allocation rows.
    select coalesce(o.delivery_date, o.order_date) as sdate, oi.qty, oi.unit_price, oi.batch_id
    from public.order_items oi
    join public.orders o on o.id = oi.order_id and o.deleted_at is null
    where o.fulfillment_status in ('Delivered','Received')
      and oi.batch_id is not null
      and not exists (select 1 from public.order_item_batch_allocations a where a.order_item_id = oi.id)
    union all
    -- Allocation rows: the source of truth when present.
    select coalesce(o.delivery_date, o.order_date), a.qty, oi.unit_price, a.batch_id
    from public.order_item_batch_allocations a
    join public.order_items oi on oi.id = a.order_item_id
    join public.orders o on o.id = oi.order_id and o.deleted_at is null
    where o.fulfillment_status in ('Delivered','Received')
    union all
    select pi.created_at::date, pi.qty, pi.unit_price, pi.batch_id
    from public.pos_transaction_items pi
    where pi.item_type = 'juice' and pi.batch_id is not null
  ),
  gp as (
    select date_trunc('month', s.sdate)::date as m,
           sum(s.qty * s.unit_price) as rev,
           sum(s.qty * (b.cogs_total / nullif(b.units_produced, 0))) as cogs
    from sold s
    join public.batches b on b.id = s.batch_id
    group by 1
  ),
  ex as (
    select date_trunc('month', le.occurred_at)::date as m,
           coalesce(sum(le.amount) filter (where le.direction = 'out' and le.ref_type in ('expense','payment')), 0) as opex
    from public.ledger_entries le
    left join public.expenses e   on le.ref_type = 'expense' and e.id  = le.ref_id
    left join public.payments pay on le.ref_type = 'payment' and pay.id = le.ref_id
    where (le.ref_type <> 'expense' or e.voided_at is null)
      and (le.ref_type <> 'payment' or pay.cancelled_at is null)
    group by 1
  )
  select coalesce(gp.m, ex.m) as month,
         coalesce(gp.rev, 0)::numeric as revenue,
         coalesce(gp.cogs, 0)::numeric as cogs,
         (coalesce(gp.rev, 0) - coalesce(gp.cogs, 0))::numeric as gross_profit,
         coalesce(ex.opex, 0)::numeric as opex,
         ((coalesce(gp.rev, 0) - coalesce(gp.cogs, 0)) - coalesce(ex.opex, 0))::numeric as operating_profit
  from gp
  full join ex on gp.m = ex.m
  order by 1;
end; $function$;
