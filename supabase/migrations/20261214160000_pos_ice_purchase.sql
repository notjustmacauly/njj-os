-- Ice is bought per event, at the booth, by whoever opens the shift. Rather than
-- a separate Inventory→Receive step, the open-shift form collects ice bags
-- (size + quantity + typed cost) and calls record_pos_ice, which:
--   1. adds the ice to inventory as an ICE ingredient_lot (grams, with its cost)
--      so it feeds cup COGS via the per-cup ice_g deduction, and
--   2. creates a GENERAL payment request (category COGS) for the spend, to the
--      named ice supplier — owner/partner approve + pay it like any other
--      payment. The lot carries no ledger entry; the payment is the cash side
--      (no double-count), mirroring how receive_supplies works for cups/water.

create or replace function public.record_pos_ice(
  p_shift_id uuid,
  p_ice jsonb,
  p_supplier text default null
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_shift      record;
  v_row        jsonb;
  v_total_g    numeric := 0;
  v_total_kg   numeric := 0;
  v_total_cost numeric := 0;
  v_supplier   text := nullif(btrim(coalesce(p_supplier, '')), '');
  v_key        text := 'pos-ice-' || p_shift_id::text;
begin
  select * into v_shift from public.pos_shifts where id = p_shift_id and deleted_at is null;
  if not found then
    raise exception 'shift not found: %', p_shift_id using errcode = '23503';
  end if;

  -- The shift's opener, or management, may record ice for it.
  if not (
    v_shift.staff_user_id = auth.uid()
    or coalesce(current_user_role()::text, '') in ('owner', 'partner', 'manager')
  ) then
    raise exception 'not allowed to record ice for this shift' using errcode = '42501';
  end if;

  -- Already recorded for this shift (idempotent) → no-op.
  if exists (select 1 from public.ingredient_lots where idempotency_key = v_key) then
    return;
  end if;

  for v_row in select * from jsonb_array_elements(coalesce(p_ice, '[]'::jsonb)) loop
    v_total_kg   := v_total_kg + coalesce((v_row ->> 'kg')::numeric, 0) * coalesce((v_row ->> 'bags')::numeric, 0);
    v_total_g    := v_total_g  + coalesce((v_row ->> 'kg')::numeric, 0) * coalesce((v_row ->> 'bags')::numeric, 0) * 1000;
    v_total_cost := v_total_cost + greatest(coalesce((v_row ->> 'cost')::numeric, 0), 0);
  end loop;

  if v_total_g <= 0 then
    return; -- nothing to record
  end if;

  -- 1) Ice into inventory, with its cost (feeds cup COGS). No ledger entry.
  insert into public.ingredient_lots (
    idempotency_key, ingredient_code, received_date, vendor,
    purchase_qty, purchase_unit, converted_qty, converted_unit,
    total_cost, qty_remaining, account_code, received_by_user_id, received_by_name, notes
  ) values (
    v_key, 'ICE', v_shift.shift_date, v_supplier,
    v_total_kg, 'kg', v_total_g, 'g',
    v_total_cost, v_total_g, null, v_shift.staff_user_id, v_shift.staff_name,
    'POS ice — shift ' || coalesce(v_shift.external_id, '')
  );

  -- 2) General payment request for the spend (only when a cost was entered).
  if v_total_cost > 0 then
    insert into public.payments (
      idempotency_key, type, purpose, payee, category, amount, status,
      requested_by_user_id, requested_by_name, notes
    ) values (
      v_key, 'general',
      'Ice — ' || coalesce(v_shift.event_name, 'POS'),
      coalesce(v_supplier, 'Ice supplier'),
      'COGS', v_total_cost, 'pending',
      v_shift.staff_user_id, v_shift.staff_name,
      'Ice bought for POS shift ' || coalesce(v_shift.external_id, '') || ' (' || v_total_kg || 'kg)'
    );
  end if;
end; $function$;

grant execute on function public.record_pos_ice(uuid, jsonb, text) to authenticated;
