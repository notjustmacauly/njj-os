-- Link an on-system login (team_members) to an off-system payroll person
-- (payroll_people), so an existing paper-payroll staffer can be "promoted" to a
-- real login WITHOUT losing their history and WITHOUT being paid twice.
--
-- Background: a payroll run is built from two sources that are summed together —
--   1. team_members with a pay_type (logins), and
--   2. payroll_people (paper staff).
-- Before this migration there was no relationship between the two, so the only
-- way to give a paper staffer a login was to create a fresh, disconnected
-- account. That orphaned their payslip history and, if their login was given a
-- pay_type, double-paid them (once per source).
--
-- This migration adds the link and makes the two sides behave as one person:
--   * create_payroll_run now SKIPS a payroll_person once it is linked to an
--     active login — the login drives pay going forward, history stays put.
--   * my_payslips now also returns the caller's linked payroll_person's slips,
--     so a promoted staffer sees her full history (old + new) under her login.
-- Nothing is copied or deleted; the payroll_people row remains the history
-- anchor for everything already keyed to it (payslips, cash advances).

alter table public.team_members
  add column if not exists payroll_person_id uuid references public.payroll_people(id);

create index if not exists team_members_payroll_person_id_idx
  on public.team_members(payroll_person_id)
  where payroll_person_id is not null;

comment on column public.team_members.payroll_person_id is
  'Links this login to its pre-existing off-system payroll person. When set, create_payroll_run pays via this login (not the payroll_people row), and my_payslips surfaces the linked person''s historical slips under this login.';

-- ---------------------------------------------------------------------------
-- create_payroll_run: second loop now excludes payroll_people that are linked
-- to an active (non-deleted) login. Everything else is byte-for-byte the live
-- definition.
-- ---------------------------------------------------------------------------
create or replace function public.create_payroll_run(p_period_start date, p_period_end date, p_pay_date date, p_label text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_run uuid; m record; p record; v_minutes numeric; v_hours numeric; v_base numeric;
begin
  if coalesce(public.current_user_role()::text, '') <> 'owner' then
    raise exception 'only the owner can run payroll' using errcode='42501'; end if;
  if p_period_start is null or p_period_end is null or p_pay_date is null then
    raise exception 'period and pay date are required' using errcode='22023'; end if;
  if p_period_end < p_period_start then
    raise exception 'period end is before start' using errcode='22023'; end if;

  insert into public.payroll_runs (period_start, period_end, pay_date, label, created_by_user_id)
  values (p_period_start, p_period_end, p_pay_date,
          coalesce(nullif(trim(p_label),''),
                   to_char(p_period_start,'Mon DD')||'–'||to_char(p_period_end,'DD, YYYY')),
          auth.uid())
  returning id into v_run;

  for m in
    select tm.user_id, tm.display_name, tm.pay_type, tm.pay_rate, coalesce(tm.unpaid_break_min,0) as brk
    from public.team_members tm
    where tm.deleted_at is null and coalesce(tm.status,'active')='active'
      and tm.pay_type is not null
  loop
    v_hours := 0; v_base := 0;
    if m.pay_type = 'hourly' then
      select coalesce(sum(day_paid), 0) into v_minutes from (
        select greatest(0,
                 sum(extract(epoch from (a.clock_out_at - a.clock_in_at)) / 60) - m.brk) as day_paid
        from public.attendance a
        where a.user_id = m.user_id and a.clock_out_at is not null
          and (a.clock_in_at at time zone 'Asia/Manila')::date between p_period_start and p_period_end
        group by (a.clock_in_at at time zone 'Asia/Manila')::date
      ) t;
      v_hours := round(v_minutes / 60.0, 2);
      v_base := round(v_hours * coalesce(m.pay_rate,0), 2);
    elsif m.pay_type = 'fixed' then
      v_base := coalesce(m.pay_rate,0);
    end if;
    insert into public.payroll_items (run_id, user_id, name, pay_type, rate, hours, base_amount)
    values (v_run, m.user_id, m.display_name, m.pay_type, m.pay_rate, v_hours, v_base);
  end loop;

  for p in
    select pp.id, pp.name, pp.pay_type, pp.default_amount from public.payroll_people pp
    where pp.active and pp.deleted_at is null
      and not exists (
        select 1 from public.team_members tm
        where tm.payroll_person_id = pp.id
          and tm.deleted_at is null
          and coalesce(tm.status,'active') = 'active'
      )
  loop
    insert into public.payroll_items (run_id, person_id, name, pay_type, base_amount)
    values (v_run, p.id, p.name, p.pay_type,
            case when p.pay_type='fixed' then coalesce(p.default_amount,0) else 0 end);
  end loop;

  return v_run;
end; $function$;

-- ---------------------------------------------------------------------------
-- my_payslips: a promoted staffer sees slips keyed to her login OR to the
-- payroll person her login is linked to.
-- ---------------------------------------------------------------------------
create or replace function public.my_payslips()
 returns table(token uuid, label text, period_start date, period_end date, pay_date date, net_amount numeric)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select pi.share_token, pr.label,
    coalesce(pi.payslip_period_start, pr.period_start),
    coalesce(pi.payslip_period_end, pr.period_end),
    pr.pay_date, pi.net_amount
  from public.payroll_items pi
  join public.payroll_runs pr on pr.id = pi.run_id
  where pr.status = 'approved'
    and (
      pi.user_id = auth.uid()
      or pi.person_id in (
        select tm.payroll_person_id from public.team_members tm
        where tm.user_id = auth.uid() and tm.payroll_person_id is not null
      )
    )
  order by pr.pay_date desc;
$function$;
