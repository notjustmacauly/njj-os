-- Phase 2 of the POS check-and-balance: pre-set an EVENT with the expected
-- load-out (cans per flavor/batch + water) at packing time. At shift open the
-- opener picks the event, the counts are prefilled, and they verify/correct —
-- separation of duties (packer declares, opener checks) + an open-time
-- discrepancy flag (packed vs verified).

create table if not exists public.pos_events (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null,
  event_date          date,
  status              text not null default 'planned',   -- planned | opened | done | cancelled
  notes               text,
  created_by_user_id  uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz
);

create table if not exists public.pos_event_lines (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.pos_events(id) on delete cascade,
  sku_code     text not null,              -- PCL / ACG / WPM / WATER
  batch_id     uuid,                        -- juice batch (null for water)
  expected_qty integer not null default 0 check (expected_qty >= 0),
  created_at   timestamptz not null default now()
);
create index if not exists pos_event_lines_event_idx on public.pos_event_lines (event_id);

-- Link a shift to the event it was opened from, and remember the packed count
-- per stock line (loaded_qty = what the opener actually verified/counted).
alter table public.pos_shifts     add column if not exists event_id uuid references public.pos_events(id);
alter table public.pos_shift_stock add column if not exists expected_qty integer;

alter table public.pos_events enable row level security;
alter table public.pos_event_lines enable row level security;

drop policy if exists pos_events_select on public.pos_events;
create policy pos_events_select on public.pos_events
  for select to authenticated
  using (current_user_role()::text in ('owner','partner','manager','staff','production'));

drop policy if exists pos_event_lines_select on public.pos_event_lines;
create policy pos_event_lines_select on public.pos_event_lines
  for select to authenticated
  using (current_user_role()::text in ('owner','partner','manager','staff','production'));

-- ─────────────────────────────────────────────────────────────────────────
-- save_pos_event: create/update an event and replace its expected lines.
create or replace function public.save_pos_event(
  p_id uuid default null,
  p_name text default null,
  p_event_date date default null,
  p_notes text default null,
  p_lines jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_id uuid;
begin
  if coalesce(current_user_role()::text, '') not in ('owner','partner','manager') then
    raise exception 'insufficient privileges to manage events' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then
    raise exception 'event name is required' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.pos_events (name, event_date, notes, created_by_user_id)
    values (btrim(p_name), p_event_date, nullif(btrim(coalesce(p_notes, '')), ''), auth.uid())
    returning id into v_id;
  else
    update public.pos_events
       set name = btrim(p_name),
           event_date = p_event_date,
           notes = nullif(btrim(coalesce(p_notes, '')), ''),
           updated_at = now()
     where id = p_id and deleted_at is null;
    v_id := p_id;
  end if;

  delete from public.pos_event_lines where event_id = v_id;
  if p_lines is not null then
    insert into public.pos_event_lines (event_id, sku_code, batch_id, expected_qty)
    select
      v_id,
      upper(btrim(x->>'sku_code')),
      nullif(x->>'batch_id', '')::uuid,
      greatest(coalesce((x->>'expected_qty')::int, 0), 0)
    from jsonb_array_elements(p_lines) as x
    where nullif(btrim(x->>'sku_code'), '') is not null
      and greatest(coalesce((x->>'expected_qty')::int, 0), 0) > 0;
  end if;

  return v_id;
end; $function$;

grant execute on function public.save_pos_event(uuid, text, date, text, jsonb) to authenticated;

-- set_pos_event_status: cancel / mark done / reopen planning.
create or replace function public.set_pos_event_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if coalesce(current_user_role()::text, '') not in ('owner','partner','manager') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  if p_status not in ('planned','opened','done','cancelled') then
    raise exception 'invalid status' using errcode = '22023';
  end if;
  update public.pos_events set status = p_status, updated_at = now()
   where id = p_id and deleted_at is null;
end; $function$;

grant execute on function public.set_pos_event_status(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- open_pos_shift: accept p_event_id (link + mark the event opened) and store
-- the packed expected_qty per stock line alongside the verified loaded_qty.
drop function if exists public.open_pos_shift(text, date, numeric, text, uuid, uuid, uuid, text, jsonb);

create or replace function public.open_pos_shift(
  p_event_name text,
  p_shift_date date default current_date,
  p_opening_cash numeric default 0,
  p_staff_name text default null,
  p_default_batch_pcl uuid default null,
  p_default_batch_acg uuid default null,
  p_default_batch_wpm uuid default null,
  p_notes text default null,
  p_stock jsonb default null,
  p_event_id uuid default null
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
    default_batch_pcl, default_batch_acg, default_batch_wpm, notes, event_id
  ) values (
    p_event_name, p_shift_date, coalesce(p_opening_cash, 0),
    p_staff_name, auth.uid(),
    p_default_batch_pcl, p_default_batch_acg, p_default_batch_wpm, p_notes, p_event_id
  ) returning id into v_shift_id;

  if p_stock is not null then
    insert into public.pos_shift_stock (shift_id, sku_code, batch_id, loaded_qty, expected_qty)
    select
      v_shift_id,
      upper(btrim(x->>'sku_code')),
      nullif(x->>'batch_id', '')::uuid,
      greatest(coalesce((x->>'loaded_qty')::int, 0), 0),
      nullif(x->>'expected_qty', '')::int
    from jsonb_array_elements(p_stock) as x
    where nullif(btrim(x->>'sku_code'), '') is not null
    on conflict (shift_id, sku_code, coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid))
      do update set loaded_qty = excluded.loaded_qty, expected_qty = excluded.expected_qty, updated_at = now();
  end if;

  if p_event_id is not null then
    update public.pos_events set status = 'opened', updated_at = now()
     where id = p_event_id and deleted_at is null;
  end if;

  return v_shift_id;
end; $function$;

grant execute on function public.open_pos_shift(text, date, numeric, text, uuid, uuid, uuid, text, jsonb, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────
-- Reconciliation gains "expected" (what was packed) alongside loaded/closing.
drop function if exists public.pos_shift_reconciliation(uuid);
create or replace function public.pos_shift_reconciliation(p_shift_id uuid)
returns table (
  sku_code   text,
  expected   integer,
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
           case when bool_or(expected_qty is not null)
                then sum(coalesce(expected_qty, 0))::int else null end as expected,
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
    st.expected,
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
