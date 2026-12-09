-- Require a selfie when clocking in and out.
--
-- A front-camera photo is captured on clock-in and clock-out, uploaded to a
-- PRIVATE storage bucket, and its path stored on the attendance row. The photo
-- is attendance proof alongside the GPS already captured. Enforcement that a
-- selfie is present is done in the client (no selfie -> no clock); the RPCs
-- store whatever path the client provides so the server stays backward
-- compatible during the deploy window.

alter table public.attendance
  add column if not exists clock_in_selfie_path  text,
  add column if not exists clock_out_selfie_path text;

-- Private bucket for the selfies.
insert into storage.buckets (id, name, public)
values ('attendance-selfies', 'attendance-selfies', false)
on conflict (id) do nothing;

-- A staffer may upload only into their own {user_id}/... folder.
drop policy if exists att_selfies_insert_own on storage.objects;
create policy att_selfies_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attendance-selfies'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Readable by the uploader, by owner/partner, and by attendance supervisors.
drop policy if exists att_selfies_select on storage.objects;
create policy att_selfies_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'attendance-selfies'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or coalesce(public.current_user_role()::text, '') in ('owner', 'partner')
      or public.am_attendance_supervisor() = true
    )
  );

-- Replace clock_in / clock_out to accept and store the selfie path. The arg is
-- added at the end with a default so existing named calls keep working; the old
-- 3-arg signatures are dropped first so there is no overload ambiguity.
drop function if exists public.clock_in(double precision, double precision, double precision);
create or replace function public.clock_in(
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy double precision default null,
  p_selfie_path text default null
)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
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
  insert into public.attendance (user_id, clock_in_at, clock_in_lat, clock_in_lng, clock_in_accuracy, clock_in_distance_m, clock_in_far, clock_in_selfie_path)
  values (v_actor, now(), p_lat, p_lng, p_accuracy, v_dist, v_far, p_selfie_path)
  returning id into v_id;
  return v_id;
end; $function$;
grant execute on function public.clock_in(double precision, double precision, double precision, text) to authenticated;

drop function if exists public.clock_out(double precision, double precision, double precision);
create or replace function public.clock_out(
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy double precision default null,
  p_selfie_path text default null
)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_id uuid; v_actor uuid := auth.uid();
begin
  update public.attendance
     set clock_out_at = now(), clock_out_lat = p_lat, clock_out_lng = p_lng,
         clock_out_accuracy = p_accuracy, clock_out_selfie_path = p_selfie_path
   where user_id = v_actor and clock_out_at is null
  returning id into v_id;
  if v_id is null then
    raise exception 'You are not clocked in.' using errcode='22023';
  end if;
  return v_id;
end; $function$;
grant execute on function public.clock_out(double precision, double precision, double precision, text) to authenticated;
