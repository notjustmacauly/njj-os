-- POS profitability: one shared costing view + owner/partner reporting RPCs.
--
-- pos_line_pnl computes, per POS line item, its revenue (net of a proportional
-- share of the transaction discount), its unit cost and COGS, and its profit:
--   - juice: that batch's cogs_total / units_produced (per-can cost)
--   - cups:  cup + lid + juice(ml) + ice(g) at weighted-average lot cost
--   - water: WATER_BOTTLE weighted-average lot cost
--   - tickets / other: no COGS
-- The view is owner-less data (bypasses base RLS), so it is NOT granted to
-- anon/authenticated; only the SECURITY DEFINER RPCs below (owner/partner
-- gated) read it. Discount is allocated proportionally so each shift's summed
-- net_revenue equals the actual cash taken (sum of pos_transactions.total).

create or replace view public.pos_line_pnl as
with avg_costs as (
  select ingredient_code,
         coalesce(sum(total_cost) / nullif(sum(converted_qty), 0), 0) as avg_cost
    from public.ingredient_lots
   where deleted_at is null
   group by ingredient_code
),
cup_cost as (
  select s.size,
         coalesce(cc.avg_cost, 0)
       + coalesce(lc.avg_cost, 0)
       + s.juice_ml * coalesce(jc.avg_cost, 0)
       + coalesce(s.ice_g, 0) * coalesce(ic.avg_cost, 0) as cost
    from public.cup_specs s
    left join avg_costs cc on cc.ingredient_code = s.cup_code
    left join avg_costs lc on lc.ingredient_code = s.lid_code
    left join avg_costs jc on jc.ingredient_code = 'JUICE_DISP'
    left join avg_costs ic on ic.ingredient_code = s.ice_code
),
lines as (
  select
    i.id                       as item_id,
    t.shift_id,
    sh.external_id             as shift_external_id,
    sh.shift_date,
    sh.event_name,
    sh.event_id,
    t.id                       as transaction_id,
    t.transaction_at,
    t.payment_method::text     as payment_method,
    i.item_type::text          as item_type,
    i.sku_code,
    i.batch_id,
    b.external_id              as batch_external_id,
    i.ticket_type_code,
    i.label,
    i.qty,
    i.unit_price,
    i.subtotal                 as gross_revenue,
    case when coalesce(t.subtotal, 0) > 0
         then coalesce(t.discount, 0) * (i.subtotal / t.subtotal)
         else 0 end            as discount_alloc,
    case i.item_type
      when 'juice'  then coalesce(b.cogs_total / nullif(b.units_produced, 0), 0)
      when 'cup_sm' then coalesce((select cost from cup_cost where size = 'sm'), 0)
      when 'cup_lg' then coalesce((select cost from cup_cost where size = 'lg'), 0)
      when 'water'  then coalesce((select avg_cost from avg_costs where ingredient_code = 'WATER_BOTTLE'), 0)
      else 0
    end                        as unit_cost
  from public.pos_transaction_items i
  join public.pos_transactions t on t.id = i.transaction_id
  join public.pos_shifts sh      on sh.id = t.shift_id
  left join public.batches b     on b.id = i.batch_id
  where t.deleted_at is null and sh.deleted_at is null
)
select
  l.*,
  (l.gross_revenue - l.discount_alloc)                        as net_revenue,
  (l.qty * l.unit_cost)                                       as cogs,
  (l.gross_revenue - l.discount_alloc) - (l.qty * l.unit_cost) as profit
from lines l;

revoke all on public.pos_line_pnl from public, anon, authenticated;

