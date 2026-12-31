-- supabase-v2-photos.sql 되돌리기. 이미 따라간 사진 주소는 그대로 둬요. 화면이 그대로여도 직원 목록에 첫 글자만 나올 뿐이에요
begin;
set local lock_timeout = '5s';
CREATE OR REPLACE FUNCTION public.mateyou_partner_sync(p_token text)
 RETURNS TABLE(linked integer, active integer, suspended integer, revoked integer, err text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare c jsonb; act uuid[]; t bigint; n_r int;
begin
  c := _mateyou_push_claims(p_token);
  if c is null then
    return query select null::int, null::int, null::int, null::int, 'bad token'::text;
    return;
  end if;
  select coalesce(array_agg(distinct lower(x.v)::uuid), '{}') into act
    from jsonb_array_elements_text(c->'active') as x(v)
   where x.v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  if cardinality(act) = 0 then
    return query select null::int, null::int, null::int, null::int, 'empty'::text;
    return;
  end if;
  t := (c->>'ts')::bigint;
  insert into mateyou_sync_state(id) values (1) on conflict do nothing;
  perform 1 from mateyou_sync_state where mateyou_sync_state.id = 1 and mateyou_sync_state.last_ts < t for update;
  if not found then
    return query select null::int, null::int, null::int, null::int, 'stale'::text;
    return;
  end if;
  -- PIN 이 바뀌어 무효가 된 연결은 풀어요 (정지도 같이 풀려요)
  update staff set mateyou_member_id = null, mateyou_pin_tag = null, mateyou_pp = null, mateyou_name = null, mateyou_avatar = null
   where staff.mateyou_member_id is not null and staff.mateyou_pin_tag is distinct from _mateyou_pin_tag(staff.pin);
  update staff set mateyou_pp = (staff.mateyou_member_id = any(act))
   where staff.mateyou_member_id is not null and staff.mateyou_pp is distinct from (staff.mateyou_member_id = any(act));
  delete from staff_sessions ss using staff s
   where ss.staff_id = s.id and s.mateyou_pp = false and not _any_admin(s.id);
  get diagnostics n_r = row_count;
  update mateyou_sync_state set last_ts = t, synced_at = now() where mateyou_sync_state.id = 1;
  return query select count(*) filter (where s.mateyou_member_id is not null)::int,
                      count(*) filter (where s.mateyou_pp)::int,
                      count(*) filter (where s.mateyou_pp = false and not _any_admin(s.id))::int,
                      n_r, null::text
                 from staff s;
end $function$;
create or replace function public._mateyou_is_img(u text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(char_length(u) <= 500
    and u ~ '^https://(img\.mateyou\.me|api\.mateyou\.me|www\.mateyou\.me|mateyou-media\.s3\.ap-northeast-2\.amazonaws\.com)/([^/?#[:space:]"''<>\\]+/)*profile-images/[^?#[:space:]"''<>\\]+$', false)
$$;
drop function if exists public._mateyou_follow_img(jsonb);
drop function if exists public.staff_photos();
notify pgrst, 'reload schema';
commit;
