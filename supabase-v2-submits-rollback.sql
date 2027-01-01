-- supabase-v2-submits.sql 되돌리기. 화면을 먼저 되돌린 뒤에 넣어요
-- 함수 넷을 앞의 줄로 돌리고 새 함수(admin_set_submits, _unasked, _recent_staff, _since8)을 지워요. 칸(team_members.submits)과 team_view 의 끝 칸은 남겨요: 아무도 읽지 않고, 정해 둔 값이 사라지지 않아요
-- 칸까지 지우려면 이 파일 뒤에: team_view 를 supabase-v2-teams.sql 의 정의로 지웠다 다시 만들고 (권한도 함께), alter table public.team_members drop column submits;
begin;
set local lock_timeout = '5s';
do $do$ begin
  if to_regprocedure('public.admin_remind_period(bigint,text,bigint,date)') is not null then raise exception '제출 단위(supabase-v2-periods.sql)가 이 파일의 함수를 써요. supabase-v2-periods-rollback.sql 을 먼저 넣어 주세요'; end if;
end $do$;
create or replace function pg_temp.sb_back(f text, a text, b text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(f::regprocedure);
begin
  if position(a in d) = 0 then return; end if;
  execute replace(d, a, b);
end $patch$;
do $do$ begin
  perform pg_temp.sb_back('public.admin_remind_submission(bigint,text,text,bigint)', 'where m.submits and not exists (select 1 from _unasked() u where u.team_id = m.team_id and u.staff_id = m.staff_id)', 'where s.pin is not null and s.id <> v.id');
  perform pg_temp.sb_back('public.admin_remind_mateyou_link(bigint,text,bigint)', $q$where s.pin is not null and s.id <> v.id and not (m.submits and exists (select 1 from _unasked() u where u.team_id = m.team_id and u.staff_id = m.staff_id and u.why = 'rest'))$q$, $q$where s.pin is not null and s.id <> v.id$q$);
  perform pg_temp.sb_back('public.admin_staff_directory(bigint,text)', $b$jsonb_build_object('id', m.team_id, 'role', m.role, 'submits', m.submits, 'rest', (m.team_id, m.staff_id) in (select u.team_id, u.staff_id from _unasked() u where u.why = 'rest'), 'block', (m.team_id, m.staff_id) in (select u.team_id, u.staff_id from _unasked() u where u.why = 'block'))$b$, $a$jsonb_build_object('id', m.team_id, 'role', m.role)$a$);
  if to_regprocedure('public.admin_merge_staff(bigint,text,bigint,bigint)') is not null then
    perform pg_temp.sb_back('public.admin_merge_staff(bigint,text,bigint,bigint)', $b$insert into team_members(team_id, staff_id, role, added_by, submits) select m.team_id, b.id, 'staff', v.id, m.submits from team_members m$b$, $a$insert into team_members(team_id, staff_id, role, added_by) select m.team_id, b.id, 'staff', v.id from team_members m$a$);
  end if;
end $do$;
drop function if exists public.admin_set_submits(bigint, text, bigint, bigint[], boolean);
drop function if exists public._unasked();
drop function if exists public._recent_staff();
drop function if exists public._since8();
notify pgrst, 'reload schema';
commit;
