-- Fix: pgcrypto (gen_random_bytes / digest) lives in the `extensions` schema on
-- Supabase, but create_widget_token pins search_path to 'public', so those
-- functions weren't found and token creation failed with
--   "function gen_random_bytes(integer) does not exist".
-- Schema-qualify the pgcrypto calls. (gen_random_uuid used in the widget_tokens
-- default is core Postgres, so it was unaffected; set_unit_target etc. use no
-- pgcrypto, which is why targets worked and only token creation broke.)
create or replace function public.create_widget_token(p_label text default 'iPhone widget')
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid   uuid := auth.uid();
  v_role  text := current_user_role()::text;
  v_token text;
begin
  if v_uid is null or coalesce(v_role,'') not in ('owner','partner') then
    raise exception 'only owner/partner may create widget tokens' using errcode = '42501';
  end if;
  v_token := 'njw_' || encode(extensions.gen_random_bytes(24), 'hex');   -- njw_ + 48 hex chars
  insert into public.widget_tokens (user_id, label, token_hash, token_prefix)
  values (
    v_uid,
    coalesce(nullif(btrim(p_label), ''), 'iPhone widget'),
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    left(v_token, 12)
  );
  return v_token;   -- shown once; only the hash is persisted
end; $$;
grant execute on function public.create_widget_token(text) to authenticated;
