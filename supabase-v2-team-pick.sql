-- v2 메이트유로 들어온 사람이 일하는 팀을 스스로 고르기 (2026-12-31)
-- 처음 온 사람은 기다리지 않고 고른 팀의 직원이 돼요. 이미 팀이 있는 사람은 더하기만 돼요 (빠지기와 관리자 되기는 관리자가)
--
-- 새로 생기는 것 (있던 표와 함수의 칸은 바꾸지 않아요)
--   표   mateyou_sessions(메이트유로 만든 세션) · team_choices(물어봤는지)
--        team_removed(관리자가 뺀 사람) · team_removed_members(뺀 사람의 메이트유 회원 번호) · mateyou_members(그 사람과 한 번이라도 이어졌던 회원 번호)
--   함수 my_team_choices · join_teams (직원), admin_removed · admin_restore_member (팀 관리자: 뺀 사람 보기와 다시 넣기)
--   트리거 team_members_removed: 팀에서 빠지면 적고, 관리자가 다시 넣으면 지워요
--          staff_member_kept: 메이트유가 이어질 때 번호를 적어요.  staff_deleted: 직원을 지울 때 있던 팀과 이미 빠진 팀을 번호로 남겨요
-- 바뀌는 것: _mateyou_session (만든 세션을 mateyou_sessions 에 적어요)
--
-- 지키는 것
--   메이트유로 로그인한 세션만. 이름 · PIN 세션은 번호를 직접 불러도 거절해요. 이 파일을 넣기 전에 만든 세션도 다시 로그인해야 해요
--   열린 매장이 있는 팀만, 언제나 직원으로만. 가린 팀 · 없는 팀 · 관리자가 뺀 팀은 같은 오류예요
--   뺀 표시는 직원 번호와 메이트유 번호 둘 다로 봐요. 직원을 지웠거나, PIN 이 바뀌어 연결이 풀린 뒤 같은 메이트유로 새로 가입해도 그 팀은 못 골라요
--
-- 먼저: supabase-v2-teams.sql. 순서: 이 파일 → notify → 화면. 이 파일이 먼저예요. supabase-v2-admin.sql 과는 어느 쪽이 먼저여도 돼요 (admin_set_member 를 고치지 않아요)
-- 적용: 한 트랜잭션이고 여러 번 돌려도 같아요. 되돌리기: 맨 끝의 주석. 이미 고른 팀은 그대로 남아요

begin;
set local lock_timeout = '5s';
-- 같은 이름 받기를 넣은 뒤에는 넣지 않아요 (아직 같은 이름이 없어도, 나중에 생기면 로그인이 막혀요)
do $do$ begin
  if to_regclass('public.staff_name_pin_key') is not null then raise exception '같은 이름 받기가 들어 있어 멈췄어요. 이 파일의 로그인 · PIN 정의는 이름이 하나뿐이던 때 것이라, 넣으면 PIN 쓰는 사람이 못 들어올 수 있어요 (supabase-v2-same-name.sql)'; end if;
end $do$;
do $do$ begin if to_regprocedure('public._left(staff)') is not null then raise exception '퇴사 처리(supabase-v2-leave.sql)가 들어가 있어요. 이 파일을 다시 넣으면 막은 것이 풀려요. supabase-v2-leave-rollback.sql 을 먼저 넣어 주세요'; end if; end $do$;
do $do$ begin
  if to_regclass('public.team_members') is null then raise exception 'supabase-v2-teams.sql 을 먼저 넣어 주세요'; end if;
end $do$;

create table if not exists public.mateyou_sessions (
  token_hash text primary key references public.staff_sessions(token_hash) on delete cascade
);
create table if not exists public.team_removed (
  team_id    bigint not null references public.teams(id) on delete cascade,
  staff_id   bigint not null references public.staff(id) on delete cascade,
  removed_at timestamptz not null default now(),
  primary key (team_id, staff_id)
);
-- staff 를 참조하지 않아요. 직원을 지워도 남아야 해요
create table if not exists public.team_removed_members (
  team_id    bigint not null references public.teams(id) on delete cascade,
  member_id  uuid not null,
  removed_at timestamptz not null default now(),
  primary key (team_id, member_id)
);
-- staff.mateyou_member_id 는 PIN 이 바뀐 뒤 메이트유로 들어오면 비워져요. 그 뒤에 빼거나 지워도 누구였는지 알아야 해서 따로 적어요
create table if not exists public.mateyou_members (
  staff_id  bigint not null references public.staff(id) on delete cascade,
  member_id uuid not null,
  primary key (staff_id, member_id)
);
create table if not exists public.team_choices (
  staff_id bigint primary key references public.staff(id) on delete cascade,
  asked_at timestamptz not null default now()
);
alter table public.mateyou_sessions enable row level security;
alter table public.team_removed enable row level security;
alter table public.team_choices enable row level security;
alter table public.team_removed_members enable row level security;
alter table public.mateyou_members enable row level security;
revoke all on public.mateyou_sessions, public.team_removed, public.team_removed_members, public.mateyou_members, public.team_choices from public, anon, authenticated;

