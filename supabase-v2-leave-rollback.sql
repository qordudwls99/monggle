-- 퇴사 처리 되돌리기: supabase-v2-leave.sql 을 넣기 전의 정의로. 한 트랜잭션이에요
-- 화면(v2/staff.html)을 먼저 앞 판으로 돌린 뒤 넣으세요. 새 화면의 퇴사 처리는 admin_leave_staff 를 불러요
-- 넣은 뒤에는 퇴사한 사람이 예전처럼 다시 로그인할 수 있어요. 막아 두기만 했던 로그인이 저절로 살아나지 않게 먼저 지워요
begin;
set local lock_timeout = '5s';
do $do$ begin if to_regprocedure('public._left(staff)') is null then raise exception '퇴사 처리가 들어가 있지 않아요'; end if; end $do$;
delete from public.staff_sessions x using public.staff s where s.id = x.staff_id and public._left(s);
drop trigger shifts_member on public.shifts;
drop trigger night_members_member on public.night_members;
CREATE OR REPLACE FUNCTION public._verify(p_staff_id bigint, p_pin text)
 RETURNS staff
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select s.* from staff s
   where s.id = p_staff_id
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
  select st.* into s from staff_sessions ss join staff st on st.id = ss.staff_id where ss.token_hash = _token_hash(h->>'x-moe-token');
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
   where s.id = p_staff_id and s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin)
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
   where token_hash = _token_hash(coalesce(p_link, '')) and expires_at > now()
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

CREATE OR REPLACE FUNCTION public.admin_set_member(p_admin_id bigint, p_pin text, p_team bigint, p_target_id bigint, p_role text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; t bigint; s staff; cur text; others int; np text; today date := ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  if p_role is null or p_role not in ('none','staff','admin') then raise exception '역할이 올바르지 않습니다'; end if;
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
    -- 오늘부터의 근무는 빈 자리로. 지난 근무는 그대로 남아요
    update swap_requests r set status = 'cancelled', resolved_at = now() from shifts sh join stores x on x.name = sh.workplace
      where r.shift_id = sh.id and x.team_id = t and sh.staff_id = p_target_id and sh.work_date >= today and r.status = 'open';
    update shifts sh set staff_id = null, status = 'confirmed' from stores x where x.name = sh.workplace and x.team_id = t and sh.staff_id = p_target_id and sh.work_date >= today;
    delete from night_members n using stores x where x.name = n.workplace and x.team_id = t and n.staff_id = p_target_id and n.work_date >= today;
    update slot_applications a set status = 'rejected' from shifts sh join stores x on x.name = sh.workplace
      where a.shift_id = sh.id and x.team_id = t and a.applicant_id = p_target_id and a.status = 'open';
    delete from team_members where team_id = t and staff_id = p_target_id;
    -- 다른 팀에 남아 있으면 로그인도 그대로예요 (겸업)
    if others = 0 and not s.is_admin then delete from staff_sessions where staff_id = p_target_id and p_target_id <> v.id; end if;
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
  perform _log_person(v, p_target_id, 'staff_del');
  delete from staff where id = p_target_id;
end; $function$;

create or replace view public.shift_view with (security_barrier = true) as
 SELECT sh.id,
    sh.work_date,
    sh.workplace,
    sh.start_time,
    sh.end_time,
    sh.status,
    sh.memo,
    sh.staff_id,
    st.name AS staff_name,
    sh.guest_name,
    COALESCE(st.name, sh.guest_name) AS display_name,
    ((sh.staff_id IS NULL) AND (sh.guest_name IS NOT NULL) AND sh.show_guest) AS is_guest,
    st.instagram AS staff_instagram,
    st.avatar_url AS staff_avatar,
    sh.show_guest
   FROM (((shifts sh
     LEFT JOIN staff st ON ((st.id = sh.staff_id)))
     JOIN _req_scope() g(name, team_id, adm, signed, month_default_public) ON ((g.name = sh.workplace)))
     LEFT JOIN team_months tm ON (((tm.team_id = g.team_id) AND (tm.ym = to_char((sh.work_date)::timestamp with time zone, 'YYYY-MM'::text)))))
  WHERE (g.adm OR COALESCE(tm.published, (g.month_default_public AND (to_char((sh.work_date)::timestamp with time zone, 'YYYY-MM'::text) <= _open_until()))));
create or replace view public.night_member_view with (security_barrier = true) as
 SELECT nm.id,
    nm.work_date,
    nm.workplace,
    nm.staff_id,
    COALESCE(st.name, nm.member_name) AS member_name,
    st.avatar_url AS avatar,
    st.instagram,
    ((nm.staff_id IS NULL) AND nm.show_guest) AS is_guest,
    nm.show_guest,
    nm.start_time,
    nm.end_time
   FROM (((night_members nm
     LEFT JOIN staff st ON ((st.id = nm.staff_id)))
     JOIN _req_scope() g(name, team_id, adm, signed, month_default_public) ON ((g.name = nm.workplace)))
     LEFT JOIN team_months tm ON (((tm.team_id = g.team_id) AND (tm.ym = to_char((nm.work_date)::timestamp with time zone, 'YYYY-MM'::text)))))
  WHERE (g.adm OR COALESCE(tm.published, (g.month_default_public AND (to_char((nm.work_date)::timestamp with time zone, 'YYYY-MM'::text) <= _open_until()))))
  ORDER BY nm.id;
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
    create or replace function public._gone(s staff) returns boolean language sql stable security definer set search_path to 'public' as 'select false';
  end if;
  -- 되돌린 같은 이름 받기가 남긴 admin_set_default_pin 도 _left 를 보고 있으면 풀어요
  d := pg_get_functiondef('public.admin_set_default_pin(bigint,text,text)'::regprocedure);
  if position('_left(' in d) > 0 then execute replace(replace(d, '_left(staff)', 'false'), '_left(o)', 'false'); end if;
end $do$;
drop function public.admin_leave_staff(bigint, text, bigint, boolean), public._leave_team(bigint, bigint, date), public._leave_lock(bigint, bigint, date), public._shift_member(), public._left_member(uuid), public._left(staff);
notify pgrst, 'reload schema';
commit;
