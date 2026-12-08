-- CEO widget: ceo_tasks
-- Returns the caller's own outstanding tasks (soonest-due first) for the Tasks
-- Home Screen widget. Mirrors the my-tasks sub-query inside get_daily_briefing:
-- "due" is coalesce(due_date, post_date); open = not done/posted/cancelled and
-- not soft-deleted. Self-gated to owner/partner, SECURITY DEFINER, read-only.
-- Runs under the widget token owner's JWT, so auth.uid() is that owner.

create or replace function public.ceo_tasks(p_limit int default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_total int;
  v_overdue int;
  v_items jsonb;
  v_today date := (now() at time zone 'Asia/Manila')::date;
begin
  if coalesce(current_user_role()::text, '') not in ('owner', 'partner') then
    raise exception 'insufficient privileges' using errcode = '42501';
  end if;

  select
    count(*),
    count(*) filter (where coalesce(t.due_date, t.post_date) < v_today)
  into v_total, v_overdue
  from public.tasks t
  where t.assigned_to_user_id = auth.uid()
    and t.deleted_at is null
    and t.status not in ('done', 'posted', 'cancelled');

  select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb)
  into v_items
  from (
    select
      t.id::text as id,
      t.title,
      t.board,
      t.status,
      t.priority,
      coalesce(t.due_date, t.post_date) as due
    from public.tasks t
    where t.assigned_to_user_id = auth.uid()
      and t.deleted_at is null
      and t.status not in ('done', 'posted', 'cancelled')
    order by coalesce(t.due_date, t.post_date) asc nulls last, t.created_at asc
    limit greatest(coalesce(p_limit, 20), 1)
  ) x;

  return jsonb_build_object('total', v_total, 'overdue', v_overdue, 'items', v_items);
end;
$$;

grant execute on function public.ceo_tasks(int) to authenticated;
