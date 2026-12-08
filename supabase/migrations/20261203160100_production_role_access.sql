-- Grant the `production` role exactly what the shop-floor shell needs:
-- clock in/out (Time-in), run the register (POS), and be assignable via the
-- Team screen. Reads it needs (own attendance, POS catalog, own payslip, own
-- profile) already pass RLS by ownership. Everything else stays denied by
-- default (production is absent from every other gate).
--
-- Also: treat 'Received' like 'Delivered' in the delivered-order allocation
-- reconcile trigger (approved follow-up to the Received billing work).

-- 1) Time-in: allow production to clock in -----------------------------------
create or replace function public.clock_in(p_lat double precision default null, p_lng double precision default null, p_accuracy double precision default null)
 returns uuid language plpgsql security definer set search_path to 'public'
as $function$
declare v_id uuid; v_actor uuid := auth.uid(); v_dist double precision; v_far boolean; v_site record;
begin
  if coalesce(public.current_user_role()::text, '') not in ('owner','partner','manager','staff','marketing','production') then
    raise exception 'not allowed' using errcode='42501'; end if;
  if p_lat is null or p_lng is null then
    raise exception 'Location is required to clock in. Turn on location and allow access, then try again.' using errcode='22023'; end if;
  if exists (select 1 from public.attendance where user_id = v_actor and clock_out_at is null) then
    raise exception 'You are already clocked in.' using errcode='22023'; end if;
  select ws.radius_m, public.haversine_m(p_lat, p_lng, ws.lat, ws.lng) as dist
    into v_site
    from public.work_sites ws where ws.active
    order by public.haversine_m(p_lat, p_lng, ws.lat, ws.lng) asc limit 1;
  if found then v_dist := v_site.dist; v_far := v_site.dist > v_site.radius_m; end if;
  insert into public.attendance (user_id, clock_in_at, clock_in_lat, clock_in_lng, clock_in_accuracy, clock_in_distance_m, clock_in_far)
  values (v_actor, now(), p_lat, p_lng, p_accuracy, v_dist, v_far)
  returning id into v_id;
  return v_id;
end; $function$;

-- 2) Register: allow production to open a shift ------------------------------
create or replace function public.open_pos_shift(p_event_name text, p_shift_date date default current_date, p_opening_cash numeric default 0, p_staff_name text default null, p_default_batch_pcl uuid default null, p_default_batch_acg uuid default null, p_default_batch_wpm uuid default null, p_notes text default null)
 returns uuid language plpgsql security definer set search_path to 'public'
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
  return v_shift_id;
end; $function$;

-- 3) Register: allow production to record a sale -----------------------------
create or replace function public.create_pos_transaction(p_idempotency_key text, p_payment_method text, p_shift_id uuid default null, p_account_code text default null, p_event_name text default null, p_transaction_at timestamp with time zone default now(), p_discount numeric default 0, p_staff_name text default null, p_notes text default null, p_items jsonb default '[]'::jsonb)
 returns uuid language plpgsql security definer set search_path to 'public'
as $function$
declare v_txn_id uuid; v_existing_id uuid; v_method_enum public.pos_payment_method;
  v_account text; v_event text; v_item jsonb;
begin
  if coalesce(current_user_role()::text, '') not in ('owner','partner','manager','staff','production') then
    raise exception 'insufficient privileges to create POS transactions' using errcode = '42501';
  end if;
  if p_idempotency_key is not null then
    select id into v_existing_id from public.pos_transactions where idempotency_key = p_idempotency_key;
    if v_existing_id is not null then return v_existing_id; end if;
  end if;
  v_method_enum := p_payment_method::public.pos_payment_method;
  v_account := coalesce(p_account_code, public.account_for_payment_method(v_method_enum));
  if p_event_name is null and p_shift_id is not null then
    select event_name into v_event from public.pos_shifts where id = p_shift_id;
  else
    v_event := p_event_name;
  end if;
  insert into public.pos_transactions (
    idempotency_key, shift_id, transaction_at, event_name,
    payment_method, account_code, discount, staff_name, staff_user_id, notes
  ) values (
    p_idempotency_key, p_shift_id, p_transaction_at, v_event,
    v_method_enum, v_account, coalesce(p_discount, 0), p_staff_name, auth.uid(), p_notes
  ) returning id into v_txn_id;
  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.pos_transaction_items (
      transaction_id, item_type, sku_code, ticket_type_code, label,
      qty, unit_price, batch_id, notes
    ) values (
      v_txn_id, (v_item->>'item_type')::public.pos_item_type,
      v_item->>'sku_code', v_item->>'ticket_type_code', v_item->>'label',
      (v_item->>'qty')::int, (v_item->>'unit_price')::numeric,
      nullif(v_item->>'batch_id', '')::uuid, v_item->>'notes'
    );
  end loop;
  return v_txn_id;
end; $function$;

-- 4) Register: allow production to close its OWN shift -----------------------
create or replace function public.close_pos_shift(p_shift_id uuid, p_closing_cash numeric, p_notes text default null)
 returns jsonb language plpgsql security definer set search_path to 'public'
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
  return public._close_pos_shift_core(p_shift_id, p_closing_cash, p_notes, null);