create or replace function public._mateyou_session(p_staff_id bigint)
returns text language plpgsql security definer set search_path to 'public' as $function$
declare tk text := 'tk_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into staff_sessions(token_hash, staff_id) values (_token_hash(tk), p_staff_id);
  insert into mateyou_sessions(token_hash) values (_token_hash(tk));
  return tk;
end $function$;

-- 메이트유로 로그인했고 그 연결이 지금도 살아 있을 때만 그 사람
create or replace function public._mateyou_verify(p_staff_id bigint, p_pin text)
returns staff language sql stable security definer set search_path to 'public' as $function$
  select s.* from staff s
   where s.id = p_staff_id and s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin)
     and (s.mateyou_pp is not false or _any_admin(s.id))
     and exists (select 1 from staff_sessions ss join mateyou_sessions ms on ms.token_hash = ss.token_hash
                  where ss.staff_id = s.id and ss.token_hash = _token_hash(p_pin));
$function$;

-- 스스로 들어갈 수 있는 팀: 손님에게 연 매장이 있고, 아직 그 팀이 아니고, 관리자가 뺀 적이 없는 팀
create or replace function public._pick_teams(p_staff_id bigint)
returns setof bigint language sql stable security definer set search_path to 'public' as $function$
  select t.id from teams t
   where exists (select 1 from stores s where s.team_id = t.id and not s.hidden)
     and not exists (select 1 from team_members m where m.team_id = t.id and m.staff_id = p_staff_id)
     and not exists (select 1 from team_removed r where r.team_id = t.id and r.staff_id = p_staff_id)
     and not exists (select 1 from team_removed_members r join mateyou_members h on h.member_id = r.member_id where r.team_id = t.id and h.staff_id = p_staff_id);
$function$;

create or replace function public._team_removed()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if tg_op = 'INSERT' then
    delete from team_removed where team_id = new.team_id and staff_id = new.staff_id;
    delete from team_removed_members r using mateyou_members h where r.team_id = new.team_id and h.staff_id = new.staff_id and h.member_id = r.member_id;
  -- 직원이나 팀을 통째로 지울 때도 여기로 와요. 그때는 적을 것이 없어요 (직원은 _staff_deleted 가 먼저 적어요)
  elsif exists (select 1 from staff where id = old.staff_id) and exists (select 1 from teams where id = old.team_id) then
    insert into team_removed(team_id, staff_id) values (old.team_id, old.staff_id) on conflict do nothing;
    insert into team_removed_members(team_id, member_id) select old.team_id, h.member_id from mateyou_members h where h.staff_id = old.staff_id on conflict do nothing;
  end if;
  return null;
end $function$;
create or replace trigger team_members_removed after insert or delete on public.team_members for each row execute function public._team_removed();

-- 메이트유가 이어질 때마다. 이미 빠진 팀이 있으면 새로 이은 번호에도 남겨요
create or replace function public._staff_member_kept()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  insert into mateyou_members(staff_id, member_id) values (new.id, new.mateyou_member_id) on conflict do nothing;
  insert into team_removed_members(team_id, member_id) select r.team_id, new.mateyou_member_id from team_removed r where r.staff_id = new.id on conflict do nothing;
  return null;
end $function$;
create or replace trigger staff_member_kept after insert or update of mateyou_member_id on public.staff for each row when (new.mateyou_member_id is not null) execute function public._staff_member_kept();
insert into public.mateyou_members(staff_id, member_id) select id, mateyou_member_id from public.staff where mateyou_member_id is not null on conflict do nothing;

-- 이미 빠진 팀은 뺄 때 적혀 있지만 한 번 더 적어요
create or replace function public._staff_deleted()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  insert into team_removed_members(team_id, member_id)
    select x.team_id, h.member_id from mateyou_members h cross join (select team_id from team_members where staff_id = old.id union select team_id from team_removed where staff_id = old.id) x
     where h.staff_id = old.id on conflict do nothing;
  return old;
end $function$;
create or replace trigger staff_deleted before delete on public.staff for each row execute function public._staff_deleted();
revoke all on function public._mateyou_session(bigint), public._mateyou_verify(bigint, text), public._pick_teams(bigint), public._team_removed(), public._staff_member_kept(), public._staff_deleted() from public, anon, authenticated;