-- ── Per-shift P&L (one row per product / batch line group) ──────────────
drop function if exists public.pos_shift_pnl(uuid);
create or replace function public.pos_shift_pnl(p_shift_id uuid)
returns table (
  line_group text, item_type text, sku_code text, batch_external_id text,
  qty bigint, gross_revenue numeric, discount numeric, net_revenue numeric,
  unit_cost numeric, cogs numeric, profit numeric, margin numeric
) language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if coalesce(current_user_role()::text, '') not in ('owner', 'partner') then
    raise exception 'only owner or partner can view POS profitability' using errcode = '42501';
  end if;
  return query
  select
    case l.item_type
      when 'juice'  then coalesce(l.sku_code, 'Juice') || ' · ' || coalesce(l.batch_external_id, '—')
      when 'cup_sm' then 'Small cup'
      when 'cup_lg' then 'Large cup'
      when 'water'  then 'Water'
      when 'ticket' then coalesce(l.label, 'Ticket')
      else coalesce(l.label, 'Other')
    end                                   as line_group,
    l.item_type, l.sku_code, l.batch_external_id,
    sum(l.qty)::bigint                    as qty,
    sum(l.gross_revenue)                  as gross_revenue,
    sum(l.discount_alloc)                 as discount,
    sum(l.net_revenue)                    as net_revenue,
    max(l.unit_cost)                      as unit_cost,
    sum(l.cogs)                           as cogs,
    sum(l.profit)                         as profit,
    case when sum(l.net_revenue) <> 0 then sum(l.profit) / sum(l.net_revenue) else null end as margin
  from public.pos_line_pnl l
  where l.shift_id = p_shift_id
  group by 1, l.item_type, l.sku_code, l.batch_external_id
  order by l.item_type, l.sku_code, l.batch_external_id;
end; $function$;
grant execute on function public.pos_shift_pnl(uuid) to authenticated;

-- ── Per-shift rollup list (powers the shifts table + cash-variance view) ──
drop function if exists public.pos_shift_list(date, date);
create or replace function public.pos_shift_list(p_from date, p_to date)
returns table (
  shift_id uuid, external_id text, shift_date date, event_name text, staff_name text,
  closed boolean, txn_count bigint,
  gross_revenue numeric, discount numeric, net_revenue numeric,
  cogs numeric, profit numeric, margin numeric,
  opening_cash numeric, closing_cash numeric, cash_sales numeric,
  expected_cash numeric, cash_variance numeric
) language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if coalesce(current_user_role()::text, '') not in ('owner', 'partner') then
    raise exception 'only owner or partner can view POS profitability' using errcode = '42501';
  end if;
  return query
  with agg as (
    select l.shift_id,
           count(distinct l.transaction_id)                               as txn_count,
           sum(l.gross_revenue)                                           as gross_revenue,
           sum(l.discount_alloc)                                          as discount,
           sum(l.net_revenue)                                             as net_revenue,
           sum(l.cogs)                                                    as cogs,
           sum(l.profit)                                                  as profit,
           sum(l.net_revenue) filter (where l.payment_method = 'Cash')    as cash_sales
      from public.pos_line_pnl l
     group by l.shift_id
  )
  select sh.id, sh.external_id, sh.shift_date, sh.event_name, sh.staff_name,
         sh.closed_at is not null                                         as closed,
         coalesce(a.txn_count, 0)                                         as txn_count,
         coalesce(a.gross_revenue, 0), coalesce(a.discount, 0), coalesce(a.net_revenue, 0),
         coalesce(a.cogs, 0), coalesce(a.profit, 0),
         case when coalesce(a.net_revenue, 0) <> 0 then a.profit / a.net_revenue else null end as margin,
         sh.opening_cash, sh.closing_cash, coalesce(a.cash_sales, 0)      as cash_sales,
         sh.opening_cash + coalesce(a.cash_sales, 0)                      as expected_cash,
         case when sh.closing_cash is not null
              then sh.closing_cash - (sh.opening_cash + coalesce(a.cash_sales, 0))
              else null end                                               as cash_variance
    from public.pos_shifts sh
    left join agg a on a.shift_id = sh.id
   where sh.deleted_at is null
     and sh.shift_date between p_from and p_to
   order by sh.shift_date desc, sh.opened_at desc;
