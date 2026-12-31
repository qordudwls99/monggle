-- v2 근무를 내야 하는 사람 (2026-12-31 대표님: 관리만 하는 사람은 안 내도 된다. 내야 하는 관리자와 아닌 관리자를 나눈다)
-- 새 칸 team_members.submits 하나. 역할과 따로이고, 두 팀에서 일하면 팀마다 따로 정해요
--   켜짐(true)  그 팀의 미제출 목록 · 숫자 · 재촉 알림 · 근무표 후보에 들어요. 새로 들어온 사람과 다시 넣은 사람도 켜짐
--   꺼짐(false) 거기서 모두 빠져요. 그래도 본인이 내면 받아요 (submit_shift 는 이 칸을 보지 않아요)
-- 켜져 있어도 미제출로 세지 않는 사람. 저장하지 않고 _unasked() 가 그때그때 셈해요
--   쉬는 중(rest)       들어온 지 8주가 넘었고, 최근 8주 동안 흔적이 없는 사람. 흔적은 낸 희망, 근무와 야간(앞으로 잡힌 것, 게스트 이름으로 적힌 것도), 답을 기다리는 빈자리 신청. 하나라도 생기면 저절로 돌아와요
--   로그인 막힘(block)  파트너+ 가 풀렸거나, PIN 도 메이트유도 없어 들어올 수 없는 사람. 풀리면 저절로 돌아와요. 둘 다면 쉬는 중
--   셈은 여기 한 곳이에요: 재촉은 이 함수로 빼고, 화면은 admin_staff_directory 가 준 rest · block 을 읽기만 해요. 그래서 미제출 수와 보낸 수가 같아요
-- 처음 값 (칸을 만들 때 한 번만): 그 팀의 관리자이거나 종합 관리자이면서, 최근 8주 동안 어느 팀에도 흔적이 없으면(_recent_staff) 꺼짐. 나머지는 켜짐
-- 새 함수   admin_set_submits (그 팀의 관리자와 종합 관리자). 여러 명을 한 문장으로 켜고 꺼요. 이 칸 말고는 아무것도 쓰지 않아요
-- 고치는 것 (지금 DB 의 정의에서 그 줄만)
--   admin_remind_submission  켜져 있고 _unasked 가 아닌 사람에게만. 보낸 사람 자신도 안 냈으면 들어요 (화면의 미제출 수와 같게. 푸시는 본인에게 안 가요). PIN 없이 메이트유로만 로그인하는 사람도 받아요 (예전에는 목록에는 있는데 알림은 안 갔어요)
--   admin_remind_mateyou_link  쉬는 중인 사람에게는 보내지 않아요 (근무 제출을 꺼 둔 관리자에게는 그대로 가요)
--   admin_staff_directory    teams 의 팀마다 submits · rest · block 을 같이 줘요
--   admin_merge_staff        같은 사람 계정을 합칠 때 꺼 둔 값도 따라가요 (같은 이름 받기 SQL 이 있을 때만)
--   team_view                본인 것 submits 한 칸을 끝에 더해요 (팀에 없는 종합 관리자와 손님은 비어요)
-- 그대로인 것: 근무, 낸 희망, PIN, 로그인, 메이트유 연결, 알림 구독, 역할, 팀
-- 색인: 새로 만들지 않아요. team_members 는 기본 키(team_id, staff_id)로 팀 하나를 훑고(백여 줄), 쉬는 중은 부를 때마다 최근 8주의 근무와 답을 한 번만 모아 견줘요 (사람마다 다시 찾지 않아요)
-- 먼저: supabase-v2-teams.sql, supabase-v2-admin.sql. 순서: 이 파일 → 화면. 옛 화면은 새 칸을 모른 채 그대로 돌아요. 한 트랜잭션이고 여러 번 돌려도 같아요 (처음 값은 다시 정하지 않아요)
-- 되돌리기: 화면 먼저, 그다음 supabase-v2-submits-rollback.sql. 정해 둔 값은 남아서, 다시 넣으면 그대로예요
begin;
set local lock_timeout = '5s';
do $do$ begin
  if to_regprocedure('public._log(staff, bigint, text, jsonb)') is null then raise exception 'supabase-v2-admin.sql 을 먼저 넣어 주세요'; end if;
end $do$;

