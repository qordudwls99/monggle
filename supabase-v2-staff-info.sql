-- v2 직원 목록의 가입일 · 마지막 로그인 · 파트너+ 해제 (2026-12-31 대표님: 가입일이 보이면 좋겠다)
-- 새로 생기는 것: admin_staff_info (관리자). 있던 표와 함수는 바뀌지 않아요. admin_staff_directory 에 칸을 더하지 않은 것은 옛 화면과 상관없이 넣고 빼려고요
--   joined_at   staff.created_at. 모에테이블에 등록된 때라 실제 입사일이 아니에요 (6월에 옮겨 온 사람은 옮긴 날)
--   login_at    남아 있는 로그인 가운데 가장 늦은 때. 켜 둔 채 쓰면 접속한 때보다 오래됐고, PIN 을 바꾸거나 초기화하면 지워져서 비어요
--   pp_off      파트너+ 가 풀려 지금 로그인이 막힌 사람. staff_signin 이 막는 조건과 같아요: 메이트유 연결이 살아 있으면 PIN 이 맞아도 못 들어와요. 관리자는 막히지 않아요
-- 누구 것: 종합 관리자는 모두, 팀 관리자는 자기가 관리하는 팀 사람만. 팀을 기다리는 사람은 넣지 않아요 (지금처럼 이름만)
-- 순서: 이 파일 → 화면. 화면이 먼저 나가도 칸이 안 보일 뿐이에요. 여러 번 돌려도 같아요
-- 되돌리기: supabase-v2-staff-info-rollback.sql (함수 하나를 지울 뿐이에요. 화면을 먼저 되돌리지 않아도 돼요)
begin;
set local lock_timeout = '5s';
create or replace function public.admin_staff_info(p_admin_id bigint, p_pin text)
returns table(id bigint, joined_at timestamptz, login_at timestamptz, pp_off boolean)
language plpgsql security definer set search_path to 'public' as $function$
#variable_conflict use_column
declare v staff;
begin
  v := _need_admin(p_admin_id, p_pin);
  return query select s.id, s.created_at, (select max(x.created_at) from staff_sessions x where x.staff_id = s.id),
      s.mateyou_pp is false and s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin) and not _any_admin(s.id)
    from staff s
   where not s.waiting and (v.is_admin or exists (select 1 from team_members m join team_members a on a.team_id = m.team_id and a.staff_id = v.id and a.role = 'admin' where m.staff_id = s.id));
end; $function$;
revoke all on function public.admin_staff_info(bigint, text) from public;
grant execute on function public.admin_staff_info(bigint, text) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
commit;
