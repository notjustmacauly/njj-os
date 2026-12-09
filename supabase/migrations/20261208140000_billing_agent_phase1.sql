-- ============================================================
-- Billing agent — Phase 1: period bill generation + Statement of Account
--
-- Business billing calendar (semi-monthly):
--   * Run on the 15th  -> bills deliveries RECEIVED 29th (prev month) .. 12th
--   * Run on the 30th  -> bills deliveries RECEIVED 13th .. 28th
-- One bill per partner (a partner is the billable location). Terms: Net 15.
-- A draft is created for the owner to review/approve; nothing is sent here.
--
-- This migration adds:
--   1. bills.source ('manual' | 'agent'), period_start, period_end
--      - lets the UI flag agent-drafted bills and record the window billed.
--   2. generate_period_bills(bill_date, commit)
--      - commit=false (default): PREVIEW only, writes nothing, returns what
--        would be billed grouped by partner (+ each partner's prior balance).
--      - commit=true: creates/updates a DRAFT bill per partner, attaches the
--        in-window pending receivables, idempotent per (partner, period).
--   3. get_statement_of_account(partner_id)
--      - a partner's unpaid/partially-paid issued bills, aged by Net-15.
-- ============================================================

-- 1) bills: source + period columns ---------------------------------------
alter table public.bills add column if not exists source       text not null default 'manual';
alter table public.bills add column if not exists period_start date;
alter table public.bills add column if not exists period_end   date;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'bills_source_chk'
  ) then
    alter table public.bills
      add constraint bills_source_chk check (source in ('manual','agent'));
  end if;
end$$;

comment on column public.bills.source is
  'Who drafted the bill: ''manual'' (a person) or ''agent'' (generate_period_bills). UI badges agent bills.';
comment on column public.bills.period_start is 'First delivery date covered by this bill (billing window start).';
comment on column public.bills.period_end   is 'Last delivery date covered by this bill (billing window end).';