end; $function$;

-- 5) Team screen: production is an assignable role ---------------------------
create or replace function public.set_user_role(p_user_id uuid, p_role text)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare v_other_owners int;
begin
  if coalesce(public.current_user_role()::text, '') <> 'owner' then
    raise exception 'only the owner can change roles' using errcode='42501'; end if;
  if p_role not in ('owner','partner','manager','staff','marketing','production') then
    raise exception 'invalid role' using errcode='22023'; end if;
  if p_role <> 'owner' and exists (select 1 from public.user_roles where user_id = p_user_id and role = 'owner') then
    select count(*) into v_other_owners from public.user_roles where role = 'owner' and user_id <> p_user_id;
    if v_other_owners = 0 then
      raise exception 'cannot remove the last owner' using errcode='22023'; end if;
  end if;
  update public.user_roles set role = p_role::app_role, updated_at = now() where user_id = p_user_id;
  if not found then
    insert into public.user_roles(user_id, role) values (p_user_id, p_role::app_role);
  end if;
end; $function$;

-- 6) Let production read work sites (geofence display on the clock-in screen) -
drop policy if exists work_sites_select on public.work_sites;
create policy work_sites_select on public.work_sites for select
  using (current_user_role() = any (array['owner','partner','manager','staff','marketing','production']::app_role[]));

-- 7) Received == Delivered for the allocation reconcile trigger --------------
create or replace function public.reconcile_delivered_order_item_allocations()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_status   text;
  v_target   int;
  v_alloc    int;
  v_excess   int;
  v_short    int;
  v_take     int;
  v_fallback uuid;
  r          record;
begin
  select fulfillment_status into v_status from public.orders where id = NEW.order_id;
  if coalesce(v_status, '') not in ('Delivered','Received') then
    return NEW;
  end if;

  v_target := NEW.qty;

  delete from public.order_item_batch_allocations a
   using public.batches b
   where a.order_item_id = NEW.id
     and b.id = a.batch_id
     and b.sku_code is distinct from NEW.sku_code;

  select coalesce(sum(qty), 0) into v_alloc
    from public.order_item_batch_allocations
   where order_item_id = NEW.id;

  if v_alloc = v_target then
    return NEW;

  elsif v_alloc > v_target then
    v_excess := v_alloc - v_target;
    for r in
      select id, qty from public.order_item_batch_allocations
       where order_item_id = NEW.id order by qty desc, batch_id
    loop
      exit when v_excess <= 0;
      if r.qty <= v_excess then
        delete from public.order_item_batch_allocations where id = r.id;
        v_excess := v_excess - r.qty;
      else
        update public.order_item_batch_allocations set qty = qty - v_excess where id = r.id;
        v_excess := 0;
      end if;
    end loop;

  else
    v_short := v_target - v_alloc;
    for r in
      select b.id,
        (b.units_produced
          - coalesce((select sum(oi.qty) from public.order_items oi
                       where oi.batch_id = b.id
                         and not exists (select 1 from public.order_item_batch_allocations aa
                                          where aa.order_item_id = oi.id)), 0)
          - coalesce((select sum(a.qty) from public.order_item_batch_allocations a
                       where a.batch_id = b.id), 0)
          - coalesce((select sum(pi.qty) from public.pos_transaction_items pi
                       where pi.batch_id = b.id and pi.item_type = 'juice'::public.pos_item_type), 0)
          - coalesce((select sum(di.qty) from public.deduction_items di
                       where di.batch_id = b.id), 0)
        )::int as remaining
      from public.batches b
      where b.sku_code = NEW.sku_code and b.status = 'finalized' and b.deleted_at is null
      order by b.batch_date asc, b.created_at asc
    loop
      exit when v_short <= 0;
      if r.remaining <= 0 then continue; end if;
      v_take := least(v_short, r.remaining);
      insert into public.order_item_batch_allocations (order_item_id, batch_id, qty, allocated_by_user_id)
        values (NEW.id, r.id, v_take, auth.uid())
      on conflict (order_item_id, batch_id)
        do update set qty = public.order_item_batch_allocations.qty + excluded.qty;
      v_short := v_short - v_take;
    end loop;

    if v_short > 0 then
      v_fallback := NEW.batch_id;
      if v_fallback is null then
        select b.id into v_fallback from public.batches b
         where b.sku_code = NEW.sku_code and b.status = 'finalized' and b.deleted_at is null
         order by b.batch_date asc, b.created_at asc limit 1;
      end if;
      if v_fallback is not null then
        insert into public.order_item_batch_allocations (order_item_id, batch_id, qty, allocated_by_user_id)
          values (NEW.id, v_fallback, v_short, auth.uid())
        on conflict (order_item_id, batch_id)
          do update set qty = public.order_item_batch_allocations.qty + excluded.qty;
      end if;
    end if;
  end if;

  return NEW;
end; $function$;
