-- Let the owner pick an explicit From–To billing window when generating bills.
-- Previously the single p_bill_date derived a fixed semi-monthly window
-- (29–12 / 13–28). Now p_period_start / p_period_end, when both supplied,
-- define the delivery window directly; otherwise we fall back to the old
-- derivation so existing/default calls behave exactly as before.
-- p_bill_date remains the issue date (and the Net-15 due-date anchor).

drop function if exists public.generate_period_bills(date, boolean);

create or replace function public.generate_period_bills(
  p_bill_date date default ((now() at time zone 'Asia/Manila')::date),
  p_commit boolean default false,
  p_period_start date default null,
  p_period_end date default null
)
returns jsonb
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

  if p_period_start is not null and p_period_end is not null then
    -- Explicit window chosen by the owner.
    v_pstart := p_period_start;
    v_pend   := p_period_end;
    if v_pstart > v_pend then
      raise exception 'start date must be on or before end date' using errcode = '22007';
    end if;
  else
    -- Fallback: derive the semi-monthly window from the bill date.
    v_day    := extract(day from p_bill_date)::int;
    v_mfirst := date_trunc('month', p_bill_date)::date;
    if v_day <= 20 then
      v_pstart := (v_mfirst - interval '1 month')::date + 28;
      v_pend   := v_mfirst + 11;
    else
      v_pstart := v_mfirst + 12;
      v_pend   := v_mfirst + 27;
    end if;
  end if;

  v_due := p_bill_date + 15;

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

grant execute on function public.generate_period_bills(date, boolean, date, date) to authenticated;