-- 2) generate_period_bills -------------------------------------------------
create or replace function public.generate_period_bills(
  p_bill_date date    default (now() at time zone 'Asia/Manila')::date,
  p_commit    boolean default false
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_day      int;
  v_mfirst   date;
  v_pstart   date;
  v_pend     date;
  v_due      date;
  v_terms    text := 'Net 15';
  r_partner  record;
  v_bill_id  uuid;
  v_ext      text;
  v_partners jsonb := '[]'::jsonb;
begin
  if current_user_role() not in ('owner','partner') then
    raise exception 'only owner or partner can generate bills' using errcode = '42501';
  end if;

  -- Window from the run date. Day <= 20 is treated as the 15th cycle
  -- (29th prev month .. 12th); otherwise the 30th cycle (13th .. 28th).
  -- NOTE: when the previous month is February (28 days) the 29th rolls to
  -- Mar 1, so Feb 13-28 + Mar 1-12 stay continuous with no gap/overlap.
  v_day    := extract(day from p_bill_date)::int;
  v_mfirst := date_trunc('month', p_bill_date)::date;
  if v_day <= 20 then
    v_pstart := (v_mfirst - interval '1 month')::date + 28;  -- 29th of prev month
    v_pend   := v_mfirst + 11;                               -- 12th of this month
  else
    v_pstart := v_mfirst + 12;                               -- 13th
    v_pend   := v_mfirst + 27;                               -- 28th
  end if;
  v_due := p_bill_date + 15;

  -- Candidate pending receivables whose delivery falls in the window.
  -- (Receivables only exist for Delivered/Received B2B orders.)
  drop table if exists tmp_cand;
  create temporary table tmp_cand on commit drop as
  select r.id as receivable_id, r.partner_id, r.amount,
         coalesce(o.delivery_date, o.order_date) as sdate
  from public.receivables r
  join public.orders o on o.id = r.order_id and o.deleted_at is null
  where r.deleted_at is null
    and r.status = 'pending'
    and o.channel = 'B2B'
    and o.partner_id is not null
    and coalesce(o.delivery_date, o.order_date) between v_pstart and v_pend;

  for r_partner in
    select c.partner_id, p.name as partner_name,
           count(*)::int as order_count, sum(c.amount) as subtotal
    from tmp_cand c
    join public.partners p on p.id = c.partner_id
    group by c.partner_id, p.name
    order by sum(c.amount) desc
  loop
    v_bill_id := null;
    v_ext     := null;

    if p_commit then
      -- Idempotent: reuse an existing draft agent bill for this (partner, period).
      select id, external_id into v_bill_id, v_ext
        from public.bills
       where partner_id = r_partner.partner_id
         and source = 'agent' and status = 'draft'
         and period_start = v_pstart and period_end = v_pend
         and deleted_at is null
       limit 1;

      if v_bill_id is null then
        insert into public.bills (
          partner_id, bill_date, due_date, payment_terms,
          subtotal, delivery_fees, discount, total,
          status, source, period_start, period_end,
          notes, created_by_user_id
        ) values (
          r_partner.partner_id, p_bill_date, v_due, v_terms,
          0, 0, 0, 0, 'draft', 'agent', v_pstart, v_pend,
          'Auto-drafted for deliveries ' || to_char(v_pstart, 'Mon DD') || ' – ' || to_char(v_pend, 'Mon DD'),
          auth.uid()
        ) returning id, external_id into v_bill_id, v_ext;
      end if;

      insert into public.bill_receivables (bill_id, receivable_id)
      select v_bill_id, c.receivable_id from tmp_cand c
       where c.partner_id = r_partner.partner_id
      on conflict do nothing;

      update public.receivables
         set status = 'billed', bill_id = v_bill_id, updated_at = now()
       where id in (select receivable_id from tmp_cand where partner_id = r_partner.partner_id);
      -- bill_receivables trigger recomputes subtotal/total.
    end if;

    v_partners := v_partners || jsonb_build_object(
      'partner_id',       r_partner.partner_id,
      'partner_name',     r_partner.partner_name,
      'order_count',      r_partner.order_count,
      'subtotal',         r_partner.subtotal,
      'prior_balance',    coalesce((
        select sum(b.total - b.paid_amount) from public.bills b
         where b.partner_id = r_partner.partner_id and b.status = 'issued'
           and b.deleted_at is null and (b.total - b.paid_amount) > 0
      ), 0),
      'bill_id',          v_bill_id,
      'bill_external_id', v_ext
    );
  end loop;

  return jsonb_build_object(
    'bill_date',     p_bill_date,
    'period_start',  v_pstart,
    'period_end',    v_pend,
    'committed',     p_commit,
    'partner_count', jsonb_array_length(v_partners),
    'partners',      v_partners
  );
end; $function$;

revoke all on function public.generate_period_bills(date, boolean) from public;
grant execute on function public.generate_period_bills(date, boolean) to authenticated;

-- 3) get_statement_of_account ---------------------------------------------
create or replace function public.get_statement_of_account(p_partner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_today   date := (now() at time zone 'Asia/Manila')::date;
  v_partner jsonb;
  v_lines   jsonb;
  v_aging   jsonb;
begin
  if current_user_role() not in ('owner','partner','manager') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;

  select to_jsonb(p) into v_partner from (
    select id, external_id, name, registered_business_name, address, city, tin, email, contact
    from public.partners where id = p_partner_id and deleted_at is null
  ) p;
  if v_partner is null then
    raise exception 'partner not found' using errcode = '23503';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.bill_date), '[]'::jsonb)
    into v_lines
  from (
    select b.external_id, b.bill_date, b.due_date, b.total, b.paid_amount,
           (b.total - b.paid_amount)        as balance,
           greatest(0, v_today - b.due_date) as days_overdue
    from public.bills b
    where b.partner_id = p_partner_id and b.status = 'issued'
      and b.deleted_at is null and (b.total - b.paid_amount) > 0
  ) x;

  select jsonb_build_object(
    'not_due',  coalesce(sum(bal) filter (where od = 0), 0),
    'd1_15',    coalesce(sum(bal) filter (where od between 1 and 15), 0),
    'd16_30',   coalesce(sum(bal) filter (where od between 16 and 30), 0),
    'd31_plus', coalesce(sum(bal) filter (where od > 30), 0),
    'total',    coalesce(sum(bal), 0)
  ) into v_aging
  from (
    select (b.total - b.paid_amount) as bal, greatest(0, v_today - b.due_date) as od
    from public.bills b
    where b.partner_id = p_partner_id and b.status = 'issued'
      and b.deleted_at is null and (b.total - b.paid_amount) > 0
  ) y;

  return jsonb_build_object(
    'as_of',             v_today,
    'partner',           v_partner,
    'lines',             v_lines,
    'aging',             v_aging,
    'total_outstanding', (v_aging->>'total')::numeric
  );
end; $function$;

revoke all on function public.get_statement_of_account(uuid) from public;
grant execute on function public.get_statement_of_account(uuid) to authenticated;