-- ── 1. 최근 8주에 흔적이 있는 사람 ── 처음 값과 쉬는 중이 같이 써요. 헷갈리면 넣어요 (여기 있으면 숨기지 않아요)
-- 하루는 아침 6시에 바뀌어요 (화면과 같아요). 낸 때와 들어온 때도 그 시각으로 견줘요
create or replace function public._since8() returns date language sql stable security definer set search_path to 'public' as $function$
  select ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date - 56;
$function$;
create or replace function public._recent_staff() returns table(staff_id bigint)
language sql stable security definer rows 100 set search_path to 'public' as $function$
  with d as (select _since8() as since)
  select x.staff_id from shifts x, d where x.work_date >= d.since and x.staff_id is not null
  union select x.staff_id from night_members x, d where x.work_date >= d.since and x.staff_id is not null
  union select (b.shift_row->>'staff_id')::bigint from closure_shift_backup b, d where b.work_date >= d.since and b.shift_row->>'staff_id' is not null   -- 휴무로 닫혀 잠시 빠진 근무
  union select a.staff_id from submission_answers a, d where a.updated_at >= (d.since + time '06:00') at time zone 'Asia/Seoul'
  union select a.applicant_id from slot_applications a join shifts x on x.id = a.shift_id, d where a.status = 'open' and x.work_date >= d.since            -- 신청하고 답을 기다리는 사람
  -- 직원인데 게스트 이름으로만 적힌 근무. 그 매장 팀에 같은 이름이 있으면 그 사람이에요 (같은 이름이 둘이면 둘 다)
  union select m.staff_id from (select x.guest_name as nm, x.workplace from shifts x, d where x.work_date >= d.since and x.staff_id is null and x.guest_name is not null
      union select x.member_name, x.workplace from night_members x, d where x.work_date >= d.since and x.staff_id is null and x.member_name is not null) g
    join stores w on w.name = g.workplace join team_members m on m.team_id = w.team_id
    join staff s on s.id = m.staff_id and lower(regexp_replace(normalize(s.name, NFC), '\s', '', 'g')) = lower(regexp_replace(normalize(g.nm, NFC), '\s', '', 'g'));
$function$;
revoke all on function public._since8(), public._recent_staff() from public, anon, authenticated;

-- ── 2. 칸과 처음 값 (한 번만) ──
do $do$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'team_members' and column_name = 'submits') then return; end if;
  alter table public.team_members add column submits boolean not null default true;
  update team_members m set submits = false from staff s
   where s.id = m.staff_id and (m.role = 'admin' or s.is_admin) and not exists (select 1 from _recent_staff() r where r.staff_id = s.id);
end $do$;

-- ── 3. 미제출로 세지 않는 사람 ── 팀과 사람의 짝, why = rest · block
-- 근무와 답은 어느 팀 것이든 봐요 (겸업이면 다른 팀에서 일해도 쉬는 중이 아니에요)
-- 들어온 때 = 그 팀에 들어온 때. 팀을 나눈 날 한꺼번에 넣은 줄은 (본점팀이 생긴 때와 같은 시각) 등록된 때로 봐요. 다시 넣은 사람과 다른 팀에 새로 든 사람은 그때부터 8주 동안 미제출에 보여요
-- 로그인 막힘은 staff_signin 이 막는 조건과 같아요: 메이트유 연결이 살아 있으면 파트너+ 를 보고 (관리자는 막히지 않아요), 연결이 없으면 PIN 이 있어야 해요. PIN 을 틀려 잠긴 사람은 메이트유로 들어올 수 있고 관리자가 풀 일이라 미제출에 남겨요
create or replace function public._unasked()
returns table(team_id bigint, staff_id bigint, why text)
language sql stable security definer rows 30 set search_path to 'public' as $function$
  with p as (select m.team_id, m.staff_id,
      case when m.joined_at = (select t.created_at from teams t where t.is_home) then s.created_at else greatest(s.created_at, m.joined_at) end < (_since8() + time '06:00') at time zone 'Asia/Seoul'
        and not exists (select 1 from _recent_staff() r where r.staff_id = m.staff_id) as rest,
      case when s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin) then s.mateyou_pp is false and not _any_admin(s.id) else s.pin is null end as block
    from team_members m join staff s on s.id = m.staff_id)
  select p.team_id, p.staff_id, case when p.rest then 'rest' else 'block' end from p where p.rest or p.block;
$function$;
revoke all on function public._unasked() from public, anon, authenticated;