-- via: 메이트유로 로그인했나. ask: 지금 물어볼까 (팀이 없거나, 아직 안 물었고 더 고를 팀이 있음). more: 더 고를 팀이 있나
-- teams: 내 팀(mine)과, via 일 때만 고를 수 있는 팀
create or replace function public.my_team_choices(p_staff_id bigint, p_pin text)
returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare v staff; via boolean; pick bigint[];
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  via := (_mateyou_verify(p_staff_id, p_pin)).id is not null;
  pick := array(select _pick_teams(v.id));
  return json_build_object('via', via, 'more', cardinality(pick) > 0,
    'ask', via and not v.is_admin and cardinality(pick) > 0 and (not exists (select 1 from team_members where staff_id = v.id) or not exists (select 1 from team_choices where staff_id = v.id)),
    'teams', coalesce((select json_agg(json_build_object('id', t.id, 'mine', m.staff_id is not null, 'name', case when m.staff_id is not null then t.name end,
        'stores', (select json_agg(json_build_object('name', s.name, 'color', s.color, 'logo_url', s.logo_url) order by s.sort) from stores s where s.team_id = t.id and (m.staff_id is not null or not s.hidden))) order by t.is_home desc, t.id)
      from teams t left join team_members m on m.team_id = t.id and m.staff_id = v.id
     where m.staff_id is not null or (via and t.id = any(pick))), '[]'::json));
end; $function$;

-- 고른 팀에 직원으로 들어가요. 새로 들어간 팀 번호를 돌려줘요. 빈 배열이면 물어본 것만 적어요 (팀이 하나는 있어야 해요)
create or replace function public.join_teams(p_staff_id bigint, p_pin text, p_teams bigint[])
returns bigint[] language plpgsql security definer set search_path to 'public' as $function$
declare v staff; want bigint[]; t bigint; got bigint[] := '{}';
begin
  v := _mateyou_verify(p_staff_id, p_pin);
  if v.id is null then raise exception '메이트유로 다시 로그인해 주세요'; end if;
  perform 1 from staff where id = v.id for update;   -- 두 번 눌러도 알림은 한 번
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

-- 우리 팀에서 뺀 사람. 지운 사람은 없어요 (새로 가입하면 「팀 없음」에 나와요)
create or replace function public.admin_removed(p_admin_id bigint, p_pin text, p_team bigint default null)
returns table(id bigint, name text) language plpgsql stable security definer set search_path to 'public' as $function$
#variable_conflict use_column
declare v staff; t bigint;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  return query select s.id, s.name from team_removed r join staff s on s.id = r.staff_id where r.team_id = t order by r.removed_at desc, s.name;
end; $function$;
-- 뺀 사람을 다시 직원으로. 빼기를 잘못 눌렀을 때 팀 관리자가 바로 되돌려요. 우리 팀에서 뺀 사람만, PIN 과 로그인은 그대로
create or replace function public.admin_restore_member(p_admin_id bigint, p_pin text, p_team bigint, p_staff_id bigint)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  perform 1 from staff where id = p_staff_id for update;
  if not exists (select 1 from team_removed where team_id = t and staff_id = p_staff_id) then raise exception '직원을 찾을 수 없습니다'; end if;
  insert into team_members(team_id, staff_id, role, added_by) values (t, p_staff_id, 'staff', v.id) on conflict do nothing;
  update staff set waiting = false where id = p_staff_id and waiting;
  -- 관리 기록 (supabase-v2-admin.sql). 아직 없으면 건너뛰어요
  if to_regprocedure('public._log(staff,bigint,text,jsonb)') is not null then perform _log(v, t, 'member_in', jsonb_build_object('s', p_staff_id, 'r', 'staff')); end if;
end; $function$;
revoke all on function public.my_team_choices(bigint, text), public.join_teams(bigint, text, bigint[]), public.admin_removed(bigint, text, bigint), public.admin_restore_member(bigint, text, bigint, bigint) from public;
grant execute on function public.my_team_choices(bigint, text), public.join_teams(bigint, text, bigint[]), public.admin_removed(bigint, text, bigint), public.admin_restore_member(bigint, text, bigint, bigint) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;

-- ── 되돌리기 ──
-- 화면이 새 것이어도 돼요. 이미 고른 팀은 남아요. 팀 나누기까지 되돌릴 때는 이것을 먼저
-- begin; drop trigger team_members_removed on public.team_members; drop trigger staff_member_kept on public.staff; drop trigger staff_deleted on public.staff;
-- drop function public.join_teams(bigint, text, bigint[]), public.my_team_choices(bigint, text), public.admin_removed(bigint, text, bigint), public.admin_restore_member(bigint, text, bigint, bigint),
--   public._pick_teams(bigint), public._mateyou_verify(bigint, text), public._team_removed(), public._staff_member_kept(), public._staff_deleted();
-- _mateyou_session 은 supabase-v2-mateyou.sql 의 것으로 다시 만들고, drop table public.mateyou_sessions, public.team_removed, public.team_removed_members, public.mateyou_members, public.team_choices; commit;
