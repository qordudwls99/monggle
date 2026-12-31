-- v2 퇴사 처리 (2026-12-31)
-- 지난 근무와 이름은 그대로 두고 로그인만 막아요. 다시 팀에 넣으면 예전 PIN 과 메이트유 연결로 그대로 들어와요. 새 칸은 없어요
--
-- 퇴사한 사람 = 팀이 하나도 없고, 팀을 기다리는 중(waiting)도 아니고, 종합 관리자도 아닌 사람. 판단은 _left() 에서만 해요
--   막는 곳: _verify · _mateyou_verify · _req_teams (켜 둔 화면), staff_signin · mateyou_link (PIN), _mateyou_resolve · _mateyou_link_member (메이트유 로그인과 새 가입)
--   막혔다는 글은 PIN 이 맞거나 메이트유로 본인이 확인된 뒤에만 나와요. 틀린 PIN 과 없는 이름은 지금과 같은 글이에요
-- 새로 생기는 것: _left · _left_member · _leave_team · _leave_lock · _shift_member · _swap_member(트리거), admin_leave_staff (종합 관리자)
-- 바뀌는 것
--   admin_set_member    팀에서 빼도 켜 둔 로그인을 지우지 않아요. 남은 팀이 없으면 막히고, 다른 팀에 넣으면 그대로 이어져요. p_keep_today 면 오늘 근무는 남겨요
--   join_teams · admin_set_default_pin   퇴사와 동시에 부른 팀 고르기를 막고, 임시 PIN 을 퇴사한 사람에게는 정하지 않아요 (메이트유 연결이 끊기지 않게)
--   _untrash            지난 근무는 그만둔 사람 것도 되돌릴 수 있어요
--   admin_set_role      팀이 없는 종합 관리자는 팀을 정한 뒤에 내려요 (내리는 순간 로그인이 막히지 않게)
--   admin_delete_staff  근무 기록이 있으면 지우지 않아요
--   shift_view · night_member_view  손님에게는 퇴사한 사람의 사진과 인스타가 비어요. 지금 정의에서 두 칸만 바꿔서, 다른 파일이 고친 칸은 그대로예요
--   shifts · night_members  오늘부터의 근무에는 그 팀 사람만 들어가요. 휴무를 풀며 되살리는 근무는 빈 자리로, 그 사람의 대타 글과 신청은 닫힌 채로
--
-- 먼저: supabase-v2-team-pick.sql, supabase-v2-admin.sql. 그 둘을 다시 넣으면 막은 것이 풀리니, 이 파일이 들어가 있으면 멈추게 했어요
-- 순서: 이 파일 → notify → 화면. 되돌리기: 화면 먼저, 그다음 supabase-v2-leave-rollback.sql
-- 로그인 함수를 고치는 다음 작업은 이 파일의 정의 위에서 고쳐 주세요. _left 를 보는 줄이 빠지면 퇴사한 사람이 다시 들어와요 (tests/teams/run.mjs 가 잡아요)
begin;
set local lock_timeout = '5s';   -- 누가 쓰는 중이면 기다리다 멈춰요. 바뀐 것 없이 끝나니 다시 넣으면 돼요
do $do$ begin
  if to_regprocedure('public._mateyou_verify(bigint, text)') is null then raise exception 'supabase-v2-team-pick.sql 을 먼저 넣어 주세요'; end if;
  if to_regprocedure('public._log_person(staff, bigint, text, jsonb)') is null then raise exception 'supabase-v2-admin.sql 을 먼저 넣어 주세요'; end if;
end $do$;

-- 퇴사한 사람 = 팀이 하나도 없고, 팀을 기다리는 중도 아니고, 종합 관리자도 아닌 사람. 판단은 여기서만
create or replace function public._left(s staff) returns boolean language sql stable security definer set search_path to 'public' as $function$
  select coalesce(s.id is not null and not s.is_admin and not s.waiting and not exists (select 1 from team_members m where m.staff_id = s.id), false);
