-- v2 운영팀 (2026-12-30)
-- 매장 · 직원 · 관리자를 팀에 묶어요. 팀 관리자는 자기 팀만, 종합 관리자는 모두 봐요. 두 팀에서 일하는 사람은 양쪽에 들어요.
--
-- 뜻
--   종합 관리자 = staff.is_admin (예전 그대로). 팀 관리자 = team_members.role 'admin'. 그래서 함수를 하나 빠뜨려도 팀 관리자가 막힐 뿐이에요
--   뷰와 직원 함수는 반대로 빠뜨리면 열려요. tests/teams 의 목록 대조가 판단 종류가 없는 함수 · 뷰를 실패로 잡아요
-- 누가 읽나
--   뷰는 모두 _req_scope() · _req_teams() 만 봐요. 머리글 x-moe-token(로그인한 사람), x-moe-team(손님이 연 주소). 둘 다 없으면 본점팀 손님이에요
-- 공개 · 제출은 팀마다 (team_months). 본점팀은 schedule_status 에도 같이 써요 (되돌리기와 옛 notify 용)
--
-- 먼저 있어야 하는 것: supabase-v2-stores.sql, supabase-v2-store-week.sql, supabase-v2-private-reads.sql. 이 파일 뒤에 그것들을 다시 돌리면 오류로 멈춰요
-- 이 파일 뒤에 supabase-v2-store-logo.sql 을 다시 돌리지 마세요. 팀 관리자가 매장을 못 고치게 돼요 (로고는 이 파일의 admin_update_store 에 들어 있어요)
-- 순서: 이 파일 → notify → 화면. 한 트랜잭션이고 여러 번 돌려도 같아요

begin;
set local lock_timeout = '5s';
-- 같은 이름 받기를 넣은 뒤에는 넣지 않아요 (아직 같은 이름이 없어도, 나중에 생기면 로그인이 막혀요)
do $do$ begin
  if to_regclass('public.staff_name_pin_key') is not null then raise exception '같은 이름 받기가 들어 있어 멈췄어요. 이 파일의 로그인 · PIN 정의는 이름이 하나뿐이던 때 것이라, 넣으면 PIN 쓰는 사람이 못 들어올 수 있어요 (supabase-v2-same-name.sql)'; end if;
end $do$;
do $do$ begin if to_regprocedure('public._left(staff)') is not null then raise exception '퇴사 처리(supabase-v2-leave.sql)가 들어가 있어요. 이 파일을 다시 넣으면 막은 것이 풀려요. supabase-v2-leave-rollback.sql 을 먼저 넣어 주세요'; end if; end $do$;
do $do$ begin
  if to_regclass('public.stores') is null then raise exception 'supabase-v2-stores.sql 을 먼저 넣어 주세요'; end if;
  if to_regprocedure('public._open_until()') is null then raise exception 'supabase-v2-private-reads.sql 을 먼저 넣어 주세요'; end if;
  if to_regclass('public.store_week') is null then raise exception 'supabase-v2-store-week.sql 을 먼저 넣어 주세요'; end if;
end $do$;

