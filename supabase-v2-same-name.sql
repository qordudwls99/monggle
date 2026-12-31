-- v2 같은 이름 받기 (2026-12-31 대표님: 이름이 같아도 가입하게, 매장과 사진으로 구분)
-- 규칙 하나: 같은 이름 가운데 PIN 을 쓰는 사람은 한 명뿐이에요. 나머지는 메이트유로만 로그인해요
--   그래서 이름 + PIN 으로 찾는 사람이 늘 한 명이고, 로그인 화면에서 사람을 고를 일이 없어요
--   PIN 자리는 번호가 작은(먼저 있던) 사람 것이에요. 트리거가 지켜서, PIN 을 만드는 함수를 예전 것으로 다시 넣어도 그대로예요
--
-- 바뀌는 것
--   제약   staff_name_key(이름 하나에 한 명) → staff_name_pin_key(이름 하나에 PIN 한 명)
--   트리거 staff_pin_seat
--   함수   staff_signin · mateyou_link (PIN 쓰는 사람만 찾기) · admin_add_staff · admin_rename_staff (자모를 모아서 견주기)
--          admin_set_default_pin (메이트유로 들어온 사람은 건너뛰기. 예전에는 연결이 끊겼어요)
--   새 함수 mateyou_join_same · admin_rename_same (새 화면만 불러요) · same_names (구분 글) · admin_merge_staff (잘못 만든 계정의 근무를 옮기고 지우기)
-- 그대로   mateyou_join · admin_rename_staff 는 같은 이름을 계속 거절해요. 그래서 이 파일만 들어간 동안에는 같은 이름이 생기지 않아요
-- 구분 글은 same_names 로 보는 사람마다 따로 읽어요. 알림과 기록에는 이름만 남겨요 (가린 매장 이름이 다른 팀에 나가지 않게)
--
-- 있던 함수는 지금 DB 의 정의에서 그 줄만 고쳐요. 그래서 퇴사 처리가 같은 함수에 넣은 것이 그대로 남아요
-- 먼저: supabase-v2-team-pick.sql, supabase-v2-admin.sql, 퇴사 처리 SQL. 순서: 이 파일 → 화면
-- 적용: 한 트랜잭션이고 여러 번 돌려도 같아요. 되돌리기: supabase-v2-same-name-rollback.sql. 같은 이름이 이미 있으면 supabase-v2-same-name-stop.sql (새로 받기만 멈춰요)

begin;
set local lock_timeout = '5s';
do $do$ begin
  if to_regclass('public.team_removed_members') is null or to_regclass('public.admin_logs') is null then raise exception 'supabase-v2-team-pick.sql 과 supabase-v2-admin.sql 을 먼저 넣어 주세요'; end if;
end $do$;