$function$;
-- 이 메이트유가 퇴사한 사람 것인가. 같은 메이트유로 이어졌던 일하는 사람이 있으면 아니에요
create or replace function public._left_member(m uuid) returns boolean language sql stable security definer set search_path to 'public' as $function$
  select coalesce(bool_and(_left(s)), false) from mateyou_members h join staff s on s.id = h.staff_id where h.member_id = m;
$function$;
revoke all on function public._left(staff), public._left_member(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public._verify(p_staff_id bigint, p_pin text)
 RETURNS staff
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.* from staff s
   where s.id = p_staff_id and not _left(s)
     and exists (select 1 from staff_sessions ss
                  where ss.staff_id = s.id and ss.token_hash = _token_hash(p_pin));
$function$;

CREATE OR REPLACE FUNCTION public._req_teams()
 RETURNS TABLE(team_id bigint, adm boolean, signed boolean, staff_id bigint, is_default boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER ROWS 3
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare h json := nullif(current_setting('request.headers', true), '')::json; s staff; sl text := nullif(h->>'x-moe-team', '');
begin
  select st.* into s from staff_sessions ss join staff st on st.id = ss.staff_id where ss.token_hash = _token_hash(h->>'x-moe-token') and not _left(st);
  if s.id is not null then
    return query select t.id, s.is_admin or coalesce(m.role = 'admin', false), true, s.id, t.id = _default_team(s.id)
      from teams t left join team_members m on m.team_id = t.id and m.staff_id = s.id
     where s.is_admin or m.staff_id is not null;
  else
    -- 기본 팀(옛 화면이 읽는 달 상태)은 언제나 하나: 주소를 연 팀, 주소가 없으면 본점팀
    return query select t.id, false, false, null::bigint, sl is not null or t.is_home from teams t
     where case when sl is null then t.is_home or t.on_home else t.slug = sl end
       and exists (select 1 from stores x where x.team_id = t.id and not x.hidden);
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public._mateyou_verify(p_staff_id bigint, p_pin text)
 RETURNS staff
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.* from staff s
   where s.id = p_staff_id and not _left(s) and s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin)
     and (s.mateyou_pp is not false or _any_admin(s.id))
     and exists (select 1 from staff_sessions ss join mateyou_sessions ms on ms.token_hash = ss.token_hash
                  where ss.staff_id = s.id and ss.token_hash = _token_hash(p_pin));
$function$;

CREATE OR REPLACE FUNCTION public.staff_signin(p_name text, p_pin text)
 RETURNS TABLE(id bigint, name text, is_admin boolean, avatar_url text, pin_temp boolean, token text, err text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare s staff; tk text; n int;
begin
  select * into s from staff where staff.name = p_name for update;
  if s.id is null then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, '이름 또는 PIN이 올바르지 않아요.'::text;
    return;
  end if;
  if s.locked then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '계정이 잠겼어요. 관리자에게 문의하세요.'::text;
    return;
  end if;
  if s.pin is not null and s.pin = p_pin then
    update staff set failed_attempts = 0 where staff.id = s.id;
    if _left(s) then   -- PIN 이 맞은 본인에게만 알려요
      return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, '퇴사 처리된 계정이에요. 관리자에게 문의하세요.'::text;
      return;
    end if;
    if s.mateyou_pp is false and not _any_admin(s.id) and s.mateyou_member_id is not null
       and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin) then
      return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
        '파트너+가 해제돼 로그인할 수 없어요. 관리자에게 문의하세요.'::text;
      return;
    end if;
    tk := 'tk_' || encode(extensions.gen_random_bytes(32), 'hex');
    insert into staff_sessions(token_hash, staff_id) values (_token_hash(tk), s.id);
    return query select s.id, s.name, s.is_admin, s.avatar_url, coalesce(s.pin_temp, false), tk, null::text;
  else
    update staff set failed_attempts = staff.failed_attempts + 1,
                     locked = (staff.failed_attempts + 1 >= 5)
      where staff.id = s.id
      returning staff.failed_attempts into n;
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      case when n >= 5 then '5회 틀려 계정이 잠겼어요. 관리자에게 문의하세요.'
           else '이름 또는 PIN이 올바르지 않아요.' end;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.mateyou_link(p_link text, p_name text, p_pin text)
 RETURNS TABLE(id bigint, name text, is_admin boolean, avatar_url text, pin_temp boolean, token text, err text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare t mateyou_link_tickets; m uuid; s staff; n int; av text;
begin
  t := _mateyou_link_member(p_link);
  m := t.member_id;
  if m is null then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '메이트유 로그인 시간이 지났어요. 다시 시도해 주세요.'::text;
    return;
  end if;
  select * into s from staff where staff.name = btrim(coalesce(p_name, '')) for update;
  if s.id is null then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, '이름 또는 PIN이 올바르지 않아요.'::text;
    return;
  end if;
  if s.locked then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '계정이 잠겼어요. 관리자에게 문의하세요.'::text;
    return;
  end if;
  if s.pin is not null and s.pin = p_pin then
    if _left(s) then   -- PIN 이 맞은 본인에게만 알려요
      return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, '퇴사 처리된 계정이에요. 관리자에게 문의하세요.'::text;
      return;
    end if;
    if not t.pp and not _any_admin(s.id) then
      update staff set failed_attempts = 0 where staff.id = s.id;
      return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
        '파트너+만 메이트유로 연결할 수 있어요.'::text;
      return;
    end if;
    -- PIN 을 아는 사람이 이 이름의 연결을 정해요: 이 메이트유가 다른 이름에 붙어 있었으면 떼고, 이 이름에 다른 메이트유가 있었으면 바꿔요
    update staff set mateyou_member_id = null, mateyou_pin_tag = null, mateyou_pp = null, mateyou_name = null, mateyou_avatar = null
     where staff.mateyou_member_id = m and staff.id <> s.id;
    update staff set failed_attempts = 0, mateyou_member_id = m, mateyou_pin_tag = _mateyou_pin_tag(s.pin), mateyou_pp = t.pp,
                     mateyou_name = case when staff.mateyou_member_id = m then staff.mateyou_name end,
                     mateyou_avatar = case when staff.mateyou_member_id = m then staff.mateyou_avatar end
     where staff.id = s.id;
    perform _mateyou_apply_prof(s.id, t.prof);
    select staff.avatar_url into av from staff where staff.id = s.id;
    delete from mateyou_link_tickets where member_id = m;
    return query select s.id, s.name, s.is_admin, av, coalesce(s.pin_temp, false), _mateyou_session(s.id), null::text;
  else
    update staff set failed_attempts = staff.failed_attempts + 1,
                     locked = (staff.failed_attempts + 1 >= 5)
      where staff.id = s.id
      returning staff.failed_attempts into n;
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      case when n >= 5 then '5회 틀려 계정이 잠겼어요. 관리자에게 문의하세요.'
           else '이름 또는 PIN이 올바르지 않아요.' end;
  end if;
exception when unique_violation then
  return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
    '잠시 뒤 다시 시도해 주세요.'::text;
end $function$;

CREATE OR REPLACE FUNCTION public._mateyou_link_member(p_link text)
 RETURNS mateyou_link_tickets
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from mateyou_link_tickets
   where token_hash = _token_hash(coalesce(p_link, '')) and expires_at > now() and not _left_member(member_id)
$function$;

CREATE OR REPLACE FUNCTION public._mateyou_resolve(m uuid, p_pp boolean, p_prof jsonb)
 RETURNS TABLE(id bigint, name text, is_admin boolean, avatar_url text, pin_temp boolean, token text, link text, err text, pp boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare s staff; lk text; av text;
begin
  select * into s from staff where staff.mateyou_member_id = m;
  -- 메이트유로 본인이 확인된 뒤예요. 연결이 풀린 뒤라도 그 번호를 기억해서 새로 가입하는 길을 막아요
  if _left(s) or (s.id is null and _left_member(m)) then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, null::text, '퇴사 처리된 계정이에요. 관리자에게 문의하세요.'::text, p_pp;
    return;
  end if;
  if s.id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin) then
    update staff set mateyou_pp = p_pp where staff.id = s.id;
    if not p_pp and not _any_admin(s.id) then
      delete from staff_sessions where staff_sessions.staff_id = s.id;
      return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, null::text,
        '파트너+만 메이트유로 로그인할 수 있어요.'::text, p_pp;
      return;
    end if;
    perform _mateyou_apply_prof(s.id, p_prof);
    select staff.avatar_url into av from staff where staff.id = s.id;
    return query select s.id, s.name, s.is_admin, av, false, _mateyou_session(s.id), null::text, null::text, p_pp;
    return;
  end if;
  if s.id is not null then
    update staff set mateyou_member_id = null, mateyou_pin_tag = null, mateyou_pp = null, mateyou_name = null, mateyou_avatar = null
     where staff.id = s.id;
  end if;
  delete from mateyou_link_tickets where expires_at < now();
  lk := 'ml_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into mateyou_link_tickets(token_hash, member_id, expires_at, pp, prof) values (_token_hash(lk), m, now() + interval '10 minutes', p_pp, p_prof);
  return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, lk, null::text, p_pp;
end $function$;

-- 표로 짜기(_lock_days)와 같은 잠금을 같은 순서로 먼저 잡아요. 직원 줄부터 잡으면 짜는 중인 관리자와 서로 기다리다 멈춰요
create or replace function public._leave_lock(p_team bigint, p_target bigint, p_from date) returns void language plpgsql security definer set search_path to 'public' as $function$
declare m text;
begin
  for m in select distinct to_char(x.work_date, 'YYYY-MM') from (select staff_id, workplace, work_date from shifts union all select staff_id, workplace, work_date from night_members) x join stores s on s.name = x.workplace
            where s.team_id = p_team and x.staff_id = p_target and x.work_date >= p_from order by 1 loop
    perform pg_advisory_xact_lock(hashtext('admin_month:' || p_team || ':' || m));
  end loop;
end; $function$;
revoke all on function public._leave_lock(bigint, bigint, date) from public, anon, authenticated;
-- 한 팀에서 빼기. p_from 부터의 근무를 비워요. 지난 근무는 그대로
create or replace function public._leave_team(p_team bigint, p_target bigint, p_from date) returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  update swap_requests r set status = 'cancelled', resolved_at = now() from shifts sh join stores x on x.name = sh.workplace
    where r.shift_id = sh.id and x.team_id = p_team and sh.staff_id = p_target and sh.work_date >= p_from and r.status = 'open';
  update shifts sh set staff_id = null, status = 'confirmed' from stores x where x.name = sh.workplace and x.team_id = p_team and sh.staff_id = p_target and sh.work_date >= p_from;
  delete from night_members n using stores x where x.name = n.workplace and x.team_id = p_team and n.staff_id = p_target and n.work_date >= p_from;
  update slot_applications a set status = 'rejected' from shifts sh join stores x on x.name = sh.workplace
    where a.shift_id = sh.id and x.team_id = p_team and a.applicant_id = p_target and a.status = 'open';
  delete from team_members where team_id = p_team and staff_id = p_target;
end; $function$;
revoke all on function public._leave_team(bigint, bigint, date) from public, anon, authenticated;

-- 인자가 하나 늘어서 옛 모양을 지우고 다시 만들어요. 옛 화면은 다섯만 보내도 돼요
drop function if exists public.admin_set_member(bigint, text, bigint, bigint, text);
CREATE OR REPLACE FUNCTION public.admin_set_member(p_admin_id bigint, p_pin text, p_team bigint, p_target_id bigint, p_role text, p_keep_today boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; t bigint; s staff; cur text; others int; np text; x bigint; upto date := ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date + coalesce(p_keep_today, false)::int;   -- 이날부터 비워요
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  if p_role is null or p_role not in ('none','staff','admin') then raise exception '역할이 올바르지 않습니다'; end if;
  if p_role = 'none' then
    for x in select id from teams where id = t or not exists (select 1 from team_members where staff_id = p_target_id and team_id <> t) order by id loop perform _leave_lock(x, p_target_id, upto); end loop;
  end if;
  select * into s from staff where id = p_target_id for update;
  select role into cur from team_members where team_id = t and staff_id = p_target_id;
  select count(*) into others from team_members where staff_id = p_target_id and team_id <> t;
  if not v.is_admin then
    if s.id is null or (cur is null and not (s.waiting and others = 0)) then raise exception '직원을 찾을 수 없습니다'; end if;
    -- 팀 관리자는 기다리는 사람을 직원으로 넣기와, 직원 빼기만
    if p_role = 'admin' or cur = 'admin' or s.is_admin then raise exception '종합 관리자에게 문의해 주세요'; end if;
  elsif s.id is null then raise exception '직원을 찾을 수 없습니다'; end if;
  if p_role = 'none' then
    if cur is null then return null; end if;
    -- 켜 둔 로그인은 지우지 않아요. 남은 팀이 없으면 _left 가 막고, 다른 팀에 넣으면 그대로 이어져요
    perform _leave_team(t, p_target_id, upto);
    -- 마지막 팀이면 퇴사와 같아요. 예전에 빠진 팀에 남은 앞날 근무까지 비워요
    if others = 0 and not s.is_admin then for x in select id from teams where id <> t order by id loop perform _leave_team(x, p_target_id, upto); end loop; end if;
    perform _log(v, t, 'member_out', jsonb_build_object('s', p_target_id));
    return null;
  end if;
  insert into team_members(team_id, staff_id, role, added_by) values (t, p_target_id, p_role, v.id)
    on conflict (team_id, staff_id) do update set role = excluded.role;
  update staff set waiting = false where id = p_target_id and waiting;
  -- 팀에 들어가거나 역할이 바뀌어도 PIN, 로그인, 메이트유 연결은 그대로예요 (대표님 2026-12-31). 두 팀 직원의 PIN 은 종합 관리자만 바꿔요
  if cur is distinct from p_role then perform _log(v, t, case when cur is null then 'member_in' when p_role = 'admin' then 'member_admin' else 'member_staff' end, jsonb_build_object('s', p_target_id, 'r', p_role)); end if;
  return np;
end; $function$;
revoke all on function public.admin_set_member(bigint, text, bigint, bigint, text, boolean) from public;
grant execute on function public.admin_set_member(bigint, text, bigint, bigint, text, boolean) to anon, authenticated, service_role;

-- 퇴사 처리: 모든 팀에서 한 번에. p_keep_today 면 오늘 근무는 남겨요
create or replace function public.admin_leave_staff(p_admin_id bigint, p_pin text, p_target_id bigint, p_keep_today boolean default false)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v staff; s staff; t bigint; upto date := ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date + coalesce(p_keep_today, false)::int;
begin
  v := _need_super(p_admin_id, p_pin);
  if p_target_id = v.id then raise exception '본인은 퇴사 처리할 수 없어요'; end if;
  for t in select id from teams order by id loop perform _leave_lock(t, p_target_id, upto); end loop;
  select * into s from staff where id = p_target_id for update;
  if s.id is null then raise exception '직원을 찾을 수 없습니다'; end if;
  if s.is_admin then raise exception '종합 관리자 권한을 먼저 내려 주세요'; end if;
  perform _log_person(v, s.id, 'leave');
  -- 지금 속한 팀만이 아니라 모든 팀. 예전에 빠진 팀에 앞날 근무가 남아 있을 수도 있어요
  for t in select id from teams order by id loop perform _leave_team(t, s.id, upto); end loop;
  update staff set waiting = false where id = s.id and waiting;   -- 팀을 기다리던 사람도 돌려보낼 수 있어요
  delete from staff_sessions where staff_id = s.id;
end; $function$;
revoke all on function public.admin_leave_staff(bigint, text, bigint, boolean) from public;
grant execute on function public.admin_leave_staff(bigint, text, bigint, boolean) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_set_role(p_admin_id bigint, p_pin text, p_target_id bigint, p_is_admin boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; was boolean;
begin
  v := _need_super(p_admin_id, p_pin);
  if p_target_id = p_admin_id and not p_is_admin then raise exception '본인 권한은 내릴 수 없어요'; end if;
  -- 서로를 동시에 내려도 종합 관리자가 한 명은 남아요
  perform pg_advisory_xact_lock(hashtext('admin_set_role'));
  if not (select is_admin from staff where id = v.id) then raise exception '관리자만 가능합니다'; end if;
  select is_admin into was from staff where id = p_target_id for update;
  if was is null then raise exception '직원을 찾을 수 없습니다'; end if;
  if was and not p_is_admin and not exists (select 1 from team_members where staff_id = p_target_id) then raise exception '팀을 먼저 정해 주세요'; end if;
  update staff set is_admin = p_is_admin where id = p_target_id;
  if was is distinct from p_is_admin then perform _log_person(v, p_target_id, case when p_is_admin then 'super_on' else 'super_off' end); end if;
  return null;   -- 역할이 바뀌어도 PIN 과 로그인은 그대로예요 (대표님 2026-12-31)
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_delete_staff(p_admin_id bigint, p_pin text, p_target_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_super(p_admin_id, p_pin);
  if p_target_id = p_admin_id then raise exception '본인 계정은 삭제할 수 없어요'; end if;
  perform 1 from staff where id = p_target_id for update;
  if exists (select 1 from shifts where staff_id = p_target_id) or exists (select 1 from night_members where staff_id = p_target_id)
     or exists (select 1 from closure_shift_backup where (shift_row->>'staff_id')::bigint = p_target_id) then
    raise exception '근무 기록이 있어 지울 수 없어요%', case when exists (select 1 from staff s where s.id = p_target_id and _left(s)) then '' else '. 퇴사 처리해 주세요' end; end if;
  perform _log_person(v, p_target_id, 'staff_del');
  delete from staff where id = p_target_id;
end; $function$;

-- 그 팀 사람이 아니면 오늘부터의 근무에 어떤 길로도 못 들어가요 (빼는 사이에 칠한 칸, 휴무를 풀며 되살리는 근무)
create or replace function public._shift_member() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if new.staff_id is null or new.work_date < ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date then return new; end if;
  if tg_op = 'UPDATE' and new.staff_id is not distinct from old.staff_id and new.work_date = old.work_date and new.workplace = old.workplace then return new; end if;
  perform 1 from staff where id = new.staff_id for key share;   -- 빼는 중이면 끝날 때까지 기다렸다가 다시 봐요
  if _works_at(new.staff_id, new.workplace) then return new; end if;
  if tg_table_name = 'shifts' and exists (select 1 from closure_shift_backup b where b.shift_id = new.id) then
    -- 「오늘 남기기」로 남긴 근무: 그만둔 뒤에 닫은 휴무에 그 사람 이름으로 담겨 있으면 그대로 돌려놔요
    if new.work_date = ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date and exists (select 1 from closure_shift_backup b join stores s on s.name = b.workplace join team_removed r on r.team_id = s.team_id and r.staff_id = new.staff_id where b.shift_id = new.id and r.removed_at <= b.closed_at) then return new; end if;
    new.staff_id := null; new.status := 'confirmed'; return new;
  end if;
  raise exception '직원을 찾을 수 없습니다';
end; $function$;
revoke all on function public._shift_member() from public, anon, authenticated;
create or replace trigger shifts_member before insert or update of staff_id, work_date, workplace on public.shifts for each row execute function public._shift_member();
create or replace trigger night_members_member before insert or update of staff_id, work_date, workplace on public.night_members for each row execute function public._shift_member();

-- 되살리는 대타 글과 신청: 그 근무가 본인 것이 아니거나 그 팀 사람이 아니면 닫힌 채로 (휴무 풀기, 표 되돌리기)
create or replace function public._swap_member() returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if new.status <> 'open' then return new; end if;
  if tg_table_name = 'swap_requests' then
    if not exists (select 1 from shifts where id = new.shift_id and staff_id = new.requester_id) then new.status := 'cancelled'; new.resolved_at := now(); end if;
  elsif not exists (select 1 from staff where id = new.applicant_id and is_admin) and not exists (select 1 from shifts h where h.id = new.shift_id and _works_at(new.applicant_id, h.workplace)) then new.status := 'rejected';
  end if;
  return new;
end; $function$;
revoke all on function public._swap_member() from public, anon, authenticated;
create or replace trigger swap_requests_member before insert on public.swap_requests for each row execute function public._swap_member();
create or replace trigger slot_applications_member before insert on public.slot_applications for each row execute function public._swap_member();

CREATE OR REPLACE FUNCTION public._untrash(p_k text, p_id bigint, p_team bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b shift_trash; sid bigint;
begin
  select * into b from shift_trash where k = p_k and row_id = p_id and team_id = p_team for update;
  if b.row_id is null then raise exception '되돌릴 근무를 찾을 수 없어요'; end if;
  if not exists (select 1 from stores where name = b.row->>'workplace' and team_id = p_team) then raise exception '근무지가 올바르지 않습니다'; end if;
  sid := nullif(b.row->>'staff_id', '')::bigint;
  -- 지난 근무는 그 사이 그만둔 사람 것도 돌아와요. 오늘부터는 지금 그 팀 사람만
  if sid is not null and not exists (select 1 from staff where id = sid and ((b.row->>'work_date')::date < ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date or exists (select 1 from team_members where team_id = p_team and staff_id = sid))) then raise exception '직원을 찾을 수 없습니다'; end if;
  if p_k = 'n' then
    insert into night_members overriding system value select x.* from jsonb_populate_record(null::night_members, b.row) x;
  else
    insert into shifts overriding system value select x.* from jsonb_populate_record(null::shifts, b.row) x;
    if b.auto then insert into auto_slots values (p_id) on conflict do nothing; end if;
    insert into slot_applications overriding system value select x.* from jsonb_array_elements(b.apps) e cross join lateral jsonb_populate_record(null::slot_applications, e) x
      where exists (select 1 from staff s where s.id = x.applicant_id) on conflict do nothing;
    insert into swap_requests overriding system value select x.* from jsonb_array_elements(b.swaps) e cross join lateral jsonb_populate_record(null::swap_requests,
        e || case when exists (select 1 from staff s where s.id = nullif(e->>'taker_id', '')::bigint) then '{}'::jsonb else '{"taker_id": null}'::jsonb end) x
      where exists (select 1 from staff s where s.id = x.requester_id) on conflict do nothing;
    insert into swap_comments overriding system value select x.* from jsonb_array_elements(b.comments) e cross join lateral jsonb_populate_record(null::swap_comments,
        e || case when exists (select 1 from staff s where s.id = nullif(e->>'author_id', '')::bigint) then '{}'::jsonb else '{"author_id": null}'::jsonb end) x
      where exists (select 1 from swap_requests r where r.id = x.request_id) on conflict do nothing;
    update shifts set status = 'confirmed' where id = p_id and status = 'seeking_sub' and not exists (select 1 from swap_requests r where r.shift_id = p_id and r.status = 'open');
  end if;
  delete from shift_trash where k = p_k and row_id = p_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.join_teams(p_staff_id bigint, p_pin text, p_teams bigint[])
 RETURNS bigint[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; want bigint[]; t bigint; got bigint[] := '{}';
begin
  v := _mateyou_verify(p_staff_id, p_pin);
  if v.id is null then raise exception '메이트유로 다시 로그인해 주세요'; end if;
  perform 1 from staff where id = v.id for update;   -- 두 번 눌러도 알림은 한 번
  if (_mateyou_verify(p_staff_id, p_pin)).id is null then raise exception '메이트유로 다시 로그인해 주세요'; end if;   -- 기다리는 사이 퇴사 처리됐을 수 있어요
  want := array(select distinct x from unnest(p_teams) x where not exists (select 1 from team_members m where m.team_id = x and m.staff_id = v.id));
  if exists (select 1 from unnest(want) x where x is null or x not in (select _pick_teams(v.id))) then raise exception '고를 수 없는 팀이에요'; end if;
  foreach t in array want loop
    insert into team_members(team_id, staff_id, role, added_by) values (t, v.id, 'staff', v.id) on conflict do nothing;
    if found then
      got := got || t;
      perform _add_notifications(array(select s.id from staff s where s.id <> v.id and (s.is_admin or exists (select 1 from team_members m where m.team_id = t and m.staff_id = s.id and m.role = 'admin'))),
        'team_joined', '새 직원', format('%s님이 %s에 들어왔어요', v.name, (select name from teams where id = t)), jsonb_build_object('tab', 'admin', 'team', t, 'staff_id', v.id));
    end if;
  end loop;
  if not exists (select 1 from team_members where staff_id = v.id) then raise exception '팀을 골라 주세요'; end if;
  update staff set waiting = false where id = v.id and waiting;
  insert into team_choices(staff_id) values (v.id) on conflict do nothing;
  return got;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_default_pin(p_admin_id bigint, p_pin text, p_new_pin text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; np text; n integer;
begin
  v := _need_super(p_admin_id, p_pin);
  np := nullif(trim(p_new_pin), '');
  if np is null or np !~ '^\d{6}$' then raise exception '임시 PIN은 6자리 숫자로 입력하세요'; end if;
  update staff set pin = np, failed_attempts = 0, locked = false, pin_temp = true where pin is null and not _left(staff);
  get diagnostics n = row_count;
  perform _log(v, null, 'default_pin', jsonb_build_object('c', n));
  return n;
end; $function$;

-- 손님에게는 퇴사한 사람의 사진과 인스타를 주지 않아요. 이름과 근무는 그대로예요 (대표님 2026-12-31). 지운 것이 아니라 다시 넣으면 돌아와요. 로그인한 직원에게는 그대로 보여요
-- 조건은 _left 와 같아요. 줄마다 부르지 않게 풀어서 적었어요. 지금 DB 의 정의에서 두 칸만 바꾸고, 모르는 모양이면 멈춰요
do $do$
declare v text; c text; d text;
begin
  foreach v in array array['shift_view', 'night_member_view'] loop
    d := pg_get_viewdef(('public.' || v)::regclass);
    if position('(m.staff_id = st.id)' in d) > 0 then continue; end if;   -- 이미 바꿨어요
    foreach c in array array['st.instagram', 'st.avatar_url'] loop
      if d !~ (replace(c, '.', '\.') || '( AS \w+)?,') or length(d) - length(replace(d, c, '')) <> length(c) then raise exception '% 의 정의가 기대와 달라서 멈췄어요', v; end if;
      d := regexp_replace(d, replace(c, '.', '\.') || '( AS \w+)?,', 'CASE WHEN g.signed OR st.is_admin OR st.waiting OR EXISTS (SELECT 1 FROM team_members m WHERE m.staff_id = st.id) THEN ' || c || ' END AS '
        || case when c = 'st.avatar_url' then case v when 'shift_view' then 'staff_avatar' else 'avatar' end else case v when 'shift_view' then 'staff_instagram' else 'instagram' end end || ',');
    end loop;
    execute format('create or replace view public.%I with (security_barrier = true) as ', v) || d;
  end loop;
end $do$;
-- 같은 이름 받기(supabase-v2-same-name.sql)가 들어 있으면, 위에서 새로 쓴 로그인 함수에 그쪽 줄(PIN 을 쓰는 사람만 찾기)을 다시 넣어요. 빠지면 같은 이름이 있는 사람이 PIN 으로 못 들어와요
do $do$
declare r record; d text;
begin
  if to_regclass('public.staff_name_pin_key') is not null then
    for r in select * from (values ('public.staff_signin(text,text)', 'where staff.name = p_name for update', 'where staff.name = p_name and staff.pin is not null for update'),
      ('public.mateyou_link(text,text,text)', $q$where staff.name = btrim(coalesce(p_name, '')) for update$q$, $q$where staff.name = btrim(coalesce(p_name, '')) and staff.pin is not null for update$q$)) v(f, a, b) loop
      d := pg_get_functiondef(r.f::regprocedure); if length(d) - length(replace(d, r.a, '')) <> length(r.a) then raise exception '% 의 정의가 기대와 달라요', r.f; end if;
      execute replace(d, r.a, r.b);
    end loop;
    -- 임시 PIN 한 번에 정하기도 그쪽 조건으로 (메이트유로 들어온 사람과 같은 이름은 건너뛰기)
    d := pg_get_functiondef('public.admin_set_default_pin(bigint,text,text)'::regprocedure); execute regexp_replace(d, 'pin_temp = true where [^;]*;', 'pin_temp = true where _pin_bulk(staff);');
    create or replace function public._gone(s staff) returns boolean language sql stable security definer set search_path to 'public' as 'select _left(s)';
  end if;
end $do$;
notify pgrst, 'reload schema';
commit;