-- ── 1. 표 ──
create table if not exists public.teams (
  id         bigint generated always as identity primary key,
  name       text not null unique check (name = btrim(name) and char_length(name) between 1 and 20),
  is_home    boolean not null default false,
  slug       text unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,19}$'
               and slug not in ('staff','v2','api','index','main','assets','admin','home','www','team','teams','store','stores','login','logout','sw','manifest','favicon','icon','help','about')),
  title      text check (char_length(title) between 1 and 40),
  og_text    text check (char_length(og_text) between 1 and 120),
  og_image   text check (og_image ~ '^https://'),
  icon_url   text check (icon_url ~ '^https://'),
  month_default_public boolean not null default false,     -- 줄이 없는 달을 공개로 볼지. 본점팀만 true, 그것도 _open_until() 까지만
  on_home    boolean not null default false,              -- 본점 주소의 손님에게도 이 팀 매장을 보여 줘요. 직원 자료는 켜도 나뉘어요
  created_at timestamptz not null default now()
);
create unique index if not exists teams_one_home on public.teams (is_home) where is_home;
create table if not exists public.team_members (
  team_id   bigint not null references public.teams(id) on delete cascade,
  staff_id  bigint not null references public.staff(id) on delete cascade,
  role      text not null default 'staff' check (role in ('staff','admin')),
  joined_at timestamptz not null default now(),
  added_by  bigint,
  primary key (team_id, staff_id)
);
create index if not exists team_members_staff_idx on public.team_members (staff_id);
create table if not exists public.team_months (
  team_id     bigint not null references public.teams(id) on delete cascade,
  ym          text not null check (ym ~ '^[0-9]{4}-[0-9]{2}$'),
  published   boolean not null,
  submit_open boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (team_id, ym)
);
do $do$
declare t text;
begin
  foreach t in array array['teams','team_members','team_months'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end $do$;
alter table public.staff add column if not exists waiting boolean not null default false;   -- 스스로 가입해 팀을 기다리는 사람
alter table public.stores add column if not exists team_id bigint references public.teams(id);
alter table public.submission_answers add column if not exists team_id bigint references public.teams(id);
create index if not exists stores_team_idx on public.stores (team_id);

-- ── 2. 처음 넣기 (한 번만) ──
do $do$
declare h bigint; o bigint; seen boolean; sl text; ym0 text := to_char((now() at time zone 'Asia/Seoul') - interval '6 hours', 'YYYY-MM');
begin
  if exists (select 1 from teams) then return; end if;
  insert into teams(name, is_home, month_default_public) values ('본점팀', true, true) returning id into h;
  update stores set team_id = h where code in ('devil', 'maid', 'matsuri');
  if exists (select 1 from stores where team_id is null) then
    -- 이미 손님에게 열려 있던 매장이면 지금 보이는 그대로 이어받아요: 본점 주소에도 보이고, 새 주소는 매장 코드
    select bool_or(not hidden), min(code) filter (where not hidden) into seen, sl from stores where team_id is null;
    insert into teams(name, on_home) values ('팀 2', coalesce(seen, false)) returning id into o;
    begin update teams set slug = sl where id = o; exception when check_violation then null; end;   -- 주소로 못 쓰는 코드면 비워 둬요
    update stores set team_id = o where team_id is null;
  end if;
  -- 근무가 있는 팀에 넣고, 근무가 없는 사람은 본점팀. 다른 팀 근무만 있는 사람은 그 팀에만
  insert into team_members(team_id, staff_id)
    select distinct s.team_id, x.staff_id
      from (select staff_id, workplace from shifts union all select staff_id, workplace from night_members
            union all select nullif(shift_row->>'staff_id','')::bigint, workplace from closure_shift_backup) x
      join stores s on s.name = x.workplace join staff st on st.id = x.staff_id;
  insert into team_members(team_id, staff_id)
    select h, st.id from staff st where not exists (select 1 from team_members m where m.staff_id = st.id);
  insert into team_members(team_id, staff_id, role) select h, st.id, 'admin' from staff st where st.is_admin
    on conflict (team_id, staff_id) do update set role = 'admin';
  insert into team_months(team_id, ym, published, submit_open, updated_at)
    select h, ym, published, submit_open, updated_at from schedule_status;
  -- 열려 있던 새 매장은 이번 달부터의 공개 · 제출 상태도 그대로
  if seen then insert into team_months(team_id, ym, published, submit_open, updated_at) select o, ym, published, submit_open, updated_at from schedule_status where ym >= ym0; end if;
  -- 새 매장을 고른 답은 새 팀 것이 돼요. 그 사람이 새 팀에 없으면 아무에게도 안 보인 채 남아 있다가, 새 팀에 들면 보여요
  update submission_answers a set team_id = coalesce(
    (select s.team_id from stores s where s.name = a.choice),
    (select s.team_id from submission_night_q q join stores s on s.name = q.workplace where a.qkey = 'n:' || q.id), h);
end $do$;
alter table public.stores alter column team_id set not null;
alter table public.submission_answers alter column team_id set not null;
alter table public.submission_answers drop constraint if exists submission_answers_staff_id_qkey_key;
do $do$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.submission_answers'::regclass and conname = 'submission_answers_team_staff_qkey_key') then
    alter table public.submission_answers add constraint submission_answers_team_staff_qkey_key unique (team_id, staff_id, qkey);
  end if;
end $do$;

-- ── 3. 판단은 여기서만 ──
create or replace function public._sees_store(v staff, p_wp text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select v.id is not null and exists (select 1 from stores s where s.name = p_wp
    and (v.is_admin or exists (select 1 from team_members m where m.team_id = s.team_id and m.staff_id = v.id)));
$function$;
create or replace function public._can_store(v staff, p_wp text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select v.id is not null and exists (select 1 from stores s where s.name = p_wp
    and (v.is_admin or exists (select 1 from team_members m where m.team_id = s.team_id and m.staff_id = v.id and m.role = 'admin')));
$function$;
-- 그 매장 팀의 사람인가 (근무에 넣을 수 있는 사람)
create or replace function public._works_at(p_staff_id bigint, p_wp text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from stores s join team_members m on m.team_id = s.team_id where s.name = p_wp and m.staff_id = p_staff_id);
$function$;
create or replace function public._any_admin(p_staff_id bigint) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from staff s where s.id = p_staff_id
    and (s.is_admin or exists (select 1 from team_members m where m.staff_id = s.id and m.role = 'admin')));
$function$;
create or replace function public._default_team(p_staff_id bigint) returns bigint
language sql stable security definer set search_path to 'public' as $function$
  select t.id from teams t
   where exists (select 1 from team_members m where m.team_id = t.id and m.staff_id = p_staff_id)
      or (t.is_home and exists (select 1 from staff s where s.id = p_staff_id and s.is_admin))
   order by t.is_home desc, t.id limit 1;
$function$;
create or replace function public._need_admin(p_id bigint, p_pin text) returns staff
language plpgsql stable security definer set search_path to 'public' as $function$
declare v staff;
begin
  v := _verify(p_id, p_pin);
  if v.id is null or not _any_admin(v.id) then raise exception '관리자만 가능합니다'; end if;
  return v;
end; $function$;
create or replace function public._need_super(p_id bigint, p_pin text) returns staff
language plpgsql stable security definer set search_path to 'public' as $function$
declare v staff;
begin
  v := _need_admin(p_id, p_pin);
  if not v.is_admin then raise exception '종합 관리자에게 문의해 주세요'; end if;
  return v;
end; $function$;
create or replace function public._need_store(p_id bigint, p_pin text, p_wp text) returns staff
language plpgsql stable security definer set search_path to 'public' as $function$
declare v staff;
begin
  v := _need_admin(p_id, p_pin);
  if not _can_store(v, p_wp) then raise exception '근무지가 올바르지 않습니다'; end if;
  return v;
end; $function$;
-- 내 팀에만 있고 관리자가 아닌 사람. 두 팀 사람의 PIN 을 만질 수 있으면 그 사람으로 들어가 다른 팀을 봐요
create or replace function public._need_person(p_id bigint, p_pin text, p_target bigint) returns staff
language plpgsql stable security definer set search_path to 'public' as $function$
declare v staff;
begin
  v := _need_admin(p_id, p_pin);
  if v.is_admin then
    if not exists (select 1 from staff where id = p_target) then raise exception '직원을 찾을 수 없습니다'; end if;
    return v;
  end if;
  if not exists (select 1 from team_members a join team_members b on b.team_id = a.team_id
                  where a.staff_id = v.id and a.role = 'admin' and b.staff_id = p_target) then
    raise exception '직원을 찾을 수 없습니다'; end if;
  if p_target <> v.id and (_any_admin(p_target) or (select count(*) from team_members where staff_id = p_target) > 1) then
    raise exception '종합 관리자에게 문의해 주세요'; end if;
  return v;
end; $function$;
-- 팀을 안 보내면 기본 팀 (옛 화면)
create or replace function public._admin_team(v staff, p_team bigint) returns bigint
language plpgsql stable security definer set search_path to 'public' as $function$
declare t bigint;
begin
  if p_team is null and v.is_admin then select id into t from teams where is_home;
  elsif v.is_admin then select id into t from teams where id = p_team;
  else select m.team_id into t from team_members m join teams x on x.id = m.team_id
        where m.staff_id = v.id and m.role = 'admin' and (p_team is null or m.team_id = p_team)
        order by x.is_home desc, x.id limit 1;
  end if;
  if t is null then raise exception '팀을 찾을 수 없습니다'; end if;
  return t;
end; $function$;
create or replace function public._my_team(v staff, p_team bigint) returns bigint
language plpgsql stable security definer set search_path to 'public' as $function$
declare t bigint;
begin
  if p_team is null then t := _default_team(v.id);
  else select m.team_id into t from team_members m where m.staff_id = v.id and m.team_id = p_team; end if;
  if t is null then raise exception '팀을 찾을 수 없습니다'; end if;
  return t;
end; $function$;

-- 이 요청이 볼 수 있는 팀과 매장
create or replace function public._req_teams()
returns table(team_id bigint, adm boolean, signed boolean, staff_id bigint, is_default boolean)
language plpgsql stable security definer rows 3 set search_path to 'public' as $function$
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
create or replace function public._req_scope()
returns table(name text, team_id bigint, adm boolean, signed boolean, month_default_public boolean)
language sql stable security definer rows 5 set search_path to 'public' as $function$
  select s.name, s.team_id, g.adm, g.signed, t.month_default_public
    from _req_teams() g join stores s on s.team_id = g.team_id join teams t on t.id = g.team_id
   where g.signed or not s.hidden;
$function$;

-- ── 4. 뷰 ──
create or replace view public.store_view with (security_barrier = true) as
  select s.name, s.code, s.floor, s.sort, s.color, s.instagram, s.logo_url, s.night, s.hidden, s.team_id, g.adm as can_edit
    from _req_scope() g join stores s on s.name = g.name;
create or replace view public.team_view with (security_barrier = true) as
  select t.id, case when g.signed then t.name end as name, t.title, t.slug, t.is_home, t.month_default_public,
         m.role, g.adm as can_edit
    from _req_teams() g join teams t on t.id = g.team_id left join team_members m on m.team_id = t.id and m.staff_id = g.staff_id;
-- 줄이 없는 앞으로의 달은 「공개 전」 한 줄로 (화면이 본점팀은 줄이 없으면 공개로 봐서)
create or replace view public.team_month_view with (security_barrier = true) as
  select g.team_id, m.ym, coalesce(x.published, false) as published, coalesce(x.submit_open, false) as submit_open
    from _req_teams() g
    cross join lateral (select y.ym from team_months y where y.team_id = g.team_id
      union select to_char(d, 'YYYY-MM') from generate_series((_open_until() || '-01')::timestamp + interval '1 month',
        date_trunc('month', now() at time zone 'Asia/Seoul') + interval '24 months', interval '1 month') d) m
    left join team_months x on x.team_id = g.team_id and x.ym = m.ym;
-- 옛 화면용: 달마다 한 줄
create or replace view public.schedule_status_view with (security_barrier = true) as
  select x.ym, x.published, x.submit_open from _req_teams() g join team_month_view x on x.team_id = g.team_id where g.is_default;

create or replace view public.shift_view with (security_barrier = true) as
  select sh.id, sh.work_date, sh.workplace, sh.start_time, sh.end_time, sh.status, sh.memo, sh.staff_id,
         st.name as staff_name, sh.guest_name, coalesce(st.name, sh.guest_name) as display_name,
         (sh.staff_id is null and sh.guest_name is not null and sh.show_guest) as is_guest,
         st.instagram as staff_instagram, st.avatar_url as staff_avatar, sh.show_guest
    from shifts sh left join staff st on st.id = sh.staff_id join _req_scope() g on g.name = sh.workplace
    left join team_months tm on tm.team_id = g.team_id and tm.ym = to_char(sh.work_date, 'YYYY-MM')
   where (g.adm or coalesce(tm.published, g.month_default_public and to_char(sh.work_date, 'YYYY-MM') <= _open_until()));

create or replace view public.closure_view with (security_barrier = true) as
  select c.work_date, c.workplace
    from closures c join _req_scope() g on g.name = c.workplace
    left join team_months tm on tm.team_id = g.team_id and tm.ym = to_char(c.work_date, 'YYYY-MM')
   where (g.adm or coalesce(tm.published, g.month_default_public and to_char(c.work_date, 'YYYY-MM') <= _open_until()));

create or replace view public.day_event_view with (security_barrier = true) as
  select e.work_date, e.workplace, e.event
    from day_events e join _req_scope() g on g.name = e.workplace
    left join team_months tm on tm.team_id = g.team_id and tm.ym = to_char(e.work_date, 'YYYY-MM')
   where (g.adm or coalesce(tm.published, g.month_default_public and to_char(e.work_date, 'YYYY-MM') <= _open_until()));

create or replace view public.night_view with (security_barrier = true) as
  select n.work_date, n.workplace, n.hours
    from night_days n join _req_scope() g on g.name = n.workplace
    left join team_months tm on tm.team_id = g.team_id and tm.ym = to_char(n.work_date, 'YYYY-MM')
   where (g.adm or coalesce(tm.published, g.month_default_public and to_char(n.work_date, 'YYYY-MM') <= _open_until()));

create or replace view public.night_member_view with (security_barrier = true) as
  select nm.id, nm.work_date, nm.workplace, nm.staff_id, coalesce(st.name, nm.member_name) as member_name,
         st.avatar_url as avatar, st.instagram, (nm.staff_id is null and nm.show_guest) as is_guest,
         nm.show_guest, nm.start_time, nm.end_time
    from night_members nm left join staff st on st.id = nm.staff_id join _req_scope() g on g.name = nm.workplace
    left join team_months tm on tm.team_id = g.team_id and tm.ym = to_char(nm.work_date, 'YYYY-MM')
   where (g.adm or coalesce(tm.published, g.month_default_public and to_char(nm.work_date, 'YYYY-MM') <= _open_until()))
   order by nm.id;

create or replace view public.application_view with (security_barrier = true) as
  select a.id, a.shift_id, a.applicant_id, st.name as applicant_name, sh.work_date, sh.workplace
    from slot_applications a join staff st on st.id = a.applicant_id join shifts sh on sh.id = a.shift_id join _req_scope() g on g.name = sh.workplace
    left join team_months tm on tm.team_id = g.team_id and tm.ym = to_char(sh.work_date, 'YYYY-MM')
   where g.signed and (g.adm or coalesce(tm.published, g.month_default_public and to_char(sh.work_date, 'YYYY-MM') <= _open_until())) and a.status = 'open';

create or replace view public.swap_view with (security_barrier = true) as
  select sw.id, sw.shift_id, sw.status, sw.reason, sw.created_at, sw.requester_id, rq.name as requester_name,
         sw.taker_id, tk.name as taker_name, sh.work_date, sh.workplace, sh.start_time, sh.end_time
    from swap_requests sw join shifts sh on sh.id = sw.shift_id
    join staff rq on rq.id = sw.requester_id left join staff tk on tk.id = sw.taker_id join _req_scope() g on g.name = sh.workplace
   where g.signed;

create or replace view public.swap_comment_view with (security_barrier = true) as
  select c.id, c.request_id, c.author_id, coalesce(st.name, '(삭제됨)') as author_name, st.avatar_url as avatar, c.body, c.created_at
    from swap_comments c left join staff st on st.id = c.author_id
    join swap_requests r on r.id = c.request_id join shifts sh on sh.id = r.shift_id join _req_scope() g on g.name = sh.workplace
   where g.signed
   order by c.created_at;

create or replace view public.submission_night_view with (security_barrier = true) as
  select q.id, q.ym, q.label, q.sort, q.workplace, q.work_date, q.hours
    from submission_night_q q join _req_scope() g on g.name = q.workplace
   where g.signed;

-- 모두의 제출 답은 그 팀 관리자에게만. 지금 그 팀에 있는 사람만
create or replace view public.submission_answer_view with (security_barrier = true) as
  select a.staff_id, s.name as staff_name, a.ym, a.qkey, a.choice, a.team_id
    from submission_answers a join staff s on s.id = a.staff_id
    join _req_teams() g on g.team_id = a.team_id
    join team_members m on m.team_id = a.team_id and m.staff_id = a.staff_id
   where g.adm;

-- 직원 이름표: 머리글의 토큰으로 내 팀만. 토큰이 없으면 비어요
create or replace function public.staff_directory()
returns table(id bigint, name text, is_admin boolean, has_pin boolean, locked boolean, pin_temp boolean)
language sql stable security definer set search_path to 'public' as $function$
  select distinct s.id, s.name, (s.is_admin or m.role = 'admin'), null::boolean, null::boolean, null::boolean
    from _req_teams() g join team_members m on m.team_id = g.team_id join staff s on s.id = m.staff_id
   where g.signed order by s.name;
$function$;
-- 페이지 함수용: 없는 주소와 아직 안 연 주소는 똑같이 빈 답
create or replace function public.guest_team(p_slug text)
returns table(slug text, title text, og_text text, og_image text, icon_url text)
language sql stable security definer set search_path to 'public' as $function$
  select t.slug, t.title, t.og_text, t.og_image, t.icon_url from teams t
   where t.slug = p_slug and exists (select 1 from stores s where s.team_id = t.id and not s.hidden);
$function$;

-- ── 5. 직원이 부르는 함수 ──
CREATE OR REPLACE FUNCTION public.apply_slot(p_staff_id bigint, p_pin text, p_shift_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; sh shifts;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  select * into sh from shifts where id = p_shift_id;
  if sh.id is null or not _sees_store(v, sh.workplace) then raise exception '근무를 찾을 수 없습니다'; end if;
  if sh.staff_id is not null or sh.guest_name is not null then raise exception '이미 담당자가 있는 근무예요'; end if;
  insert into slot_applications(shift_id, applicant_id) values (p_shift_id, p_staff_id)
    on conflict (shift_id, applicant_id) do update set status='open';
end; $function$;

CREATE OR REPLACE FUNCTION public.request_sub(p_staff_id bigint, p_pin text, p_shift_id bigint, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; sh shifts;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  select * into sh from shifts where id = p_shift_id for update;
  if sh.id is null or not _sees_store(v, sh.workplace) then raise exception '근무를 찾을 수 없습니다'; end if;
  if sh.staff_id is distinct from p_staff_id then
    raise exception '본인 근무만 대타를 구할 수 있어요'; end if;
  if exists (select 1 from swap_requests where shift_id = p_shift_id and status = 'open') then
    raise exception '이미 대타를 구하는 중이에요'; end if;
  update shifts set status = 'seeking_sub' where id = p_shift_id;
  insert into swap_requests(shift_id, requester_id, reason)
    values (p_shift_id, p_staff_id, p_reason);
end; $function$;

CREATE OR REPLACE FUNCTION public.accept_sub(p_staff_id bigint, p_pin text, p_request_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; req swap_requests; sh shifts;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  select * into req from swap_requests where id = p_request_id;
  if req.id is null or not exists (select 1 from shifts x where x.id = req.shift_id and _sees_store(v, x.workplace)) then raise exception '요청을 찾을 수 없습니다'; end if;
  -- v2: 근무 행을 먼저 잠그고(알림용 읽기 겸) 요청 행을 잠가 다시 읽음 → 동시 수락은 두 번째가 '이미 처리된 요청이에요'
  select * into sh from shifts where id = req.shift_id for update;
  select * into req from swap_requests where id = p_request_id for update;
  if req.id is null then raise exception '요청을 찾을 수 없습니다'; end if;
  if not _works_at(v.id, sh.workplace) then raise exception '이 팀 직원만 대신 들어갈 수 있어요'; end if;
  if req.status <> 'open' then raise exception '이미 처리된 요청이에요'; end if;
  if req.requester_id = p_staff_id then raise exception '본인 대타는 직접 설 수 없어요'; end if;
  update shifts set staff_id = p_staff_id, status = 'confirmed' where id = req.shift_id;
  update swap_requests set status = 'completed', taker_id = p_staff_id, resolved_at = now()
    where id = p_request_id;
  -- v2: 알림
  perform _add_notifications(array[req.requester_id], 'swap_taken',
    format('%s %s 대타 확정', _md_label(sh.work_date), sh.workplace),
    format('%s님이 대타를 맡았어요', v.name),
    jsonb_build_object('tab','mine','date',sh.work_date,'workplace',sh.workplace,'request_id',req.id));
end; $function$;

CREATE OR REPLACE FUNCTION public.cancel_sub(p_staff_id bigint, p_pin text, p_request_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; req swap_requests;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  select * into req from swap_requests where id = p_request_id;
  if req.id is null or not exists (select 1 from shifts x where x.id = req.shift_id and _sees_store(v, x.workplace)) then raise exception '요청을 찾을 수 없습니다'; end if;
  if req.status <> 'open' then raise exception '이미 처리된 요청이에요'; end if;
  if req.requester_id <> p_staff_id and not exists (select 1 from shifts x where x.id = req.shift_id and _can_store(v, x.workplace)) then
    raise exception '본인 요청만 취소할 수 있어요'; end if;
  update shifts set status = 'confirmed' where id = req.shift_id;
  update swap_requests set status = 'cancelled', resolved_at = now() where id = p_request_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.add_swap_comment(p_staff_id bigint, p_pin text, p_request_id bigint, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  if nullif(trim(p_body),'') is null then raise exception '내용을 입력하세요'; end if;
  if not exists (select 1 from swap_requests r join shifts sh on sh.id = r.shift_id
                  where r.id = p_request_id and _sees_store(v, sh.workplace)) then
    raise exception '요청을 찾을 수 없습니다'; end if;
  insert into swap_comments(request_id, author_id, body) values (p_request_id, p_staff_id, trim(p_body));
end; $function$;

CREATE OR REPLACE FUNCTION public.delete_swap_comment(p_staff_id bigint, p_pin text, p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; c swap_comments;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  select c0.* into c from swap_comments c0 join swap_requests r on r.id = c0.request_id join shifts sh on sh.id = r.shift_id
   where c0.id = p_id and _sees_store(v, sh.workplace);
  if c.id is null then return; end if;
  if c.author_id is distinct from p_staff_id and not exists (select 1 from swap_requests r join shifts sh on sh.id = r.shift_id where r.id = c.request_id and _can_store(v, sh.workplace)) then
    raise exception '본인 댓글만 지울 수 있어요'; end if;
  delete from swap_comments where id = p_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.set_my_shift_time(p_staff_id bigint, p_pin text, p_kind text, p_id bigint, p_start text, p_end text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v staff;
  s text := nullif(trim(p_start), '');
  e text := nullif(trim(p_end), '');
  today date := ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date;
  n integer;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  if (s is not null and s !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
     or (e is not null and e !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
    raise exception '시간은 HH:MM 으로 적어 주세요';
  end if;
  if p_kind = 'day' then
    update shifts set start_time = coalesce(s, ''), end_time = coalesce(e, '')
      where id = p_id and staff_id = v.id and work_date >= today
        and _sees_store(v, workplace);
  elsif p_kind = 'night' then
    update night_members set start_time = s, end_time = e
      where id = p_id and staff_id = v.id and work_date >= today
        and _sees_store(v, workplace);
  else
    raise exception '잘못된 근무예요';
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception '내 근무만, 오늘부터 바꿀 수 있어요'; end if;
  return true;
end; $function$;

CREATE OR REPLACE FUNCTION public.staff_day_shorts(p_staff_id bigint, p_pin text, p_from date, p_to date)
 RETURNS TABLE(work_date date, workplace text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception '로그인이 필요합니다'; end if;
  return query select d.work_date, d.workplace from day_short d join stores s on s.name = d.workplace join teams t on t.id = s.team_id
    left join team_months tm on tm.team_id = s.team_id and tm.ym = to_char(d.work_date, 'YYYY-MM')
    where d.work_date between p_from and p_to
      and (_can_store(v, d.workplace) or (_sees_store(v, d.workplace) and coalesce(tm.published, t.month_default_public and to_char(d.work_date, 'YYYY-MM') <= _open_until())))
    order by d.work_date, d.workplace;
end; $function$;

drop function if exists public.my_submission(bigint, text, text);
create or replace function public.my_submission(p_staff_id bigint, p_pin text, p_ym text, p_team bigint default null)
returns json
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  t := _my_team(v, p_team);
  return coalesce((select json_agg(json_build_object('qkey', a.qkey, 'choice', a.choice))
    from submission_answers a where a.staff_id = v.id and a.ym = p_ym and a.team_id = t), '[]'::json);
end; $function$;

-- 팀을 안 보내면(옛 화면) 읽기 · 지우기 · 넣기가 모두 같은 기본 팀이에요
drop function if exists public.submit_shift(bigint, text, text, jsonb);
create or replace function public.submit_shift(p_staff_id bigint, p_pin text, p_ym text, p_answers jsonb, p_team bigint default null)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; n int; t bigint;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  t := _my_team(v, p_team);
  if not exists (select 1 from team_months where team_id = t and ym = p_ym and submit_open) then
    raise exception '지금은 제출 기간이 아니에요';
  end if;
  -- 다른 팀 매장과 없는 이름은 같은 오류
  if exists (select 1 from jsonb_array_elements(p_answers) e
              where coalesce(e->>'choice','') not in ('', '상관없음', '출근불가능', '가능', '불가능')
                and not exists (select 1 from stores s where s.name = e->>'choice' and s.team_id = t)) then
    raise exception '화면을 새로고침한 뒤 다시 제출해 주세요';
  end if;
  -- 야간 문항을 못 받은 옛 화면은 야간 답을 하나도 안 보내요. 그때는 냈던 야간 답을 그대로 둬요 (새 화면은 지운 문항도 빈 값으로 보내요)
  delete from submission_answers a where a.staff_id = v.id and a.ym = p_ym and a.team_id = t
    and (a.qkey not like 'n:%' or exists (select 1 from jsonb_array_elements(p_answers) e where e->>'qkey' like 'n:%'));
  insert into submission_answers(team_id, staff_id, ym, qkey, choice)
    select t, v.id, p_ym, e->>'qkey', e->>'choice'
    from jsonb_array_elements(p_answers) e
    where coalesce(e->>'choice','') <> ''
      -- 없는 야간 문항과 다른 팀 문항은 똑같이 빼요
      and (e->>'qkey' not like 'n:%'
           or exists (select 1 from submission_night_q q join stores s on s.name = q.workplace where 'n:' || q.id = e->>'qkey' and s.team_id = t));
  get diagnostics n = row_count;
  return n;
end; $function$;

CREATE OR REPLACE FUNCTION public.my_notifications(p_staff_id bigint, p_pin text, p_limit integer DEFAULT 30)
 RETURNS TABLE(id bigint, kind text, title text, body text, link jsonb, created_at timestamp with time zone, read_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  return query
    select n.id, n.kind, n.title, n.body, n.link, n.created_at, n.read_at
      from staff_notifications n
     where n.staff_id = p_staff_id
       and (n.link->>'workplace' is null or _sees_store(v, n.link->>'workplace'))
     order by n.created_at desc, n.id desc
     limit least(greatest(coalesce(p_limit, 30), 1), 100);
end; $function$;

CREATE OR REPLACE FUNCTION public.mark_my_notifications_read(p_staff_id bigint, p_pin text, p_ids bigint[] DEFAULT NULL::bigint[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; n int;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  update staff_notifications
     set read_at = now()
   where staff_id = p_staff_id
     and read_at is null
     and (link->>'workplace' is null or _sees_store(v, link->>'workplace'))
     and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end; $function$;

CREATE OR REPLACE FUNCTION public._add_notifications(p_ids bigint[], p_kind text, p_title text, p_body text, p_link jsonb DEFAULT NULL::jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n int := 0;
begin
  if p_ids is null or cardinality(p_ids) = 0 then return 0; end if;
  begin
    insert into staff_notifications(staff_id, kind, title, body, link)
      select distinct x, p_kind, p_title, p_body, p_link
        from unnest(p_ids) x
       where x is not null and exists (select 1 from staff s where s.id = x
              and (p_link->>'workplace' is null or _sees_store(s, p_link->>'workplace')));
    get diagnostics n = row_count;
  exception when others then
    raise warning '_add_notifications(%) failed: %', p_kind, sqlerrm;
    n := 0;
  end;
  return n;
end; $function$;

CREATE OR REPLACE FUNCTION public.my_profile(p_staff_id bigint, p_pin text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  return json_build_object('name',v.name,'instagram',v.instagram,'avatar_url',v.avatar_url,'is_admin',v.is_admin,'waiting',v.waiting,
    'teams', coalesce((select json_agg(json_build_object('id',t.id,'name',t.name,'role',m.role) order by t.is_home desc, t.id) from team_members m join teams t on t.id = m.team_id where m.staff_id = v.id), '[]'::json),
    'mateyou', case when v.mateyou_member_id is not null and v.mateyou_pin_tag is not distinct from _mateyou_pin_tag(v.pin)
                    then json_build_object('name', v.mateyou_name, 'pp', v.mateyou_pp, 'avatar', v.mateyou_avatar) end);
end; $function$;

-- ── 6. 로그인 · 메이트유: 팀 관리자도 파트너+ 예외. 없는 이름과 틀린 PIN 은 같은 글 ──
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

CREATE OR REPLACE FUNCTION public.mateyou_join(p_link text, p_name text)
 RETURNS TABLE(id bigint, name text, is_admin boolean, avatar_url text, pin_temp boolean, token text, err text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare t mateyou_link_tickets; m uuid; nm text := btrim(coalesce(p_name, '')); s staff; cn text;
begin
  if nm !~ '^[가-힣]{1,8}$' then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '닉네임은 한글로만 8자까지 써 주세요.'::text;
    return;
  end if;
  t := _mateyou_link_member(p_link);
  m := t.member_id;
  if m is null then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '메이트유 로그인 시간이 지났어요. 다시 시도해 주세요.'::text;
    return;
  end if;
  if not t.pp then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '파트너+만 새로 가입할 수 있어요.'::text;
    return;
  end if;
  if exists (select 1 from staff x where x.mateyou_member_id = m) then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '이 메이트유 계정은 이미 가입돼 있어요. 다시 로그인해 주세요.'::text;
    return;
  end if;
  if exists (select 1 from staff x where x.name = nm) then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '쓸 수 없는 닉네임이에요.'::text;
    return;
  end if;
  insert into staff(name, pin, is_admin, mateyou_member_id, mateyou_pin_tag, mateyou_pp, waiting) values (nm, null, false, m, _mateyou_pin_tag(null), true, true) returning * into s;
  perform _mateyou_apply_prof(s.id, t.prof);
  select * into s from staff where staff.id = s.id;
  delete from mateyou_link_tickets where member_id = m;
  return query select s.id, s.name, s.is_admin, s.avatar_url, false, _mateyou_session(s.id), null::text;
exception when unique_violation then
  get stacked diagnostics cn = constraint_name;
  return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
    case when cn = 'staff_name_key' then '쓸 수 없는 닉네임이에요.' else '이 메이트유 계정은 이미 가입돼 있어요. 다시 로그인해 주세요.' end;
end $function$;

-- ── 7. 관리자 함수: 매장으로 판단 ──
CREATE OR REPLACE FUNCTION public.admin_add_shift(p_admin_id bigint, p_pin text, p_work_date date, p_workplace text, p_start text, p_end text, p_assignee bigint DEFAULT NULL::bigint, p_memo text DEFAULT NULL::text, p_guest text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if p_assignee is not null and not _works_at(p_assignee, p_workplace) then raise exception '직원을 찾을 수 없습니다'; end if;
  insert into shifts(work_date, workplace, start_time, end_time, staff_id, guest_name, memo)
    values (p_work_date, p_workplace, p_start, p_end, p_assignee, nullif(trim(p_guest),''), p_memo);
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_add_night_member(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_staff_id bigint DEFAULT NULL::bigint, p_name text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if p_staff_id is null and nullif(trim(p_name),'') is null then
    raise exception '직원을 선택하거나 게스트 이름을 입력하세요'; end if;
  if p_staff_id is not null and not _works_at(p_staff_id, p_workplace) then raise exception '직원을 찾을 수 없습니다'; end if;
  insert into night_members(work_date, workplace, staff_id, member_name)
    values (p_date, p_workplace, p_staff_id, nullif(trim(p_name),''));
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_assign_from_submission(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_staff_ids bigint[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; sid bigint; n int := 0;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if p_staff_ids is null then return 0; end if;
  if exists (select 1 from unnest(p_staff_ids) x where not _works_at(x, p_workplace)) then raise exception '직원을 찾을 수 없습니다'; end if;
  foreach sid in array p_staff_ids loop
    if not exists (select 1 from shifts where work_date = p_date and workplace = p_workplace and staff_id = sid) then
      insert into shifts(work_date, workplace, start_time, end_time, staff_id)
        values (p_date, p_workplace, '', '', sid);
      n := n + 1;
    end if;
  end loop;
  return n;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_add_night_q(p_admin_id bigint, p_pin text, p_ym text, p_workplace text, p_work_date date, p_hours text, p_label text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if p_work_date is null then raise exception '날짜를 골라주세요'; end if;
  if not exists (select 1 from submission_night_q where ym = p_ym and workplace = p_workplace and work_date = p_work_date) then
    insert into submission_night_q(ym, label, sort, workplace, work_date, hours)
      values (p_ym, p_label, extract(day from p_work_date)::int, p_workplace, p_work_date, nullif(trim(p_hours),''));
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_night(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_on boolean, p_hours text DEFAULT '주간 16:00~22:00 · 야간 22:00~익일 05:00'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if p_on then
    insert into night_days(work_date, workplace, hours)
      values (p_date, p_workplace, coalesce(nullif(trim(p_hours),''),'주간 16:00~22:00 · 야간 22:00~익일 05:00'))
      on conflict (work_date, workplace) do update set hours = excluded.hours;
  else
    delete from night_days where work_date = p_date and workplace = p_workplace;
    delete from night_members where work_date = p_date and workplace = p_workplace;
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_day_event(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_event text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; e text;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  e := nullif(trim(p_event), '');
  if e is null then delete from day_events where work_date=p_date and workplace=p_workplace;
  else insert into day_events(work_date, workplace, event) values (p_date, p_workplace, e)
    on conflict (work_date, workplace) do update set event=excluded.event; end if;
  update shifts set memo = e where work_date=p_date and workplace=p_workplace;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_guest_label(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_name text, p_show boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; n1 integer; n2 integer; nm text := nullif(trim(p_name), '');
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if nm is null then raise exception '이름이 비어 있어요'; end if;
  update shifts set show_guest = coalesce(p_show, true)
    where work_date = p_date and workplace = p_workplace and staff_id is null and guest_name = nm;
  get diagnostics n1 = row_count;
  update night_members set show_guest = coalesce(p_show, true)
    where work_date = p_date and workplace = p_workplace and staff_id is null and member_name = nm;
  get diagnostics n2 = row_count;
  return n1 + n2;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_day_short(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if coalesce(p_on, false) then
    insert into day_short(work_date, workplace) values (p_date, p_workplace) on conflict do nothing;
  else
    delete from day_short where work_date = p_date and workplace = p_workplace;
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_day_off(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_off boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; b closure_shift_backup; sid bigint; gname text; v_row jsonb;
        v_present bigint[]; v_guests text[]; v_wp_has boolean;
        n_ok int := 0; n_skip int := 0; n_fail int := 0;
        w_off boolean;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  -- v2: 같은 날+근무지에 대한 동시 지정/해제를 순서대로
  perform pg_advisory_xact_lock(hashtext('admin_set_day_off:' || p_date || ':' || p_workplace));
  -- 요일표 저장과 겹치지 않게 매장 줄을 먼저 잡고, 그 뒤에 요일을 읽어요
  perform 1 from stores where name = p_workplace for key share;
  w_off := exists (select 1 from store_week w where w.workplace = p_workplace and w.dow = extract(isodow from p_date) and not w.open);
  if p_off then
    -- v2: 이미 휴무인 날 → 아무것도 하지 않음 (백업을 다시 만들지 않음 · 휴무 중 추가된 근무도 지우지 않음)
    if exists (select 1 from closures where work_date = p_date and workplace = p_workplace) then
      return;
    end if;
    -- 그날만 열어 둔 쉬는 요일이면 그 줄을 지워요. 근무가 없으면 그것으로 다시 쉬는 날이에요
    if w_off then
      update store_day_plan set open = false where work_date = p_date and workplace = p_workplace;
      delete from store_day_plan where work_date = p_date and workplace = p_workplace and not open and day_need is null and night_need is null;
      if _rest_day(p_date, p_workplace) then return; end if;
    end if;
    -- v2: 백업하는 동안 그날 근무에 대타요청/댓글/신청이 새로 붙거나 바뀌지 못하게 잠금
    --     (순서는 LIVE cancel_sub / admin_delete_shift / admin_set_assignment 와 같게: 근무 → 대타요청
    --      · swap_comments / slot_applications 는 이 행들의 FK 에 걸림)
    perform 1 from shifts where work_date = p_date and workplace = p_workplace for update;
    perform 1 from swap_requests r join shifts sh on sh.id = r.shift_id
      where sh.work_date = p_date and sh.workplace = p_workplace
      for update of r;
    -- v2: LIVE 의 delete 를 백업과 한 문장으로 → 지운 근무 = 백업한 근무 (그 사이 새로 들어온 근무도 빠짐없이)
    --     (같은 shift_id 가 이미 있으면 최신 상태로 덮어씀)
    with del as (
      delete from shifts where work_date = p_date and workplace = p_workplace
      returning *
    )
    insert into closure_shift_backup(shift_id, work_date, workplace, shift_row,
                                     swap_requests, swap_comments, slot_applications, closed_by)
      select sh.id, sh.work_date, sh.workplace,
             -- 신청으로 생긴 줄이라는 표시도 같이 (되돌릴 때 auto_slots 에 다시 적어요)
             to_jsonb(sh) || case when exists (select 1 from auto_slots a where a.shift_id = sh.id) then '{"_auto": true}'::jsonb else '{}'::jsonb end,
             coalesce((select jsonb_agg(to_jsonb(r) order by r.id)
                         from swap_requests r where r.shift_id = sh.id), '[]'::jsonb),
             coalesce((select jsonb_agg(to_jsonb(c) order by c.id)
                         from swap_comments c join swap_requests r on r.id = c.request_id
                        where r.shift_id = sh.id), '[]'::jsonb),
             coalesce((select jsonb_agg(to_jsonb(a) order by a.id)
                         from slot_applications a where a.shift_id = sh.id), '[]'::jsonb),
             p_admin_id
        from del sh
    on conflict (shift_id) do update
      set work_date = excluded.work_date, workplace = excluded.workplace,
          shift_row = excluded.shift_row, swap_requests = excluded.swap_requests,
          swap_comments = excluded.swap_comments, slot_applications = excluded.slot_applications,
          closed_at = now(), closed_by = excluded.closed_by;
    insert into closures(work_date, workplace) values (p_date, p_workplace) on conflict do nothing;
  else
    delete from closures where work_date = p_date and workplace = p_workplace;
    -- 쉬는 요일은 그날만 열어요 (아래에서 근무를 되돌려 넣기 전에)
    if w_off then
      insert into store_day_plan(work_date, workplace, open) values (p_date, p_workplace, true)
        on conflict (work_date, workplace) do update set open = true;
    end if;
    -- v2: 백업 복원. 충돌 판단은 복원 "전"에 이미 있던 근무 기준 (같은 직원의 근무 2개도 둘 다 복원)
    --     휴무 중에 그날을 다시 짰을 수 있음 (LIVE admin_set_assignment: 한 사람 하루 한 층)
    select coalesce(array_agg(distinct staff_id) filter (where staff_id is not null), '{}'),
           coalesce(array_agg(distinct guest_name) filter (where guest_name is not null), '{}'),
           coalesce(bool_or(workplace = p_workplace), false)
      into v_present, v_guests, v_wp_has
      from shifts where work_date = p_date
       and workplace in (select b2.name from stores a2 join stores b2 on b2.team_id = a2.team_id where a2.name = p_workplace);   -- 다른 팀 근무는 보지 않아요
    for b in select * from closure_shift_backup
              where work_date = p_date and workplace = p_workplace
              order by shift_id
              for update loop
      -- 행마다 따로 시도 · 충돌이 아닌 실패(FK · NOT NULL · 나중에 생긴 컬럼 등)는 세어 두었다가 아래에서 해제 전체 취소
      begin
        -- 충돌 1: 같은 id 의 근무가 이미 있음
        if exists (select 1 from shifts where id = b.shift_id) then
          n_skip := n_skip + 1;
          raise notice 'admin_set_day_off: 근무 % 는 이미 있어 복원하지 않음', b.shift_id;
          continue;
        end if;
        -- 그 사이 삭제된 직원 = FK on delete set null 과 같이 빈자리(또는 게스트)로 보고 판단
        v_row := b.shift_row;
        sid := nullif(v_row->>'staff_id', '')::bigint;
        if sid is not null and not exists (select 1 from staff where id = sid) then
          sid := null;
          v_row := v_row || '{"staff_id": null}'::jsonb;
        end if;
        gname := case when sid is null then nullif(v_row->>'guest_name', '') end;
        -- 충돌 2(a): 같은 직원이 그날 어느 근무지든 이미 근무 있음
        if sid is not null and sid = any(v_present) then
          n_skip := n_skip + 1;
          raise notice 'admin_set_day_off: 근무 % 는 직원 % 이(가) 그날 이미 배정돼 복원하지 않음', b.shift_id, sid;
          continue;
        end if;
        -- 충돌 2(b): 같은 이름의 게스트가 그날 어느 근무지든 이미 있음
        if gname is not null and gname = any(v_guests) then
          n_skip := n_skip + 1;
          raise notice 'admin_set_day_off: 근무 % 는 게스트가 그날 이미 배정돼 복원하지 않음', b.shift_id;
          continue;
        end if;
        -- 충돌 2(c): 빈자리인데 그날+근무지에 이미 근무가 있음 (다시 짠 날)
        if sid is null and gname is null and v_wp_has then
          n_skip := n_skip + 1;
          raise notice 'admin_set_day_off: 빈자리 근무 % 는 그날을 다시 짜서 복원하지 않음', b.shift_id;
          continue;
        end if;
        -- 근무
        insert into shifts overriding system value
          select x.* from jsonb_populate_record(null::shifts, v_row) x;
        if v_row ? '_auto' then insert into auto_slots values (b.shift_id) on conflict do nothing; end if;
        -- 빈자리 신청 (삭제된 신청자 = cascade 와 같이 버림)
        insert into slot_applications overriding system value
          select x.* from jsonb_array_elements(b.slot_applications) e
            cross join lateral jsonb_populate_record(null::slot_applications, e) x
           where exists (select 1 from staff s where s.id = x.applicant_id)
        on conflict do nothing;
        -- 대타 요청 (삭제된 요청자 = cascade 와 같이 버림 · 삭제된 taker = set null)
        insert into swap_requests overriding system value
          select x.* from jsonb_array_elements(b.swap_requests) e
            cross join lateral jsonb_populate_record(null::swap_requests,
              e || case when exists (select 1 from staff s where s.id = nullif(e->>'taker_id','')::bigint)
                        then '{}'::jsonb else '{"taker_id": null}'::jsonb end) x
           where exists (select 1 from staff s where s.id = x.requester_id)
        on conflict do nothing;
        -- 댓글 (복원된 요청의 댓글만 · 삭제된 작성자 = set null)
        insert into swap_comments overriding system value
          select x.* from jsonb_array_elements(b.swap_comments) e
            cross join lateral jsonb_populate_record(null::swap_comments,
              e || case when exists (select 1 from staff s where s.id = nullif(e->>'author_id','')::bigint)
                        then '{}'::jsonb else '{"author_id": null}'::jsonb end) x
           where exists (select 1 from swap_requests r where r.id = x.request_id)
        on conflict do nothing;
        -- 열린 대타 요청이 복원되지 못했으면 근무 상태를 확정으로 (대타 게시판과 어긋나지 않게)
        update shifts set status = 'confirmed'
         where id = b.shift_id and status = 'seeking_sub'
           and not exists (select 1 from swap_requests r where r.shift_id = b.shift_id and r.status = 'open');
        n_ok := n_ok + 1;
      exception when others then
        n_fail := n_fail + 1;
        raise warning 'admin_set_day_off: 근무 % 복원 실패: %', b.shift_id, sqlerrm;
      end;
    end loop;
    -- v2: 충돌이 아닌 실패가 하나라도 있으면 해제 전체 취소 (휴무 유지 · 백업 그대로 · 아무것도 조용히 버리지 않음)
    if n_fail > 0 then
      raise exception '근무 %건을 되돌리지 못해 휴무를 풀지 않았어요. 관리자에게 알려 주세요', n_fail;
    end if;
    -- v2: 충돌로 건너뛴 행까지 그날 백업은 전부 삭제 (대타요청/댓글/신청 백업도 같은 행에 있어 함께 사라짐)
    delete from closure_shift_backup where work_date = p_date and workplace = p_workplace;
    if n_ok + n_skip > 0 then
      raise notice 'admin_set_day_off(%, %): restored=% skipped=%', p_date, p_workplace, n_ok, n_skip;
    end if;
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_import_shifts(p_admin_id bigint, p_pin text, p_workplace text, p_rows jsonb, p_replace boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; e jsonb; sid bigint; nm text; d date; cnt int := 0; created int := 0; skipped int := 0; mind date; maxd date;
begin
  v := _need_super(p_admin_id, p_pin);
  if not exists (select 1 from stores where name = p_workplace) then raise exception '근무지가 올바르지 않습니다'; end if;
  select min((x->>'d')::date), max((x->>'d')::date) into mind, maxd from jsonb_array_elements(p_rows) x;
  if p_replace and mind is not null then
    delete from shifts where workplace = p_workplace and work_date between mind and maxd;
  end if;
  for e in select * from jsonb_array_elements(p_rows) loop
    d := (e->>'d')::date; nm := nullif(trim(e->>'name'), ''); sid := null;
    if nm is not null and nm <> '부족' then
      select id into sid from staff where name = nm;
      if sid is null then insert into staff(name, pin) values (nm, null) returning id into sid; created := created + 1; end if;
    end if;
    begin
      insert into shifts(work_date, workplace, start_time, end_time, staff_id, memo)
        values (d, p_workplace, e->>'s', e->>'e', sid, nullif(e->>'memo',''));
      cnt := cnt + 1;
    exception when raise_exception then skipped := skipped + 1;   -- _shift_once 가 거절한 겹치는 줄만 빼고 나머지는 넣어요
    end;
  end loop;
  return json_build_object('inserted', cnt, 'new_staff', created, 'skipped', skipped, 'from', mind, 'to', maxd);
end; $function$;

drop function if exists public.admin_set_assignment(bigint, text, date, bigint, text, boolean);
create or replace function public.admin_set_assignment(p_admin_id bigint, p_pin text, p_date date, p_staff_id bigint, p_workplace text,
  p_all boolean default false, p_team bigint default null)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; wp text := nullif(btrim(p_workplace), '');
begin
  if wp is not null then
    v := _need_store(p_admin_id, p_pin, wp);
    select team_id into t from stores where name = wp;
  else
    v := _need_admin(p_admin_id, p_pin);
    t := _admin_team(v, p_team);
  end if;
  if not exists (select 1 from team_members where team_id = t and staff_id = p_staff_id) then raise exception '직원을 찾을 수 없습니다'; end if;
  -- 이 팀 매장의 근무만 바꿔요. p_all 이 없으면(옛 화면) 가린 매장 근무도 남겨요
  delete from shifts sh using stores s where s.name = sh.workplace and s.team_id = t
    and sh.work_date = p_date and sh.staff_id = p_staff_id and (p_all or not s.hidden or s.name = wp);
  if wp is not null then
    insert into shifts(work_date, workplace, start_time, end_time, staff_id) values (p_date, wp, '', '', p_staff_id);
  end if;
end; $function$;

-- ── 8. 관리자 함수: 줄 번호로 판단. 남의 팀 줄은 없는 줄과 같아요 ──
CREATE OR REPLACE FUNCTION public.admin_update_shift(p_admin_id bigint, p_pin text, p_shift_id bigint, p_start text, p_end text, p_assignee bigint DEFAULT NULL::bigint, p_guest text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_admin(p_admin_id, p_pin);
  if not exists (select 1 from shifts x where x.id = p_shift_id and _can_store(v, x.workplace)) then return; end if;
  if p_assignee is not null and not exists (select 1 from shifts x where x.id = p_shift_id and (x.staff_id = p_assignee or _works_at(p_assignee, x.workplace))) then raise exception '직원을 찾을 수 없습니다'; end if;
  update shifts set start_time = p_start, end_time = p_end,
    staff_id = p_assignee, guest_name = nullif(trim(p_guest),''), status = 'confirmed'
    where id = p_shift_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_delete_shift(p_admin_id bigint, p_pin text, p_shift_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_admin(p_admin_id, p_pin);
  delete from shifts where id = p_shift_id and _can_store(v, workplace);
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_remove_night_member(p_admin_id bigint, p_pin text, p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_admin(p_admin_id, p_pin);
  delete from night_members where id = p_id and _can_store(v, workplace);
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_del_night_q(p_admin_id bigint, p_pin text, p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_admin(p_admin_id, p_pin);
  if not exists (select 1 from submission_night_q q where q.id = p_id and _can_store(v, q.workplace)) then return; end if;
  delete from submission_night_q where id = p_id;
  delete from submission_answers where qkey = 'n:' || p_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_move_shift(p_admin_id bigint, p_pin text, p_shift_id bigint, p_workplace text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if not exists (select 1 from shifts x where x.id = p_shift_id and _can_store(v, x.workplace)) then return; end if;
  if exists (select 1 from shifts x where x.id = p_shift_id and x.staff_id is not null and not _works_at(x.staff_id, p_workplace)) then raise exception '직원을 찾을 수 없습니다'; end if;
  update shifts set workplace = p_workplace where id = p_shift_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_approve_application(p_admin_id bigint, p_pin text, p_app_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; a slot_applications; sh shifts; v_others bigint[];
begin
  v := _need_admin(p_admin_id, p_pin);
  select * into a from slot_applications where id = p_app_id;
  if a.id is null or not exists (select 1 from shifts x where x.id = a.shift_id and _can_store(v, x.workplace)) then raise exception '신청을 찾을 수 없습니다'; end if;
  if not exists (select 1 from shifts x where x.id = a.shift_id and _works_at(a.applicant_id, x.workplace)) then raise exception '직원을 찾을 수 없습니다'; end if;
  -- v2: 알림용 읽기
  select * into sh from shifts where id = a.shift_id;
  select array_agg(applicant_id) into v_others from slot_applications
   where shift_id = a.shift_id and status = 'open' and id <> p_app_id;
  update shifts set staff_id = a.applicant_id, status = 'confirmed' where id = a.shift_id;
  update slot_applications set status='rejected' where shift_id = a.shift_id and status='open' and id <> p_app_id;
  update slot_applications set status='approved' where id = p_app_id;
  -- v2: 알림
  if a.status is distinct from 'approved' then
    perform _add_notifications(array[a.applicant_id], 'application_approved', '빈자리 신청이 수락됐어요',
      format('%s %s 근무가 확정됐어요', _md_label(sh.work_date), sh.workplace),
      jsonb_build_object('tab','schedule','date',sh.work_date,'workplace',sh.workplace,'app_id',a.id));
  end if;
  perform _add_notifications(v_others, 'application_rejected', '빈자리 신청이 거절됐어요',
    format('%s %s 신청이 거절됐어요', _md_label(sh.work_date), sh.workplace),
    jsonb_build_object('tab','schedule','date',sh.work_date,'workplace',sh.workplace));
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_reject_application(p_admin_id bigint, p_pin text, p_app_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; a slot_applications; sh shifts;
begin
  v := _need_admin(p_admin_id, p_pin);
  -- v2: 알림용 읽기 (바뀌기 전 상태)
  select * into a from slot_applications where id = p_app_id;
  if a.id is null or not exists (select 1 from shifts x where x.id = a.shift_id and _can_store(v, x.workplace)) then return; end if;
  update slot_applications set status='rejected' where id = p_app_id;
  -- v2: 알림
  if a.id is not null and a.status is distinct from 'rejected' then
    select * into sh from shifts where id = a.shift_id;
    perform _add_notifications(array[a.applicant_id], 'application_rejected', '빈자리 신청이 거절됐어요',
      format('%s %s 신청이 거절됐어요', _md_label(sh.work_date), sh.workplace),
      jsonb_build_object('tab','schedule','date',sh.work_date,'workplace',sh.workplace,'app_id',a.id));
  end if;
end; $function$;

-- ── 9. 관리자 함수: 팀의 달 ──
drop function if exists public.admin_set_published(bigint, text, text, boolean);
create or replace function public.admin_set_published(p_admin_id bigint, p_pin text, p_ym text, p_pub boolean, p_team bigint default null)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; v_prev boolean; t bigint;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  select coalesce((select published from team_months where team_id = t and ym = p_ym), (select month_default_public and p_ym <= _open_until() from teams where id = t)) into v_prev;
  insert into team_months(team_id, ym, published, updated_at) values (t, p_ym, p_pub, now())
    on conflict (team_id, ym) do update set published = excluded.published, updated_at = now();
  if (select is_home from teams where id = t) then
    insert into schedule_status(ym, published, updated_at) values (p_ym, p_pub, now())
      on conflict (ym) do update set published = excluded.published, updated_at = now();
  end if;
  if p_pub and v_prev is false then
    perform _add_notifications(
      array(select s.id from staff s join team_members m on m.staff_id = s.id and m.team_id = t where s.pin is not null and s.id <> v.id),
      'schedule_published', '스케줄 공개', _ym_label(p_ym) || ' 스케줄이 공개됐어요', jsonb_build_object('tab','schedule','ym',p_ym,'team',t));
  end if;
end; $function$;
drop function if exists public.admin_set_submit_open(bigint, text, text, boolean);
create or replace function public.admin_set_submit_open(p_admin_id bigint, p_pin text, p_ym text, p_open boolean, p_team bigint default null)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; r team_months;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  -- 줄이 없던 달은 팀 기본값으로. 제출을 열었다고 달이 공개되면 안 돼요
  insert into team_months(team_id, ym, published, submit_open, updated_at)
    select t, p_ym, x.month_default_public and p_ym <= _open_until(), p_open, now() from teams x where x.id = t
    on conflict (team_id, ym) do update set submit_open = excluded.submit_open, updated_at = now() returning * into r;
  if (select is_home from teams where id = t) then
    insert into schedule_status(ym, published, submit_open, updated_at) values (p_ym, r.published, p_open, now())
      on conflict (ym) do update set submit_open = excluded.submit_open, updated_at = now();
  end if;
end; $function$;
drop function if exists public.admin_remind_submission(bigint, text, text);
create or replace function public.admin_remind_submission(p_admin_id bigint, p_pin text, p_ym text, p_team bigint default null)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; n int; t bigint;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  if not exists (select 1 from team_months where team_id = t and ym = p_ym and submit_open) then raise exception '지금은 제출 기간이 아니에요'; end if;
  insert into staff_notifications(staff_id, kind, title, body, link)
    select s.id, 'submission_reminder', '시프트 제출 알림', _ym_label(p_ym) || ' 시프트를 아직 제출하지 않았어요', jsonb_build_object('tab','submit','ym',p_ym,'team',t)
      from staff s join team_members m on m.staff_id = s.id and m.team_id = t
     where s.pin is not null and s.id <> v.id
       and not exists (select 1 from submission_answers a where a.staff_id = s.id and a.ym = p_ym and a.team_id = t);
  get diagnostics n = row_count;
  return n;
end; $function$;
drop function if exists public.admin_remind_mateyou_link(bigint, text);
create or replace function public.admin_remind_mateyou_link(p_admin_id bigint, p_pin text, p_team bigint default null)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; n int; t bigint;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  insert into staff_notifications(staff_id, kind, title, body, link)
    select s.id, 'mateyou_link_reminder', '메이트유 계정 연결',
           '모에 스케줄을 메이트유 계정으로 써요. 한 번만 연결해 두면 다음부터 바로 들어와요.', jsonb_build_object('tab', 'schedule', 'team', t)
      from staff s join team_members m on m.staff_id = s.id and m.team_id = t
     where s.pin is not null and s.id <> v.id
       and not (s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin))
       and not exists (select 1 from staff_notifications x where x.staff_id = s.id and x.kind = 'mateyou_link_reminder' and x.created_at > now() - interval '12 hours');
  get diagnostics n = row_count;
  return n;
end; $function$;

-- ── 10. 관리자 함수: 사람 ──
CREATE OR REPLACE FUNCTION public.admin_reset_pin(p_admin_id bigint, p_pin text, p_target_id bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; t staff; r bigint; np text;
begin
  v := _need_person(p_admin_id, p_pin, p_target_id);
  if p_target_id = p_admin_id then raise exception '본인 PIN은 초기화할 수 없어요'; end if;
  select * into t from staff where id = p_target_id for update;
  if t.id is null then raise exception '직원을 찾을 수 없습니다'; end if;
  loop
    r := ('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint;
    exit when r < 4294000000;
  end loop;
  np := lpad((r % 1000000)::text, 6, '0');
  update staff set pin = np, pin_temp = true, failed_attempts = 0, locked = false
   where id = p_target_id;
  delete from staff_sessions where staff_id = p_target_id;
  return np;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_instagram(p_admin_id bigint, p_pin text, p_target_id bigint, p_insta text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_person(p_admin_id, p_pin, p_target_id);
  update staff set instagram = nullif(trim(p_insta), '') where id = p_target_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_unlock_staff(p_admin_id bigint, p_pin text, p_target_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_person(p_admin_id, p_pin, p_target_id);
  update staff set locked = false, failed_attempts = 0 where id = p_target_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_pin(p_admin_id bigint, p_pin text, p_target_id bigint, p_new_pin text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; np text;
begin
  v := _need_person(p_admin_id, p_pin, p_target_id);
  np := nullif(trim(p_new_pin), '');
  if np is not null and np !~ '^\d{6}$' then raise exception 'PIN은 6자리 숫자로 입력하세요'; end if;
  update staff set pin = np, pin_temp = (np is not null and p_target_id <> v.id) where id = p_target_id;
  delete from staff_sessions where staff_id = p_target_id and token_hash <> _token_hash(p_pin);
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_rename_staff(p_admin_id bigint, p_pin text, p_target_id bigint, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _need_person(p_admin_id, p_pin, p_target_id);
  if nullif(trim(p_name),'') is null then raise exception '이름을 입력하세요'; end if;
  if exists (select 1 from staff where name = trim(p_name) and id <> p_target_id) then raise exception '쓸 수 없는 이름이에요'; end if;
  update staff set name = trim(p_name) where id = p_target_id;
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
  delete from staff where id = p_target_id;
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
  update staff set pin = np, failed_attempts = 0, locked = false, pin_temp = true where pin is null;
  get diagnostics n = row_count;
  return n;
end; $function$;

drop function if exists public.admin_set_role(bigint, text, bigint, boolean);
create or replace function public.admin_set_role(p_admin_id bigint, p_pin text, p_target_id bigint, p_is_admin boolean)
returns text
language plpgsql security definer set search_path to 'public' as $function$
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
  return null;   -- 역할이 바뀌어도 PIN 과 로그인은 그대로예요 (대표님 2026-12-31)
end; $function$;

drop function if exists public.admin_add_staff(bigint, text, text, text, boolean);
create or replace function public.admin_add_staff(p_admin_id bigint, p_pin text, p_name text, p_new_pin text, p_is_admin boolean default false, p_team bigint default null)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; np text := nullif(trim(p_new_pin), ''); t bigint; nid bigint;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  if coalesce(p_is_admin, false) and not v.is_admin then raise exception '종합 관리자에게 문의해 주세요'; end if;
  if nullif(btrim(p_name), '') is null then raise exception '이름을 입력하세요'; end if;
  if np is not null and np !~ '^\d{6}$' then raise exception 'PIN은 6자리 숫자로 입력하세요'; end if;
  if exists (select 1 from staff where name = btrim(p_name)) then raise exception '쓸 수 없는 이름이에요'; end if;
  insert into staff(name, pin, is_admin, pin_temp) values (btrim(p_name), np, coalesce(p_is_admin, false), np is not null) returning id into nid;
  insert into team_members(team_id, staff_id, added_by) values (t, nid, v.id);
end; $function$;
drop function if exists public.admin_staff_directory(bigint, text);
create or replace function public.admin_staff_directory(p_admin_id bigint, p_pin text)
returns table(id bigint, name text, is_admin boolean, has_pin boolean, locked boolean, pin_temp boolean, mateyou boolean, teams jsonb)
language plpgsql security definer set search_path to 'public' as $function$
#variable_conflict use_column
declare v staff;
begin
  v := _need_admin(p_admin_id, p_pin);
  -- teams 에는 내가 관리하는 팀만 적어요. 다른 팀에도 있는지는 종합 관리자만 봐요
  return query select s.id, s.name, s.is_admin, (s.pin is not null), coalesce(s.locked, false), coalesce(s.pin_temp, false),
                      (s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin)), x.t
                 from staff s
                 left join lateral (select coalesce(jsonb_agg(jsonb_build_object('id', m.team_id, 'role', m.role) order by m.team_id), '[]'::jsonb) t, count(*) c
                   from team_members m where m.staff_id = s.id
                    and (v.is_admin or exists (select 1 from team_members a where a.team_id = m.team_id and a.staff_id = v.id and a.role = 'admin'))) x on true
                where v.is_admin or x.c > 0
                order by s.name;
end; $function$;

-- ── 11. 팀 ──
-- 스스로 가입해 팀을 기다리는 사람: 이름만
create or replace function public.admin_waiting(p_admin_id bigint, p_pin text)
returns table(id bigint, name text)
language plpgsql security definer set search_path to 'public' as $function$
#variable_conflict use_column
begin
  perform _need_admin(p_admin_id, p_pin);
  return query select s.id, s.name from staff s where s.waiting and not exists (select 1 from team_members m where m.staff_id = s.id) order by s.name;
end; $function$;
-- 같은 날 이 팀 밖의 근무가 있는 사람. 어디인지는 주지 않아요
create or replace function public.admin_busy(p_admin_id bigint, p_pin text, p_team bigint, p_from date, p_to date)
returns table(staff_id bigint, work_date date)
language plpgsql security definer set search_path to 'public' as $function$
#variable_conflict use_column
declare v staff; t bigint;
begin
  v := _need_admin(p_admin_id, p_pin); t := _admin_team(v, p_team);
  if p_to - p_from > 62 then raise exception '기간이 너무 길어요'; end if;
  return query select distinct x.staff_id, x.work_date
    from (select sh.staff_id, sh.work_date, sh.workplace from shifts sh union all select n.staff_id, n.work_date, n.workplace from night_members n) x
    join stores s on s.name = x.workplace and s.team_id <> t
    join team_members m on m.team_id = t and m.staff_id = x.staff_id
   where x.work_date between p_from and p_to;
end; $function$;
-- 로그인 수단을 새로: 모든 기기에서 로그아웃, 그 기기로 가던 푸시 끊기, 메이트유 연결 끊기, 새 임시 PIN.
-- 예전 팀 관리자는 그 사람의 PIN 을 만들 수 있었고, 그 PIN 으로 들어가 자기 메이트유를 붙여 둘 수도 있어요. 둘 다 버려야 새로 얻는 권한이 새지 않아요
-- 지금은 아무도 부르지 않아요 (대표님 2026-12-31: 팀이나 역할이 바뀌어도 PIN 은 그대로). 운영 DB 와 같게 남겨 둔 것이라 다시 쓰지 마세요
create or replace function public._fresh_login(p_target bigint) returns text
language plpgsql security definer set search_path to 'public' as $function$
declare np text := lpad((('x' || encode(extensions.gen_random_bytes(6), 'hex'))::bit(48)::bigint % 1000000)::text, 6, '0');
begin
  delete from staff_sessions where staff_id = p_target;
  delete from push_subscriptions where staff_id = p_target;
  update staff set pin = np, pin_temp = true, failed_attempts = 0, locked = false,
    mateyou_member_id = null, mateyou_pin_tag = null, mateyou_pp = null, mateyou_name = null, mateyou_avatar = null where id = p_target;
  return np;
end; $function$;
-- 팀에 넣기 · 빼기 · 팀 관리자 정하기. 로그인은 건드리지 않아요. 돌려주는 값은 늘 null (옛 화면이 PIN 창을 띄우지 않게)
create or replace function public.admin_set_member(p_admin_id bigint, p_pin text, p_team bigint, p_target_id bigint, p_role text)
returns text
language plpgsql security definer set search_path to 'public' as $function$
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
    return null;
  end if;
  insert into team_members(team_id, staff_id, role, added_by) values (t, p_target_id, p_role, v.id)
    on conflict (team_id, staff_id) do update set role = excluded.role;
  update staff set waiting = false where id = p_target_id and waiting;
  -- 팀에 들어가거나 역할이 바뀌어도 PIN, 로그인, 메이트유 연결은 그대로예요 (대표님 2026-12-31). 두 팀 직원의 PIN 은 종합 관리자만 바꿔요
  return np;
end; $function$;
create or replace function public.admin_teams(p_admin_id bigint, p_pin text)
returns table(id bigint, name text, is_home boolean, slug text, title text, og_text text, og_image text, icon_url text, on_home boolean, members bigint, admins bigint, stores text[])
language plpgsql security definer set search_path to 'public' as $function$
#variable_conflict use_column
begin
  perform _need_super(p_admin_id, p_pin);
  return query select t.id, t.name, t.is_home, t.slug, t.title, t.og_text, t.og_image, t.icon_url, t.on_home,
    (select count(*) from team_members m where m.team_id = t.id), (select count(*) from team_members m where m.team_id = t.id and m.role = 'admin'),
    array(select s.name from stores s where s.team_id = t.id order by s.sort)
    from teams t order by t.is_home desc, t.id;
end; $function$;
create or replace function public.admin_update_team(p_admin_id bigint, p_pin text, p_team bigint, p_patch jsonb)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t teams; sl text := nullif(lower(btrim(p_patch->>'slug')), '');
begin
  v := _need_super(p_admin_id, p_pin);
  select * into t from teams where id = p_team for update;
  if t.id is null then raise exception '팀을 찾을 수 없습니다'; end if;
  if p_patch ? 'slug' and t.is_home then raise exception '본점팀 주소는 바꿀 수 없어요'; end if;
  if p_patch ? 'slug' and sl is null and exists (select 1 from stores where team_id = t.id and not hidden) then raise exception '매장을 가린 뒤에 주소를 지울 수 있어요'; end if;
  begin
    update teams set
        name     = case when p_patch ? 'name' then btrim(p_patch->>'name') else name end,
        slug     = case when p_patch ? 'slug' then sl else slug end,
        title    = case when p_patch ? 'title' then nullif(btrim(p_patch->>'title'), '') else title end,
        og_text  = case when p_patch ? 'og_text' then nullif(btrim(p_patch->>'og_text'), '') else og_text end,
        og_image = case when p_patch ? 'og_image' then nullif(btrim(p_patch->>'og_image'), '') else og_image end,
        icon_url = case when p_patch ? 'icon_url' then nullif(btrim(p_patch->>'icon_url'), '') else icon_url end,
        on_home  = case when p_patch ? 'on_home' then not is_home and coalesce((p_patch->>'on_home')::boolean, false) else on_home end
      where id = t.id;
  exception when unique_violation then raise exception '이미 쓰는 이름이나 주소예요';
    when check_violation or not_null_violation then raise exception '쓸 수 없는 글자가 있어요'; end;
end; $function$;
-- 근무나 제출이 있는 매장은 팀을 못 바꿔요. 이름과 답이 다른 팀으로 넘어가요
create or replace function public.admin_set_store_team(p_admin_id bigint, p_pin text, p_name text, p_team bigint)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; cur bigint;
begin
  v := _need_super(p_admin_id, p_pin);
  select team_id into cur from stores where name = p_name for update;
  if cur is null then raise exception '매장을 찾을 수 없습니다'; end if;
  if not exists (select 1 from teams where id = p_team) then raise exception '팀을 찾을 수 없습니다'; end if;
  if cur = p_team then return; end if;
  if exists (select 1 from shifts where workplace = p_name) or exists (select 1 from night_members where workplace = p_name)
     or exists (select 1 from closure_shift_backup where workplace = p_name) or exists (select 1 from submission_night_q where workplace = p_name)
     or exists (select 1 from submission_answers where choice = p_name) then
    raise exception '근무나 제출이 있는 매장은 팀을 바꿀 수 없어요'; end if;
  update stores set team_id = p_team, hidden = true, updated_at = now(), updated_by = v.id where name = p_name;
end; $function$;

create or replace function public.admin_set_store_hidden(p_admin_id bigint, p_pin text, p_name text, p_hidden boolean)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t teams;
begin
  v := _need_admin(p_admin_id, p_pin);
  if not _can_store(v, p_name) then raise exception '매장을 찾을 수 없습니다'; end if;
  if p_hidden is null then raise exception '가릴지 보일지 골라 주세요'; end if;
  perform pg_advisory_xact_lock(hashtext('admin_set_store_hidden'));
  select x.* into t from stores s join teams x on x.id = s.team_id where s.name = p_name;
  if not p_hidden and not t.is_home and t.slug is null then raise exception '새 주소를 만든 뒤에 열 수 있어요'; end if;
  if p_hidden and t.is_home and not exists (select 1 from stores where team_id = t.id and not hidden and name <> p_name) then
    raise exception '보이는 매장이 하나는 있어야 해요'; end if;
  update stores set hidden = p_hidden, updated_at = now(), updated_by = v.id where name = p_name;
end; $function$;

create or replace function public.admin_update_store(p_admin_id bigint, p_pin text, p_name text, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v staff; f text := nullif(btrim(p_patch->>'floor'), ''); ig text := nullif(btrim(p_patch->>'instagram'), ''); c text := lower(p_patch->>'color');
  lg text := nullif(btrim(p_patch->>'logo_url'), '');
begin
  v := _need_admin(p_admin_id, p_pin);
  if not _can_store(v, p_name) then raise exception '매장을 찾을 수 없습니다'; end if;
  if char_length(f) > 6 then raise exception '층은 6자 이하로 적어 주세요'; end if;
  if char_length(ig) > 200 then raise exception '인스타그램 주소가 너무 길어요'; end if;
  if p_patch ? 'color' and (c is null or c !~ '^#[0-9a-f]{6}$') then raise exception '색을 골라 주세요'; end if;
  -- 로고는 우리 버킷 주소만 (supabase-v2-store-logo.sql 과 같게)
  if lg !~ '^https://izpotztbvjazfvcntqyh\.supabase\.co/storage/v1/object/public/avatars/[0-9]+-[0-9]+\.jpg$' then
    raise exception '로고 주소가 올바르지 않아요'; end if;
  update stores set
      floor     = case when p_patch ? 'floor' then f else floor end,
      instagram = case when p_patch ? 'instagram' then ig else instagram end,
      color     = case when p_patch ? 'color' then c else color end,
      night     = case when p_patch ? 'night' then coalesce((p_patch->>'night')::boolean, false) else night end,
      logo_url  = case when p_patch ? 'logo_url' then lg else logo_url end,
      updated_at = now(), updated_by = v.id
    where name = p_name;
  if not found then raise exception '매장을 찾을 수 없습니다'; end if;
end; $function$;

-- ── 12. 요일별 기본 인원 (supabase-v2-store-week.sql) 을 팀에 맞추기 ──
-- 셈(_rest_day, _day_plan)과 막기(_block_rest_day)는 그대로예요. 누가 읽고 고치나만 팀으로 바꿔요
-- 그 매장의 팀이 그 달을 공개했나
create or replace function public._store_month(p_wp text, p_date date) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select coalesce((select coalesce(tm.published, t.month_default_public and to_char(p_date, 'YYYY-MM') <= _open_until()) from stores s join teams t on t.id = s.team_id
    left join team_months tm on tm.team_id = s.team_id and tm.ym = to_char(p_date, 'YYYY-MM') where s.name = p_wp), false);
$function$;

create or replace view public.rest_day_view with (security_barrier = true) as
  select d.d::date as work_date, w.workplace
    from store_week w join _req_scope() g on g.name = w.workplace
    cross join generate_series((current_date - 400)::timestamp, (current_date + 400)::timestamp, interval '1 day') d(d)
    left join team_months tm on tm.team_id = g.team_id and tm.ym = to_char(d.d, 'YYYY-MM')
   where not w.open and w.dow = extract(isodow from d.d)
     and not exists (select 1 from store_day_plan p where p.work_date = d.d::date and p.workplace = w.workplace and p.open)
     and not ((g.adm or coalesce(tm.published, g.month_default_public and to_char(d.d, 'YYYY-MM') <= _open_until()))
              and (exists (select 1 from shifts x where x.work_date = d.d::date and x.workplace = w.workplace)
                or exists (select 1 from night_days n where n.work_date = d.d::date and n.workplace = w.workplace)
                or exists (select 1 from night_members m where m.work_date = d.d::date and m.workplace = w.workplace)));
create or replace view public.week_store_view with (security_barrier = true) as
  select g.name as workplace from _req_scope() g where exists (select 1 from store_week w where w.workplace = g.name);

-- 내 팀 매장만. 직원에게는 공개한 달만
create or replace function public.staff_day_plan(p_staff_id bigint, p_pin text, p_from date, p_to date)
returns table(work_date date, workplace text, day_need integer, night_need integer, day_base integer, night_base integer, auto_ids bigint[])
language plpgsql stable security definer set search_path to 'public' as $function$
#variable_conflict use_column
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception '로그인이 필요합니다'; end if;
  return query
    select p.work_date, p.workplace, p.day_need, p.night_need, p.day_base, p.night_base,
           coalesce((select array_agg(a.shift_id order by a.shift_id) from auto_slots a join shifts s on s.id = a.shift_id
                      where s.work_date = p.work_date and s.workplace = p.workplace), '{}')
      from _day_plan(p_from, p_to) p
     where _can_store(v, p.workplace) or (_sees_store(v, p.workplace) and _store_month(p.workplace, p.work_date))
     order by p.work_date, p.workplace;
end; $function$;

create or replace function public.apply_open_slot(p_staff_id bigint, p_pin text, p_date date, p_workplace text)
returns bigint
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; need int; have int; autos int; sid bigint;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  -- 남의 팀 매장, 없는 매장, 공개 전 달은 같은 오류
  if p_date is null or not (_can_store(v, p_workplace) or (_sees_store(v, p_workplace) and _store_month(p_workplace, p_date))) then
    raise exception '근무를 찾을 수 없습니다'; end if;
  if p_date < ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date then raise exception '지난 날이에요'; end if;
  -- 하루 휴무(admin_set_day_off)와 같은 잠금, 그다음 요일표 저장(admin_set_store_week)과 겹치지 않게 매장 줄. 아래에서 휴무인지는 잠근 뒤에 봐요
  perform pg_advisory_xact_lock(hashtext('admin_set_day_off:' || p_date || ':' || p_workplace));
  perform 1 from stores where name = p_workplace for key share;
  if exists (select 1 from closures where work_date = p_date and workplace = p_workplace) or _rest_day(p_date, p_workplace) then
    raise exception '휴무일이에요'; end if;
  if exists (select 1 from slot_applications a join shifts s on s.id = a.shift_id
              where s.work_date = p_date and s.workplace = p_workplace and a.applicant_id = v.id and a.status = 'open') then
    raise exception '이미 신청했어요'; end if;
  if exists (select 1 from shifts where work_date = p_date and workplace = p_workplace and staff_id = v.id) then
    raise exception '이미 이 날 근무가 있어요'; end if;
  select p.day_need into need from _day_plan(p_date, p_date) p where p.workplace = p_workplace;
  -- 한 사람이 두 줄이면 한 명 (화면의 A.store.day 와 같게)
  select count(distinct s.staff_id) + count(distinct s.guest_name) filter (where s.staff_id is null)
           + count(*) filter (where s.staff_id is null and s.guest_name is null and a.shift_id is null),
         count(*) filter (where s.staff_id is null and s.guest_name is null and a.shift_id is not null)
    into have, autos
    from shifts s left join auto_slots a on a.shift_id = s.id where s.work_date = p_date and s.workplace = p_workplace;
  if coalesce(need, 0) - have <= 0 then raise exception '남은 빈 자리가 없어요'; end if;
  select s.id into sid from shifts s join auto_slots a on a.shift_id = s.id
   where s.work_date = p_date and s.workplace = p_workplace and s.staff_id is null and s.guest_name is null
   order by (select count(*) from slot_applications x where x.shift_id = s.id and x.status = 'open'), s.id limit 1;
  if sid is null or (autos < need - have and exists (select 1 from slot_applications x where x.shift_id = sid and x.status = 'open')) then
    insert into shifts(work_date, workplace, start_time, end_time) values (p_date, p_workplace, '', '') returning id into sid;
    insert into auto_slots values (sid);
  end if;
  insert into slot_applications(shift_id, applicant_id) values (sid, v.id)
    on conflict (shift_id, applicant_id) do update set status = 'open';
  return sid;
end; $function$;

create or replace function public.admin_store_week(p_admin_id bigint, p_pin text, p_name text, p_closed integer[] default null)
returns json
language plpgsql stable security definer set search_path to 'public' as $function$
declare v staff; today date := ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date; off int[];
begin
  v := _need_admin(p_admin_id, p_pin);
  if not _can_store(v, p_name) then raise exception '매장을 찾을 수 없습니다'; end if;
  off := coalesce(p_closed, (select array_agg(w.dow::int) from store_week w where w.workplace = p_name and not w.open), '{}');
  return json_build_object(
    'days', (select json_agg(json_build_object('dow', g.n, 'open', coalesce(w.open, true), 'day', w.day_need, 'night', w.night_need) order by g.n)
               from generate_series(1, 7) g(n) left join store_week w on w.workplace = p_name and w.dow = g.n),
    'shifts', (select count(*) from shifts s where s.workplace = p_name and s.work_date >= today and extract(isodow from s.work_date) = any(off)
                 and (s.staff_id is not null or s.guest_name is not null)
                 and not exists (select 1 from store_day_plan p where p.work_date = s.work_date and p.workplace = p_name and p.open)),
    'nights', (select count(*) from night_members m where m.workplace = p_name and m.work_date >= today and extract(isodow from m.work_date) = any(off)
                 and (m.staff_id is not null or m.member_name is distinct from '부족')
                 and not exists (select 1 from store_day_plan p where p.work_date = m.work_date and p.workplace = p_name and p.open)),
    'hopes', (select count(*) from (select substr(a.qkey, 3)::date d from submission_answers a where a.choice = p_name and a.qkey ~ '^d:\d{4}-\d{2}-\d{2}$') x
               where x.d >= today and extract(isodow from x.d) = any(off)));
end; $function$;

create or replace function public.admin_set_store_week(p_admin_id bigint, p_pin text, p_name text, p_days jsonb)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff;
begin
  v := _need_admin(p_admin_id, p_pin);
  if not _can_store(v, p_name) then raise exception '매장을 찾을 수 없습니다'; end if;
  perform 1 from stores where name = p_name for update;
  if not found then raise exception '매장을 찾을 수 없습니다'; end if;
  if jsonb_typeof(p_days) is distinct from 'array' or (select count(distinct (e->>'dow')::int) from jsonb_array_elements(p_days) e where (e->>'dow')::int between 1 and 7) <> 7
     or jsonb_array_length(p_days) <> 7 then raise exception '요일을 다시 확인해 주세요'; end if;
  if not exists (select 1 from jsonb_array_elements(p_days) e where coalesce((e->>'open')::boolean, true)) then raise exception '여는 요일이 하나는 있어야 해요'; end if;
  if exists (select 1 from jsonb_array_elements(p_days) e where (e->>'day')::int not between 0 and 99 or (e->>'night')::int not between 0 and 99) then
    raise exception '인원은 0명부터 99명까지 적어 주세요'; end if;
  delete from store_week where workplace = p_name;
  insert into store_week(workplace, dow, open, day_need, night_need)
    select p_name, x.dow, x.open, case when x.open then x.day end, case when x.open then x.night end
      from (select (e->>'dow')::int dow, coalesce((e->>'open')::boolean, true) open, (e->>'day')::int as day, (e->>'night')::int as night from jsonb_array_elements(p_days) e) x
     where not x.open or x.day is not null or x.night is not null;
  perform _prune_auto_slots(p_name);
end; $function$;

create or replace function public.admin_set_day_plan(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_day integer, p_night integer)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if p_date is null then raise exception '근무지가 올바르지 않습니다'; end if;
  if p_day not between 0 and 99 or p_night not between 0 and 99 then raise exception '인원은 0명부터 99명까지 적어 주세요'; end if;
  perform pg_advisory_xact_lock(hashtext('admin_set_day_off:' || p_date || ':' || p_workplace));
  insert into store_day_plan(work_date, workplace, day_need, night_need) values (p_date, p_workplace, p_day, p_night)
    on conflict (work_date, workplace) do update set day_need = excluded.day_need, night_need = excluded.night_need;
  delete from store_day_plan where work_date = p_date and workplace = p_workplace and not open and day_need is null and night_need is null;
  perform _prune_auto_slots(p_workplace, p_date);
end; $function$;

-- ── 13. 정리와 권한 ──
drop view if exists public._hidden_only_staff;
drop function if exists public._req_admin();
drop function if exists public._req_staff();
drop function if exists public._store_hidden(text);
drop function if exists public._need_month(date);
do $do$
declare r record;
begin
  -- 뷰는 읽기만
  for r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' loop
    execute format('revoke all on public.%I from public, anon, authenticated', r.relname);
    execute format('grant select on public.%I to anon, authenticated', r.relname);
  end loop;
  -- 밑줄로 시작하는 함수는 안에서만. 뷰가 부르는 셋만 예외
  for r in select p.oid::regprocedure::text f, p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' loop
    if r.n in ('_req_scope', '_req_teams', '_open_until') then
      execute format('grant execute on function %s to anon, authenticated, service_role', r.f);
    elsif left(r.n, 1) = '_' then
      execute format('revoke all on function %s from public, anon, authenticated', r.f);
    end if;
  end loop;
  for r in select p.oid::regprocedure::text f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('my_submission','submit_shift','staff_directory','guest_team','admin_set_assignment','admin_set_published','admin_set_submit_open','admin_remind_submission','admin_remind_mateyou_link',
     'admin_add_staff','admin_staff_directory','admin_waiting','admin_busy','admin_set_member','admin_set_role','admin_teams','admin_update_team','admin_set_store_team','admin_set_store_hidden') loop
    execute format('revoke all on function %s from public', r.f);
    execute format('grant execute on function %s to anon, authenticated, service_role', r.f);
  end loop;
end $do$;
revoke all on function public.admin_import_shifts(bigint, text, text, jsonb, boolean) from public, anon, authenticated;   -- 새 화면이 쓰지 않고, 이름으로 모든 직원을 찾아요

notify pgrst, 'reload schema';
commit;
