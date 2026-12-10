-- Phase 1 of the POS shift check-and-balance: record the physical product
-- loaded to the booth at open and counted remaining at close, so we can
-- reconcile "what physically left the booth" against "what the POS recorded
-- as sold" — per juice flavor (sealed cans) and for water bottles.
--
-- Cups are poured from a separate dispenser (not the sealed cans), so they are
-- NOT part of the can reconciliation. Water sold free to staff (payment method
-- 'Staff') still counts as sold, so staff drinks show as accounted-for.

create table if not exists public.pos_shift_stock (
  id          uuid primary key default gen_random_uuid(),
  shift_id    uuid not null references public.pos_shifts(id) on delete cascade,
  sku_code    text not null,              -- PCL / ACG / WPM / WATER
  batch_id    uuid,                        -- juice batch (null for water)
  loaded_qty  integer not null default 0 check (loaded_qty >= 0),
  closing_qty integer check (closing_qty is null or closing_qty >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists pos_shift_stock_shift_idx on public.pos_shift_stock (shift_id);
-- One line per (shift, sku, batch). Treat null batch (water) as a fixed key.
create unique index if not exists pos_shift_stock_unique_idx
  on public.pos_shift_stock (shift_id, sku_code, coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.pos_shift_stock enable row level security;

-- Reads for anyone on the POS floor; writes happen only through the SECURITY
-- DEFINER shift RPCs below (no insert/update policy = client cannot write).
drop policy if exists pos_shift_stock_select on public.pos_shift_stock;
create policy pos_shift_stock_select on public.pos_shift_stock
  for select to authenticated
  using (current_user_role()::text in ('owner','partner','manager','staff','production'));

-- ─────────────────────────────────────────────────────────────────────────
-- open_pos_shift: add p_stock (array of {sku_code, batch_id, loaded_qty}) that
-- records what was loaded to the booth. Everything else is unchanged.
drop function if exists public.open_pos_shift(text, date, numeric, text, uuid, uuid, uuid, text);

create or replace function public.open_pos_shift(
  p_event_name text,
  p_shift_date date default current_date,
  p_opening_cash numeric default 0,
  p_staff_name text default null,
  p_default_batch_pcl uuid default null,
  p_default_batch_acg uuid default null,
  p_default_batch_wpm uuid default null,
  p_notes text default null,
  p_stock jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_shift_id uuid;
begin
  if coalesce(current_user_role()::text, '') not in ('owner','partner','manager','staff','production') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.pos_shifts
    where staff_user_id = auth.uid() and closed_at is null and deleted_at is null
  ) then
    raise exception 'you already have an open shift' using errcode = '22023';
  end if;

  insert into public.pos_shifts (
    event_name, shift_date, opening_cash, staff_name, staff_user_id,
    default_batch_pcl, default_batch_acg, default_batch_wpm, notes
  ) values (
    p_event_name, p_shift_date, coalesce(p_opening_cash, 0),
    p_staff_name, auth.uid(),
    p_default_batch_pcl, p_default_batch_acg, p_default_batch_wpm, p_notes
  ) returning id into v_shift_id;

  if p_stock is not null then
    insert into public.pos_shift_stock (shift_id, sku_code, batch_id, loaded_qty)
    select
      v_shift_id,
      upper(btrim(x->>'sku_code')),
      nullif(x->>'batch_id', '')::uuid,
      greatest(coalesce((x->>'loaded_qty')::int, 0), 0)
    from jsonb_array_elements(p_stock) as x
    where nullif(btrim(x->>'sku_code'), '') is not null
    on conflict (shift_id, sku_code, coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid))
      do update set loaded_qty = excluded.loaded_qty, updated_at = now();
  end if;

  return v_shift_id;
end; $function$;

grant execute on function public.open_pos_shift(text, date, numeric, text, uuid, uuid, uuid, text, jsonb) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- close_pos_shift: add p_stock (array of {id, closing_qty}) that records the
-- counted-remaining per stock line before finalizing via the existing core.
drop function if exists public.close_pos_shift(uuid, numeric, text);

create or replace function public.close_pos_shift(
  p_shift_id uuid,
  p_closing_cash numeric,
  p_notes text default null,
  p_stock jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_owner uuid;
begin
  if coalesce(current_user_role()::text, '') not in ('owner','partner','manager','staff','production') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  select staff_user_id into v_owner from public.pos_shifts where id = p_shift_id;
  if not found then raise exception 'shift not found' using errcode = '23503'; end if;
  if current_user_role() in ('staff','production') and v_owner <> auth.uid() then
    raise exception 'cannot close another user''s shift' using errcode = '42501';
  end if;

  if p_stock is not null then
    update public.pos_shift_stock s
       set closing_qty = greatest(coalesce((x->>'closing_qty')::int, 0), 0),
           updated_at = now()
    from jsonb_array_elements(p_stock) as x
    where s.id = (x->>'id')::uuid and s.shift_id = p_shift_id;
  end if;

  return public._close_pos_shift_core(p_shift_id, p_closing_cash, p_notes, null);
end; $function$;

grant execute on function public.close_pos_shift(uuid, numeric, text, jsonb) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- Reconciliation: for a shift, per sku_code, return loaded vs counted-remaining
-- ("gone") against what the POS recorded as sold, plus free staff water.
create or replace function public.pos_shift_reconciliation(p_shift_id uuid)
returns table (
  sku_code   text,
  loaded     integer,
  closing    integer,
  gone       integer,
  pos_sold   integer,
  staff_free integer,
  variance   integer
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with stock as (
    select sku_code,
           sum(loaded_qty)::int as loaded,
           case when bool_or(closing_qty is not null)
                then sum(coalesce(closing_qty, 0))::int else null end as closing
    from public.pos_shift_stock
    where shift_id = p_shift_id
    group by sku_code
  ),
  sold as (
    select
      coalesce(sum(pcl_qty), 0)::int   as pcl,
      coalesce(sum(acg_qty), 0)::int   as acg,
      coalesce(sum(wpm_qty), 0)::int   as wpm,
      coalesce(sum(water_qty), 0)::int as water,
      coalesce(sum(water_qty) filter (where payment_method = 'Staff'), 0)::int as water_staff
    from public.pos_transactions
    where shift_id = p_shift_id and deleted_at is null
  )
  select
    st.sku_code,
    coalesce(st.loaded, 0) as loaded,
    st.closing,
    (coalesce(st.loaded, 0) - coalesce(st.closing, 0)) as gone,
    (case st.sku_code
       when 'PCL' then so.pcl
       when 'ACG' then so.acg
       when 'WPM' then so.wpm
       when 'WATER' then so.water
       else 0 end) as pos_sold,
    (case st.sku_code when 'WATER' then so.water_staff else 0 end) as staff_free,
    ((coalesce(st.loaded, 0) - coalesce(st.closing, 0)) -
     (case st.sku_code
        when 'PCL' then so.pcl
        when 'ACG' then so.acg
        when 'WPM' then so.wpm
        when 'WATER' then so.water
        else 0 end)) as variance
  from stock st cross join sold so
  order by case st.sku_code when 'PCL' then 1 when 'ACG' then 2 when 'WPM' then 3 when 'WATER' then 4 else 5 end;
$function$;

grant execute on function public.pos_shift_reconciliation(uuid) to authenticated;