-- ── 4. 켜고 끄기 ── 바뀐 사람 수를 돌려줘요. 한 명이라도 그 팀 사람이 아니면 아무도 바뀌지 않아요
create or replace function public.admin_set_submits(p_admin_id bigint, p_pin text, p_team bigint, p_staff_ids bigint[], p_on boolean)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; n int; ids bigint[] := array(select distinct x from unnest(p_staff_ids) x);
begin
  v := _need_admin(p_admin_id, p_pin);
  if p_team is null then raise exception '팀을 골라 주세요'; end if;
  t := _admin_team(v, p_team);
  if p_on is null then raise exception '켤지 끌지 골라 주세요'; end if;
  if cardinality(ids) = 0 then raise exception '직원을 골라 주세요'; end if;
  perform 1 from team_members where team_id = t and staff_id = any(ids) order by staff_id for update;   -- 두 관리자가 같은 사람들을 바꿔도 서로 기다리다 멈추지 않게
  if exists (select 1 from unnest(ids) x where not exists (select 1 from team_members m where m.team_id = t and m.staff_id = x)) then raise exception '직원을 찾을 수 없습니다'; end if;
  update team_members set submits = p_on where team_id = t and staff_id = any(ids) and submits is distinct from p_on;
  get diagnostics n = row_count;
  if n > 0 then perform _log(v, t, case when p_on then 'submits_on' else 'submits_off' end, jsonb_build_object('c', n, 's', case when cardinality(ids) = 1 then ids[1] end, 'ids', to_jsonb(ids))); end if;
  return n;
end; $function$;
revoke all on function public.admin_set_submits(bigint, text, bigint, bigint[], boolean) from public;
grant execute on function public.admin_set_submits(bigint, text, bigint, bigint[], boolean) to anon, authenticated, service_role;

-- ── 5. 있던 것에 한 줄씩 ── 정의를 통째로 다시 쓰지 않아요. 이미 바뀌었으면 지나가고, 모르는 모양이면 멈춰요
create or replace function pg_temp.sb_patch(f text, a text, b text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(f::regprocedure);
begin
  if position(b in d) > 0 then return; end if;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception '% 의 정의가 기대와 달라서 고치지 않았어요: %', f, a; end if;
  execute replace(d, a, b);
end $patch$;
do $do$
declare d text;
begin
  perform pg_temp.sb_patch('public.admin_remind_submission(bigint,text,text,bigint)', 'where s.pin is not null and s.id <> v.id', 'where m.submits and not exists (select 1 from _unasked() u where u.team_id = m.team_id and u.staff_id = m.staff_id)');
  perform pg_temp.sb_patch('public.admin_remind_mateyou_link(bigint,text,bigint)', $q$where s.pin is not null and s.id <> v.id$q$, $q$where s.pin is not null and s.id <> v.id and not (m.submits and exists (select 1 from _unasked() u where u.team_id = m.team_id and u.staff_id = m.staff_id and u.why = 'rest'))$q$);
  perform pg_temp.sb_patch('public.admin_staff_directory(bigint,text)', $a$jsonb_build_object('id', m.team_id, 'role', m.role)$a$, $b$jsonb_build_object('id', m.team_id, 'role', m.role, 'submits', m.submits, 'rest', (m.team_id, m.staff_id) in (select u.team_id, u.staff_id from _unasked() u where u.why = 'rest'), 'block', (m.team_id, m.staff_id) in (select u.team_id, u.staff_id from _unasked() u where u.why = 'block'))$b$);
  if to_regprocedure('public.admin_merge_staff(bigint,text,bigint,bigint)') is not null then
    perform pg_temp.sb_patch('public.admin_merge_staff(bigint,text,bigint,bigint)', $a$insert into team_members(team_id, staff_id, role, added_by) select m.team_id, b.id, 'staff', v.id from team_members m$a$, $b$insert into team_members(team_id, staff_id, role, added_by, submits) select m.team_id, b.id, 'staff', v.id, m.submits from team_members m$b$);
  end if;
  d := pg_get_viewdef('public.team_view'::regclass);
  if position('m.submits' in d) = 0 then
    if length(d) - length(replace(d, 'g.adm AS can_edit', '')) <> length('g.adm AS can_edit') then raise exception 'team_view 의 정의가 기대와 달라서 고치지 않았어요'; end if;
    execute 'create or replace view public.team_view with (security_barrier = true) as ' || replace(d, 'g.adm AS can_edit', 'g.adm AS can_edit, m.submits');
  end if;
end $do$;
notify pgrst, 'reload schema';
commit;
