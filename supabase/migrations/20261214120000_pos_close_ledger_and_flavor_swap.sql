-- POS fixes (2026-12-14)
--
-- 1) Close-shift failed for 'production'-role sellers with
--    "insufficient privileges to write ledger": close_pos_shift allows
--    production, but ledger_apply (called inside it to post the shift's
--    takings) did not. ledger_apply is NOT executable by app users directly
--    (only from other SECURITY DEFINER functions), so allowing production
--    here only lets the already-gated callers (close shift) succeed.
--
-- 2) swap_pos_item_flavor: correct a sale when a customer changes flavor
--    after paying. Moves N cans of a juice line to another flavor + batch,
--    keeping the price (so totals and the ledger don't change). Per-flavor
--    counts (pcl/acg/wpm_qty) recompute via the existing item trigger, and
--    juice stock follows because inventory_summary counts POS use by batch.

create or replace function public.ledger_apply(
  p_account_code text, p_direction text, p_amount numeric, p_ref_type text,
  p_ref_id uuid default null, p_ref_external_id text default null,
  p_description text default null, p_idempotency_key text default null,
  p_occurred_at timestamptz default now())
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_entry_id uuid; v_existing_id uuid;
begin
  if current_user_role() is not null
     and coalesce(current_user_role()::text, '') not in ('owner','partner','manager','staff','production') then
    raise exception 'insufficient privileges to write ledger' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive (got %)', p_amount using errcode = '22023';
  end if;
  if p_direction not in ('in','out') then
    raise exception 'direction must be ''in'' or ''out'' (got %)', p_direction using errcode = '22023';
  end if;
  if not exists (select 1 from public.accounts where code = p_account_code) then
    raise exception 'unknown account_code: %', p_account_code using errcode = '23503';
  end if;
  if p_idempotency_key is not null then
    select id into v_existing_id from public.ledger_entries where idempotency_key = p_idempotency_key;
    if v_existing_id is not null then return v_existing_id; end if;
  end if;
  insert into public.ledger_entries (
    occurred_at, account_code, direction, amount,
    ref_type, ref_id, ref_external_id, description,
    idempotency_key, created_by_user_id
  ) values (
    p_occurred_at, p_account_code, p_direction::public.ledger_direction, p_amount,
    p_ref_type, p_ref_id, p_ref_external_id, p_description,
    p_idempotency_key, auth.uid()
  ) returning id into v_entry_id;
  return v_entry_id;
end; $function$;


create or replace function public.swap_pos_item_flavor(
  p_item_id uuid,
  p_new_sku text,
  p_qty int,
  p_batch_id uuid,
  p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_role text := coalesce(current_user_role()::text, '');
  v_item record;
  v_txn record;
  v_shift record;
  v_batch record;
  v_new_label text;
  v_new_id uuid;
begin
  if v_role not in ('owner','partner','manager','staff','production') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;
  if p_new_sku not in ('PCL','ACG','WPM') then
    raise exception 'unknown flavor %', p_new_sku using errcode = '22023';
  end if;

  select * into v_item from public.pos_transaction_items where id = p_item_id for update;
  if not found then raise exception 'sale line not found' using errcode = '23503'; end if;
  if v_item.item_type <> 'juice' then
    raise exception 'only can (juice) lines can change flavor' using errcode = '22023';
  end if;
  if v_item.sku_code = p_new_sku then
    raise exception 'that line is already %', p_new_sku using errcode = '22023';
  end if;
  if p_qty is null or p_qty < 1 or p_qty > v_item.qty then
    raise exception 'quantity must be between 1 and %', v_item.qty using errcode = '22023';
  end if;

  select * into v_txn from public.pos_transactions where id = v_item.transaction_id;
  if v_txn.deleted_at is not null then
    raise exception 'that sale was deleted' using errcode = '22023';
  end if;

  -- Booth sellers may only fix sales on their own shift while it's open.
  if v_role in ('staff','production') then
    select * into v_shift from public.pos_shifts where id = v_txn.shift_id;
    if not found or v_shift.closed_at is not null then
      raise exception 'the shift is closed — ask a manager to fix this sale' using errcode = '42501';
    end if;
    if v_shift.staff_user_id is distinct from auth.uid() then
      raise exception 'you can only fix sales on your own shift' using errcode = '42501';
    end if;
  end if;

  select id, sku_code into v_batch from public.batches
   where id = p_batch_id and deleted_at is null and status = 'finalized';
  if not found then raise exception 'batch not found' using errcode = '23503'; end if;
  if v_batch.sku_code <> p_new_sku then
    raise exception 'batch is not a % batch', p_new_sku using errcode = '22023';
  end if;

  -- "PCL" -> "ACG", "Buddy Pack · PCL" -> "Buddy Pack · ACG".
  v_new_label := regexp_replace(v_item.label, v_item.sku_code || '$', p_new_sku);
  if v_new_label = v_item.label then v_new_label := p_new_sku; end if;

  if p_qty = v_item.qty then
    update public.pos_transaction_items
       set sku_code = p_new_sku, batch_id = p_batch_id, label = v_new_label
     where id = p_item_id;
    v_new_id := p_item_id;
  else
    update public.pos_transaction_items set qty = qty - p_qty where id = p_item_id;
    insert into public.pos_transaction_items
      (transaction_id, item_type, sku_code, label, qty, unit_price, batch_id, notes)
    values
      (v_item.transaction_id, 'juice', p_new_sku, v_new_label, p_qty,
       v_item.unit_price, p_batch_id, v_item.notes)
    returning id into v_new_id;
  end if;

  update public.pos_transactions
     set notes = coalesce(notes || E'\n', '')
              || 'Flavor changed: ' || p_qty || '× ' || v_item.sku_code || ' → ' || p_new_sku
              || coalesce(' — ' || nullif(trim(p_reason), ''), '')
   where id = v_item.transaction_id;

  return jsonb_build_object('transaction_id', v_item.transaction_id, 'item_id', v_new_id);
end; $function$;

revoke all on function public.swap_pos_item_flavor(uuid, text, int, uuid, text) from public, anon;
grant execute on function public.swap_pos_item_flavor(uuid, text, int, uuid, text) to authenticated;