end; $function$;
grant execute on function public.pos_shift_list(date, date) to authenticated;

-- ── Product / flavor / batch profitability over a range ─────────────────
drop function if exists public.pos_product_pnl(date, date);
create or replace function public.pos_product_pnl(p_from date, p_to date)
returns table (
  line_group text, item_type text, sku_code text, batch_external_id text,
  qty bigint, net_revenue numeric, cogs numeric, profit numeric, margin numeric, unit_cost numeric
) language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if coalesce(current_user_role()::text, '') not in ('owner', 'partner') then
    raise exception 'only owner or partner can view POS profitability' using errcode = '42501';
  end if;
  return query
  select
    case l.item_type
      when 'juice'  then coalesce(l.sku_code, 'Juice') || ' · ' || coalesce(l.batch_external_id, '—')
      when 'cup_sm' then 'Small cup'
      when 'cup_lg' then 'Large cup'
      when 'water'  then 'Water'
      when 'ticket' then coalesce(l.label, 'Ticket')
      else coalesce(l.label, 'Other')
    end                 as line_group,
    l.item_type, l.sku_code, l.batch_external_id,
    sum(l.qty)::bigint, sum(l.net_revenue), sum(l.cogs), sum(l.profit),
    case when sum(l.net_revenue) <> 0 then sum(l.profit) / sum(l.net_revenue) else null end,
    max(l.unit_cost)
  from public.pos_line_pnl l
  where l.shift_date between p_from and p_to
  group by 1, l.item_type, l.sku_code, l.batch_external_id
  order by sum(l.profit) desc;
end; $function$;
grant execute on function public.pos_product_pnl(date, date) to authenticated;

-- ── Payment-method mix over a range (incl. Staff freebies) ──────────────
drop function if exists public.pos_payment_pnl(date, date);
create or replace function public.pos_payment_pnl(p_from date, p_to date)
returns table (
  payment_method text, txn_count bigint, qty bigint,
  gross_revenue numeric, discount numeric, net_revenue numeric, cogs numeric
) language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if coalesce(current_user_role()::text, '') not in ('owner', 'partner') then
    raise exception 'only owner or partner can view POS profitability' using errcode = '42501';
  end if;
  return query
  select l.payment_method,
         count(distinct l.transaction_id)::bigint, sum(l.qty)::bigint,
         sum(l.gross_revenue), sum(l.discount_alloc), sum(l.net_revenue), sum(l.cogs)
  from public.pos_line_pnl l
  where l.shift_date between p_from and p_to
  group by l.payment_method
  order by sum(l.net_revenue) desc;
end; $function$;
grant execute on function public.pos_payment_pnl(date, date) to authenticated;

-- ── Per-event P&L (an event spans several shifts) ───────────────────────
drop function if exists public.pos_event_pnl(date, date);
create or replace function public.pos_event_pnl(p_from date, p_to date)
returns table (
  event_id uuid, event_name text, shift_count bigint, txn_count bigint,
  net_revenue numeric, cogs numeric, profit numeric, margin numeric,
  first_date date, last_date date
) language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if coalesce(current_user_role()::text, '') not in ('owner', 'partner') then
    raise exception 'only owner or partner can view POS profitability' using errcode = '42501';
  end if;
  return query
  select l.event_id, coalesce(l.event_name, '(ad-hoc)') as event_name,
         count(distinct l.shift_id)::bigint, count(distinct l.transaction_id)::bigint,
         sum(l.net_revenue), sum(l.cogs), sum(l.profit),
         case when sum(l.net_revenue) <> 0 then sum(l.profit) / sum(l.net_revenue) else null end,
         min(l.shift_date), max(l.shift_date)
  from public.pos_line_pnl l
  where l.shift_date between p_from and p_to
  group by l.event_id, l.event_name
  order by max(l.shift_date) desc, sum(l.profit) desc;
end; $function$;
grant execute on function public.pos_event_pnl(date, date) to authenticated;