-- 정의를 통째로 다시 쓰지 않고, 지금 DB 에 있는 정의에서 그 줄만 바꿔요. 다른 파일(퇴사 처리 등)이 같은 함수에 넣은 것이 사라지지 않게. 이미 바뀌었으면 그냥 지나가고, 모르는 모양이면 멈춰요
create or replace function pg_temp.sn_patch(f text, a text, b text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(f::regprocedure);
begin
  if position(b in d) > 0 then
    if position(a in replace(d, b, '')) > 0 then raise exception '% 에 고친 줄과 안 고친 줄이 함께 있어요: %', f, a; end if;
    return;
  end if;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '% 의 정의가 기대와 달라서 고치지 않았어요: %', f, a; end if;
  execute replace(d, a, b);
end $patch$;

-- 그만둔 사람인가 (퇴사 처리 SQL 의 _left). 그 SQL 이 없으면 언제나 아니에요. 퇴사 처리를 넣은 뒤에는 이 파일을 다시 넣어야 해요
do $do$ begin
  execute format('create or replace function public._gone(s staff) returns boolean language sql stable security definer set search_path to %L as %L', 'public', case when to_regprocedure('public._left(staff)') is null then 'select false' else 'select _left(s)' end);
end $do$;

-- ── 1. 이름 하나에 PIN 한 명 ──
create unique index if not exists staff_name_pin_key on public.staff(name) where pin is not null;

create or replace function public._staff_pin_seat()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare had boolean := tg_op = 'UPDATE' and old.pin is not null; nm text := normalize(new.name, NFC);
begin
  -- 이미 PIN 을 쓰던 사람이 PIN 만 바꾸는 것은 언제나 돼요
  if had and new.name = old.name then return new; end if;
  if exists (select 1 from staff o where o.id <> new.id and normalize(o.name, NFC) = nm and not _gone(o) and (had or o.pin is not null or o.id < new.id)) then
    if had then raise exception 'PIN을 쓰는 사람은 이미 있는 이름으로 바꿀 수 없어요'; end if;
    raise exception '같은 이름이 있어서 PIN을 만들 수 없어요';
  end if;
  -- PIN 없이 메이트유로만 쓰던 사람에게 PIN 이 생겨도 연결은 그대로예요 (표식이 PIN 으로 만들어져서 새로 적어요). PIN 을 바꾸거나 초기화하면 예전처럼 끊겨요
  if tg_op = 'UPDATE' and old.pin is null and new.mateyou_member_id is not null and new.mateyou_member_id = old.mateyou_member_id and old.mateyou_pin_tag is not distinct from _mateyou_pin_tag(null) then
    new.mateyou_pin_tag := _mateyou_pin_tag(new.pin); end if;
  -- 그만둔 사람이 PIN 자리를 쥐고 있으면 비워요. 메이트유 연결이 살아 있으면 표식도 새로 적어서, 다시 들어왔을 때 메이트유로 로그인돼요
  update staff o set pin = null, pin_temp = false, failed_attempts = 0, locked = false,
         mateyou_pin_tag = case when o.mateyou_member_id is not null and o.mateyou_pin_tag is not distinct from _mateyou_pin_tag(o.pin) then _mateyou_pin_tag(null) else o.mateyou_pin_tag end
   where o.id <> new.id and o.pin is not null and normalize(o.name, NFC) = nm and _gone(o);
  return new;
end $function$;
create or replace trigger staff_pin_seat before insert or update of pin, name on public.staff for each row when (new.pin is not null) execute function public._staff_pin_seat();

-- ── 2. 로그인 · 연결: PIN 을 쓰는 사람만 찾아요. PIN 이 없는 이름은 없는 이름과 똑같이 답해요 ──
select pg_temp.sn_patch($q$public.staff_signin(text,text)$q$, $q$where staff.name = p_name for update$q$, $q$where staff.name = p_name and staff.pin is not null for update$q$);
select pg_temp.sn_patch($q$public.mateyou_link(text,text,text)$q$, $q$where staff.name = btrim(coalesce(p_name, '')) for update$q$, $q$where staff.name = btrim(coalesce(p_name, '')) and staff.pin is not null for update$q$);

-- ── 3. 같은 이름으로 가입 · 이름 바꾸기 ── p_same 없이 부르면 바꾸지 않고 같은 이름이 있다고만 알려요. 화면이 한 번 물은 뒤 p_same 으로 다시 불러요
-- mateyou_join 의 지금 정의에서 만들어요. 같은 이름을 거절하는 줄만 다르고, 물어봐야 하는지(same)를 하나 더 줘요
do $do$
declare d text := pg_get_functiondef('public.mateyou_join(text,text)'::regprocedure); r record;
begin
  for r in select * from (values
    (1, 'public.mateyou_join(p_link text, p_name text)', 'public.mateyou_join_same(p_link text, p_name text, p_same boolean DEFAULT false)'),
    (1, 'token text, err text)', 'token text, err text, same boolean)'),
    (1, 'if exists (select 1 from staff x where x.name = nm) then', 'if not coalesce(p_same, false) and exists (select 1 from staff x where normalize(x.name, NFC) = nm) then'),
    (0, '::text;', '::text, false;'),
    (1, $q$'쓸 수 없는 닉네임이에요.'::text, false;$q$, $q$'같은 이름이 있어요.'::text, true;$q$),
    (1, $q$case when cn = 'staff_name_key' then '쓸 수 없는 닉네임이에요.' else '이 메이트유 계정은 이미 가입돼 있어요. 다시 로그인해 주세요.' end;$q$, $q$'이 메이트유 계정은 이미 가입돼 있어요. 다시 로그인해 주세요.'::text, false;$q$)) v(n, a, b) loop
    if (r.n = 1 and length(d) - length(replace(d, r.a, '')) <> length(r.a)) or position(r.a in d) = 0 then raise exception 'mateyou_join 의 정의가 기대와 달라서 만들지 않았어요: %', r.a; end if;
    d := replace(d, r.a, r.b);
  end loop;
  execute d;
end $do$;

-- 바꿨으면 true, 같은 이름이 있어서 물어봐야 하면 false
create or replace function public.admin_rename_same(p_admin_id bigint, p_pin text, p_target_id bigint, p_name text, p_same boolean default false)
returns boolean
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; nm text := normalize(btrim(coalesce(p_name, '')), NFC);
begin
  v := _need_person(p_admin_id, p_pin, p_target_id);
  if nm = '' then raise exception '이름을 입력하세요'; end if;
  if not coalesce(p_same, false) and exists (select 1 from staff where normalize(name, NFC) = nm and id <> p_target_id) then return false; end if;
  perform _log_person(v, p_target_id, 'rename', jsonb_build_object('from', (select name from staff where id = p_target_id), 'n', nm));
  update staff set name = nm where id = p_target_id;
  return true;
end; $function$;

-- ── 4. 직원 추가 · 예전 이름 바꾸기: 같은 이름은 계속 거절. 자모가 풀린 글자도 같은 이름으로 봐요. 그만둔 사람의 이름으로는 추가할 수 있어요 ──
select pg_temp.sn_patch($q$public.admin_add_staff(bigint,text,text,text,boolean,bigint)$q$, $q$from staff where name = btrim(p_name)) then$q$, $q$from staff s where normalize(s.name, NFC) = normalize(btrim(p_name), NFC) and not _gone(s)) then$q$);
select pg_temp.sn_patch($q$public.admin_add_staff(bigint,text,text,text,boolean,bigint)$q$, $q$values (btrim(p_name), np,$q$, $q$values (normalize(btrim(p_name), NFC), np,$q$);
select pg_temp.sn_patch($q$public.admin_rename_staff(bigint,text,bigint,text)$q$, $q$where name = trim(p_name) and id <> p_target_id$q$, $q$where normalize(name, NFC) = normalize(trim(p_name), NFC) and id <> p_target_id$q$);
select pg_temp.sn_patch($q$public.admin_rename_staff(bigint,text,bigint,text)$q$, $q$'n', trim(p_name)$q$, $q$'n', normalize(trim(p_name), NFC)$q$);
select pg_temp.sn_patch($q$public.admin_rename_staff(bigint,text,bigint,text)$q$, $q$set name = trim(p_name) where$q$, $q$set name = normalize(trim(p_name), NFC) where$q$);

-- ── 5. PIN 없는 직원에게 한 번에: 메이트유로 들어온 사람은 PIN 이 필요 없고, 생기면 연결이 끊겨요. 그만둔 사람도 빼요 ──
create or replace function public._pin_bulk(s staff) returns boolean language sql stable security definer set search_path to 'public' as $function$
  select s.pin is null and not (s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin)) and not _gone(s)
     and not exists (select 1 from staff o where o.id <> s.id and normalize(o.name, NFC) = normalize(s.name, NFC) and not _gone(o) and (o.pin is not null or o.id < s.id));
$function$;
do $do$ declare d text := pg_get_functiondef('public.admin_set_default_pin(bigint,text,text)'::regprocedure); begin
  if (select count(*) from regexp_matches(d, 'pin_temp = true where [^;]*;', 'g')) <> 1 then raise exception 'admin_set_default_pin 의 정의가 기대와 달라서 고치지 않았어요'; end if;
  execute regexp_replace(d, 'pin_temp = true where [^;]*;', 'pin_temp = true where _pin_bulk(staff);');
end $do$;

-- ── 6. 구분 글 ── 내가 볼 수 있는 사람 가운데 이름이 같은 사람만. 같은 이름이 없으면 빈 답
-- 매장은 shift_view 로 읽어서 볼 수 없는 매장과 공개 전 달은 나오지 않아요. 팀을 기다리는 사람은 종합 관리자에게만 나와요 (팀 관리자에게는 이름만)
create or replace function public.same_names()
returns table(id bigint, hint text, since text, avatar_url text) language sql stable security definer set search_path to 'public' as $function$
  with g as (select team_id, adm, staff_id from _req_teams() where signed),
  w as (select staff_id, workplace, work_date from shift_view where staff_id is not null and exists (select 1 from g)
        union all select staff_id, workplace, work_date from night_member_view where staff_id is not null and exists (select 1 from g)),
  people as (select m.staff_id as id from g join team_members m using (team_id) union select r.staff_id from g join team_removed r using (team_id) where g.adm union select staff_id from w
             union select s.id from staff s where exists (select 1 from g join staff me on me.id = g.staff_id where me.is_admin)),   -- 종합 관리자는 팀을 고르기 전인 사람도. 새 계정과 원래 사람을 헷갈려 지우지 않게
  named as (select s.id, normalize(s.name, NFC) as name, s.avatar_url, s.created_at at time zone 'Asia/Seoul' as at from staff s join people using (id)),
  twin as (select n.*, (select workplace from w where w.staff_id = n.id and work_date between current_date - 60 and current_date + 45 group by workplace order by count(*) desc, workplace limit 1) as st
             from named n where n.name in (select name from named group by name having count(*) > 1)),
  k as (select t.*, count(*) over (partition by name, st) as c1, count(*) over (partition by name, at::date) as c2 from twin t),
  j as (select k.*, to_char(at, case when c2 > 1 then 'FMMM/FMDD HH24:MI' else 'FMMM/FMDD' end) || ' 가입' as jn from k)
  select id, concat_ws(' · ', st, case when st is null or c1 > 1 then jn end), jn, avatar_url from j order by name, id;
$function$;

-- ── 7. 잘못 만든 계정: 근무 · 야간 · 희망 · 신청 · 대타 · 팀을 같은 이름의 먼저 있던 사람에게 옮기고 지워요 ──
-- 먼저 있던 사람의 PIN, 로그인, 메이트유 연결은 그대로예요. 그 사람이 이미 서 있는 날은 옮기지 않아요 (left). 본인은 메이트유로 다시 들어와 PIN 으로 이어요
create or replace function public.admin_merge_staff(p_admin_id bigint, p_pin text, p_target_id bigint, p_to_id bigint)
returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; a staff; b staff; r record; n int := 0; l int := 0; ms uuid[];
begin
  v := _need_super(p_admin_id, p_pin);
  if p_target_id = p_admin_id then raise exception '본인 계정은 삭제할 수 없어요'; end if;
  perform 1 from staff where id in (p_target_id, p_to_id) order by id for update;
  select * into a from staff where id = p_target_id; select * into b from staff where id = p_to_id;
  if a.id is null or b.id is null then raise exception '직원을 찾을 수 없습니다'; end if;
  if normalize(a.name, NFC) <> normalize(b.name, NFC) or b.id >= a.id then raise exception '같은 이름의 먼저 있던 사람에게만 옮길 수 있어요'; end if;
  -- 팀부터 옮겨요. 관리자가 뺀 팀은 빼고. 먼저 있던 사람이 퇴사했으면 새 계정의 팀으로 다시 들어와요
  insert into team_members(team_id, staff_id, role, added_by) select m.team_id, b.id, 'staff', v.id from team_members m
    where m.staff_id = a.id and (_gone(b) or not exists (select 1 from team_removed x where x.team_id = m.team_id and x.staff_id = b.id)) on conflict do nothing;
  for r in select 'd' k, id from shifts where staff_id = a.id union all select 'n', id from night_members where staff_id = a.id order by 1, 2 loop
    begin
      if r.k = 'd' then update shifts set staff_id = b.id where id = r.id; else update night_members set staff_id = b.id where id = r.id; end if;
      n := n + 1;
    exception when raise_exception or unique_violation then l := l + 1;   -- _shift_once: 그 사람이 이미 서 있는 자리
    end;
  end loop;
  -- 못 옮긴 줄: 주간은 빈 자리로, 야간은 지워요. 휴무로 담아 둔 근무는 풀 때 먼저 있던 사람에게 돌아가게
  update swap_requests set status = 'cancelled', resolved_at = now() where status = 'open' and shift_id in (select id from shifts where staff_id = a.id);   -- 남겨 두면 다른 직원이 수락해 그 자리에 들어가요
  update shifts set staff_id = null, status = 'confirmed' where staff_id = a.id;
  delete from night_members where staff_id = a.id;
  update closure_shift_backup set shift_row = jsonb_set(shift_row, '{staff_id}', to_jsonb(b.id)) where (shift_row->>'staff_id')::bigint = a.id;
  update submission_answers x set staff_id = b.id where staff_id = a.id and not exists (select 1 from submission_answers y where y.team_id = x.team_id and y.staff_id = b.id and y.qkey = x.qkey);
  update slot_applications x set applicant_id = b.id where applicant_id = a.id and not exists (select 1 from slot_applications y where y.shift_id = x.shift_id and y.applicant_id = b.id);
  update swap_requests set requester_id = b.id where requester_id = a.id;
  update swap_requests set taker_id = b.id where taker_id = a.id;
  update swap_comments set author_id = b.id where author_id = a.id;
  update staff set waiting = false where id = b.id and waiting and exists (select 1 from team_members where staff_id = b.id);
  perform _log_person(v, a.id, 'staff_merge', jsonb_build_object('c', n));
  ms := array(select member_id from mateyou_members where staff_id = a.id);
  perform admin_delete_staff(p_admin_id, p_pin, a.id);
  -- 지우면서 남은 「뺀 사람」 표시는 뺀 것이 아니라 합친 것이라 지워요
  delete from team_removed_members x using team_members m where m.staff_id = b.id and m.team_id = x.team_id and x.member_id = any(ms);
  return jsonb_build_object('n', n, 'left', l);
end; $function$;

-- ── 8. 권한 ──
revoke all on function public._staff_pin_seat(), public._gone(staff), public._pin_bulk(staff) from public, anon, authenticated;
do $do$
declare r record;
begin
  for r in select p.oid::regprocedure::text f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('mateyou_join_same','admin_rename_same','same_names','admin_merge_staff') loop
    execute format('revoke all on function %s from public', r.f);
    execute format('grant execute on function %s to anon, authenticated, service_role', r.f); end loop;
end $do$;

-- 맨 끝: 위의 함수가 모두 들어간 다음에 예전 제약을 풀어요
alter table public.staff drop constraint if exists staff_name_key;
notify pgrst, 'reload schema';
commit;
