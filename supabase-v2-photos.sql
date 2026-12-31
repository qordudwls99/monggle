-- v2 프로필 사진 (2026-12-31 사장님: 「애들 프사도 가끔 잘 안보임 메이트유에서 가져온것들」)
-- 1) staff_photos 새 함수: 로그인한 사람이 볼 수 있는 팀 사람의 사진 주소. 직원 목록 함수 둘(staff_directory, admin_staff_directory)은 사진을 주지 않아서
--    직원 목록 · 사람 고르기 · 신청 · 대타에는 첫 글자만 나왔어요. 있던 함수의 모양은 바꾸지 않아요. 사진은 지금도 근무표(손님 포함)에 나오는 것이에요
-- 2) mateyou_partner_sync: 메이트유가 10분마다 보내는 파트너+ 명단에 사진(img: {회원 번호: 주소 또는 null})이 함께 오면 따라가요. 없으면 예전과 똑같아요
--    따라가는 때는 메이트유 사진이 지난번과 달라졌을 때만. 모에 사진이 비었거나 메이트유 사진일 때만 바꾸고, 직접 올린 사진은 그대로 둬요
--    (본인이 모에에서 메이트유 사진으로 바꾸거나 지운 것을 10분마다 되돌리지 않게 견줘요)
--    로그인 · PIN · 연결 · 정지는 그대로예요. 메이트유 사진 주소가 아닌 것은 버리고 있던 것을 둬요
-- 3) _mateyou_is_img: 구글 · X · 디스코드로 메이트유에 가입하며 딸려 온 사진 주소도 메이트유 사진으로 봐요. 메이트유 앱에는 보이는데 여기서는 「사진 없음」이 되던 것이에요
--    남의 서버라 주소가 끊길 수 있지만, 그때는 첫 글자가 보이고 메이트유가 지우면 여기서도 비어요. 사진을 복사해 두지 않아요
-- 순서: 이 파일 → 화면 → 메이트유 서버. 어느 것이 먼저 나가도 깨지지 않아요. 여러 번 돌려도 같아요. 되돌리기: supabase-v2-photos-rollback.sql
begin;
set local lock_timeout = '5s';
create or replace function public.staff_photos() returns table(id bigint, avatar_url text)
language sql stable security definer set search_path to 'public' as $function$
  select distinct s.id, s.avatar_url from _req_teams() g join team_members m on m.team_id = g.team_id join staff s on s.id = m.staff_id
   where g.signed and coalesce(s.avatar_url, '') <> '';
$function$;
revoke all on function public.staff_photos() from public;
grant execute on function public.staff_photos() to anon, authenticated, service_role;

-- 메이트유에서 온 사진 주소인지
create or replace function public._mateyou_is_img(u text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(char_length(u) <= 500
    and u ~ '^https://(img\.mateyou\.me|api\.mateyou\.me|www\.mateyou\.me|mateyou-media\.s3\.ap-northeast-2\.amazonaws\.com)/([^/?#[:space:]"''<>\\]+/)*profile-images/[^?#[:space:]"''<>\\]+$', false)
    or coalesce(char_length(u) <= 500 and u ~ '^https://(lh[3-6]\.googleusercontent\.com|pbs\.twimg\.com|abs\.twimg\.com|cdn\.discordapp\.com)/[^?#[:space:]"''<>\\]+$', false)
$$;

-- 메이트유 사진 한 장 따라가기. 주소가 달라졌을 때만
create or replace function public._mateyou_follow_img(p_img jsonb) returns void
language sql security definer set search_path to 'public' as $function$
  update staff s set mateyou_avatar = n.u,
         avatar_url = case when coalesce(s.avatar_url, '') = '' or _mateyou_is_img(s.avatar_url) then n.u else s.avatar_url end
    from (select lower(e.key) m, e.value #>> '{}' u from jsonb_each(case when jsonb_typeof(p_img) = 'object' then p_img else '{}' end) e
           where jsonb_typeof(e.value) = 'null' or (jsonb_typeof(e.value) = 'string' and _mateyou_is_img(e.value #>> '{}'))) n
   where s.mateyou_member_id::text = n.m and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin) and s.mateyou_avatar is distinct from n.u;
$function$;
revoke all on function public._mateyou_follow_img(jsonb) from public, anon, authenticated;

-- 정의는 지금 운영과 같고 사진을 따라가는 줄만 더했어요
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
  -- 사진이 바뀐 사람만 (supabase-v2-photos.sql). 사진에서 난 오류로 정지와 로그인 끊기까지 취소되지 않게, 나면 사진만 건너뛰어요
  begin perform _mateyou_follow_img(c->'img'); exception when others then raise warning '메이트유 사진 건너뜀: %', sqlerrm; end;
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
notify pgrst, 'reload schema';
commit;
