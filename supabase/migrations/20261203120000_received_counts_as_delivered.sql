-- "Received" = a delivery the partner has confirmed/signed for (accept_delivery).
-- It is the step after/alongside "Delivered" and must be treated the same by
-- the billing + financial flow. Two gaps fixed here:
--
--   1. auto_create_receivable_on_delivery only fired on 'Delivered', so an order
--      a partner signed for via the receipt link BEFORE it was marked Delivered
--      (accept_delivery jumps straight to 'Received') never got a receivable and
--      was invisible to billing. Now it fires on 'Delivered' OR 'Received'.
--      (Idempotent: never creates a second receivable for an order.)
--
--   2. report_monthly_profit counted only 'Delivered' orders as sold, so
--      'Received' orders (real completed sales) were missing from revenue + COGS.
--      Now both 'Delivered' and 'Received' count.
--
-- No backfill needed: every current Delivered/Received order already has a
-- receivable (the Received ones passed through Delivered first).

-- 1) Receivable auto-creation: Delivered OR Received ------------------------
create or replace function public.auto_create_receivable_on_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_id uuid;
begin
  if old.fulfillment_status is distinct from new.fulfillment_status
     and new.fulfillment_status in ('Delivered', 'Received')
     and new.channel = 'B2B'
     and new.partner_id is not null
  then
    select id into v_existing_id from public.receivables where order_id = new.id;
    if v_existing_id is null then
      insert into public.receivables (order_id, partner_id, amount, status)
        values (new.id, new.partner_id, new.total, 'pending');
    end if;
  end if;
  return new;
end; $$;

-- 2) Monthly profit: Received counts as sold --------------------------------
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
    select coalesce(o.delivery_date, o.order_date) as sdate, oi.qty, oi.unit_price, oi.batch_id
    from public.order_items oi
    join public.orders o on o.id = oi.order_id and o.deleted_at is null
    where o.fulfillment_status in ('Delivered','Received') and oi.batch_id is not null
    union all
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
