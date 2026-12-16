-- The timesheet is the basis-of-pay behind a payslip: the per-day shift
-- breakdown (date, time in/out, hours, rate, amount) stored on the payroll
-- line. get_payslip already exposes the payslip by its share_token; this
-- exposes the same line's timesheet under the same token, so staff can open
-- the basis of their pay from their payslip — exactly what the back office
-- sees in the payroll Timesheet tab.

create or replace function public.get_payslip_timesheet(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v jsonb;
begin
  select jsonb_build_object(
    'run', jsonb_build_object(
      'label', pr.label,
      'period_start', coalesce(pi.payslip_period_start, pr.period_start),
      'period_end', coalesce(pi.payslip_period_end, pr.period_end),
      'pay_date', pr.pay_date,
      'status', pr.status),
    'name', pi.name,
    'pay_type', pi.pay_type,
    'hours', pi.hours,
    'base_amount', pi.base_amount,
    'breakdown', coalesce(pi.breakdown, '[]'::jsonb)
  ) into v
  from public.payroll_items pi
  join public.payroll_runs pr on pr.id = pi.run_id
  where pi.share_token = p_token and pr.status = 'approved';
  return v;
end; $function$;

revoke all on function public.get_payslip_timesheet(uuid) from public;
grant execute on function public.get_payslip_timesheet(uuid) to anon, authenticated;
