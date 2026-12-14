-- Ice as a tracked, costed inventory item consumed per cup — same pattern as
-- cups/lids/dispenser-juice. Receiving ice (receive_supplies → ingredient_lots)
-- gives it a real per-gram cost; each cup sold relieves `ice_g` grams of it, and
-- that cost flows into cup COGS.
--
-- Ice grams per cup start at 0 so no fabricated cost appears until the owner
-- sets the real amount (editable in the new POS cup-recipe panel) and receives
-- ice stock.

-- 1. The ice inventory item. type 'packaging' groups it with cups/lids/water in
--    the Inventory + Receive screens (both list every active ingredient).
insert into public.ingredients (code, name, type, unit, cost_per_unit, is_active, notes)
values ('ICE', 'Ice', 'packaging', 'g', 0, true,
        'Ice used in juice cups. Received with cost; deducted per cup sold (grams per cup set in cup recipe).')
on conflict (code) do nothing;

-- 2. Cup recipe gains an ice ingredient + grams-per-cup.
alter table public.cup_specs add column if not exists ice_code text references public.ingredients(code);
alter table public.cup_specs add column if not exists ice_g numeric(10,2) not null default 0 check (ice_g >= 0);
update public.cup_specs set ice_code = 'ICE' where ice_code is null;

-- 3. POS cup deduction now also relieves ice (grams per cup). Mirrors the
--    cup/lid/juice relief; fail-safe so a sale is never blocked.
create or replace function public.pos_sync_cup_stock()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  v_old_sm int; v_new_sm int; v_d_sm int;
  v_old_lg int; v_new_lg int; v_d_lg int;
  v_sm record; v_lg record;
begin
  v_old_sm := case when tg_op = 'INSERT' then 0 else coalesce(old.cup_sm_qty, 0) end;
  if tg_op <> 'INSERT' and old.deleted_at is not null then v_old_sm := 0; end if;
  v_new_sm := coalesce(new.cup_sm_qty, 0);
  if new.deleted_at is not null then v_new_sm := 0; end if;
  v_d_sm := v_new_sm - v_old_sm;

  v_old_lg := case when tg_op = 'INSERT' then 0 else coalesce(old.cup_lg_qty, 0) end;
  if tg_op <> 'INSERT' and old.deleted_at is not null then v_old_lg := 0; end if;
  v_new_lg := coalesce(new.cup_lg_qty, 0);
  if new.deleted_at is not null then v_new_lg := 0; end if;
  v_d_lg := v_new_lg - v_old_lg;

  if v_d_sm <> 0 then
    select cup_code, lid_code, juice_ml, ice_code, ice_g into v_sm from public.cup_specs where size = 'sm';
    if found then
      perform public.apply_resale_stock_change(v_sm.cup_code, -v_d_sm);
      perform public.apply_resale_stock_change(v_sm.lid_code, -v_d_sm);
      if v_sm.juice_ml > 0 then
        perform public.apply_resale_stock_change('JUICE_DISP', -(v_d_sm * v_sm.juice_ml));
      end if;
      if v_sm.ice_code is not null and coalesce(v_sm.ice_g, 0) > 0 then
        perform public.apply_resale_stock_change(v_sm.ice_code, -(v_d_sm * v_sm.ice_g));
      end if;
    end if;
  end if;

  if v_d_lg <> 0 then
    select cup_code, lid_code, juice_ml, ice_code, ice_g into v_lg from public.cup_specs where size = 'lg';
    if found then
      perform public.apply_resale_stock_change(v_lg.cup_code, -v_d_lg);
      perform public.apply_resale_stock_change(v_lg.lid_code, -v_d_lg);
      if v_lg.juice_ml > 0 then
        perform public.apply_resale_stock_change('JUICE_DISP', -(v_d_lg * v_lg.juice_ml));
      end if;
      if v_lg.ice_code is not null and coalesce(v_lg.ice_g, 0) > 0 then
        perform public.apply_resale_stock_change(v_lg.ice_code, -(v_d_lg * v_lg.ice_g));
      end if;
    end if;
  end if;

  return null;
exception when others then return null;
end; $function$;

drop trigger if exists pos_sync_cup_stock_trg on public.pos_transactions;
create trigger pos_sync_cup_stock_trg
  after insert or update on public.pos_transactions
  for each row execute function public.pos_sync_cup_stock();

-- 4. Cup product report: add ice_cost alongside cup/lid/juice cost.
drop function if exists public.report_cup_products();
create or replace function public.report_cup_products()
returns table (
  month date, size text, units bigint, revenue numeric,
  cup_cost numeric, lid_cost numeric, juice_cost numeric, ice_cost numeric
) language sql stable security definer set search_path to 'public' as $function$
  with avg_costs as (
    select ingredient_code,
           coalesce(sum(total_cost) / nullif(sum(converted_qty), 0), 0) as avg_cost
      from public.ingredient_lots
     where deleted_at is null
     group by ingredient_code
  ),
  juice_avg as (
    select coalesce(sum(total_cost) / nullif(sum(converted_qty), 0), 0) as per_ml
      from public.ingredient_lots
     where ingredient_code = 'JUICE_DISP' and deleted_at is null
  ),
  sales as (
    select date_trunc('month', t.transaction_at)::date as month,
           case when i.item_type = 'cup_sm' then 'sm' else 'lg' end as size,
           sum(i.qty)::bigint as units,
           sum(i.subtotal) as revenue
      from public.pos_transaction_items i
      join public.pos_transactions t on t.id = i.transaction_id
     where t.deleted_at is null
       and i.item_type in ('cup_sm', 'cup_lg')
     group by 1, 2
  )
  select s.month, s.size, s.units, s.revenue,
         s.units * coalesce(ac.avg_cost, 0)                         as cup_cost,
         s.units * coalesce(al.avg_cost, 0)                         as lid_cost,
         s.units * sp.juice_ml * (select per_ml from juice_avg)     as juice_cost,
         s.units * coalesce(sp.ice_g, 0) * coalesce(ic.avg_cost, 0) as ice_cost
    from sales s
    join public.cup_specs sp on sp.size = s.size
    left join avg_costs ac on ac.ingredient_code = sp.cup_code
    left join avg_costs al on al.ingredient_code = sp.lid_code
    left join avg_costs ic on ic.ingredient_code = sp.ice_code
   order by s.month, s.size;
$function$;

revoke all on function public.report_cup_products() from public;
grant execute on function public.report_cup_products() to authenticated;
