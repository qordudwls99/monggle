-- v2 제출 단위를 팀마다 (2026-12-31 대표님: 시프트 제출을 2주 단위로, 가게마다 다르게)
-- 한 달 팀은 그대로예요: 새 표에 줄이 없고, 뷰와 함수의 답이 글자까지 같아요. 규칙 줄이 있는 팀만 N주로 받아요
--   기간은 날짜의 구간이에요. 낸 답(submission_answers)은 한 줄도 고치지 않아요: 답은 날짜(d:2027-01-28)로 묶여 있고 ym 은 늘 그 날짜의 달이라, 달을 넘는 2주는 두 달의 줄이 돼요
-- 표 셋
--   submit_rules    이날부터 이날까지 N주. 줄이 없는 날은 한 달. 단위를 바꾸면 앞 줄의 끝을 자르고 새 줄을 더해서, 지난 기간은 다시 나뉘지 않아요
--   submit_periods  손댄 기간만 줄이 생겨요 (누가 냈거나, 관리자가 마감 · 마감일 · 공개를 정했을 때). 나머지는 규칙으로 셈해요
--   submit_sends    누가 그 기간을 냈나. 답이 하나라도 있으면 낸 것으로 보던 달과 달라요: 달로 미리 낸 사람은 달을 넘는 기간의 앞쪽만 차 있어서요
-- 열림과 마감: 시작 N주 전에 저절로 열리고, 시작 due_before 일 전이 마감일이에요. 마감일이 지나도 받아요. 관리자가 마감하거나 공개하거나 기간이 시작하면 닫혀요. 예약 작업 없이 읽을 때 셈해요 (하루는 아침 6시에 바뀌어요)
-- 공개: 규칙이 있는 날짜는 그 기간을 공개해야 보여요 (정하지 않았으면 공개 전). 그 달이 공개된 달이어도요. 규칙이 없는 날짜는 예전처럼 달을 봐요
-- 단위를 바꾸는 순간 (admin_set_submit_rule, 종합 관리자)
--   이미 보이던 근무가 있는 기간은 공개로 적어요. 보이던 것과 안 보이던 것이 한 기간에 섞여 있으면 멈춰요
--   그 기간의 여는 날에 모두 답이 있는 사람만 낸 것으로 이어받아요. 일부만 고른 사람은 고른 날이 채워진 채 미제출이에요
--   달로 받던 것은 닫아요 (옛 화면이 한 달 치를 내지 않게)
-- 고치는 것 (지금 DB 의 정의에서 그 줄만)
--   뷰 7개(shift · closure · day_event · night · night_member · application · rest_day)와 _store_month, staff_day_shorts: 위의 공개 셈
--   submit_shift, admin_set_submit_open, admin_set_submit_until, admin_set_published: N주인 달을 달로 다루려 하면 멈춰요 (열어 둔 옛 화면)
--   admin_merge_staff: 낸 기록도 옮겨요
-- 그대로인 것: 근무, 낸 답, PIN, 로그인, 메이트유 연결, 알림 구독, 역할, 팀, 쉬는 중
-- 색인: 표마다 기본 키, 하루가 두 기간에 들지 않게 하는 겹침 막기, 계정 지우기용 submit_sends(staff_id). submission_answers 는 있던 (team_id, staff_id, qkey) 를 써요
-- 먼저: supabase-v2-submits.sql. 순서: notify → 이 파일 → 화면 → 팀 설정에서 단위 고르기. 한 트랜잭션이고 여러 번 돌려도 같아요
-- 급히 한 달로: select _submit_rule_clear(<팀 번호>); 되돌리기: 화면 먼저, 그다음 supabase-v2-periods-rollback.sql
begin;
set local lock_timeout = '5s';
do $do$ begin
  if to_regprocedure('public._unasked()') is null then raise exception 'supabase-v2-submits.sql 을 먼저 넣어 주세요'; end if;
end $do$;

-- ── 1. 표 ──
create table if not exists public.submit_rules (
  team_id    bigint not null references public.teams(id) on delete cascade,
  starts     date not null,
  ends       date not null default 'infinity',
  weeks      smallint not null check (weeks between 1 and 4),
  due_before smallint not null default 7,
  updated_at timestamptz not null default now(),
  updated_by bigint,
  primary key (team_id, starts),
  check (ends >= starts), check (due_before between 0 and weeks * 7),
  constraint submit_rules_no_overlap exclude using gist (int8range(team_id, team_id, '[]') with =, daterange(starts, ends, '[]') with &&)
);
create table if not exists public.submit_periods (
  team_id      bigint not null references public.teams(id) on delete cascade,
  starts       date not null,
  ends         date not null check (ends >= starts),
  submit_open  boolean,                                                        -- 비면 규칙대로
  submit_until date,                                                           -- 비면 규칙대로
  published    boolean not null default false,
  updated_at   timestamptz not null default now(),
  primary key (team_id, starts),
  constraint submit_periods_no_overlap exclude using gist (int8range(team_id, team_id, '[]') with =, daterange(starts, ends, '[]') with &&)
);
create table if not exists public.submit_sends (
  team_id  bigint not null,
  starts   date not null,
  staff_id bigint not null references public.staff(id) on delete cascade,
  sent_at  timestamptz not null default now(),
  primary key (team_id, starts, staff_id),
  foreign key (team_id, starts) references public.submit_periods(team_id, starts) on delete cascade
);
create index if not exists submit_sends_staff_idx on public.submit_sends (staff_id);
do $do$ declare t text; begin
  foreach t in array array['submit_rules','submit_periods','submit_sends'] loop
    execute format('alter table public.%I enable row level security', t); execute format('revoke all on table public.%I from public, anon, authenticated', t); end loop;
end $do$;

-- ── 2. 셈 ──
create or replace function public._biz_today() returns date language sql stable security definer set search_path to 'public' as $function$
  select ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date;
$function$;
create or replace function public._period_label(p_from date, p_to date) returns text language sql stable security definer set search_path to 'public' as $function$
  select _md_label(p_from) || ' ~ ' || _md_label(p_to);
$function$;
-- 팀의 기간. 오늘부터 14주 뒤까지, 더 멀리 보려면 p_until
create or replace function public._periods(p_team bigint, p_until date default null)
returns table(starts date, ends date, opens date, due date, is_open boolean, published boolean)
language sql stable security definer rows 30 set search_path to 'public' as $function$
  with d as (select _biz_today() as today, greatest(_biz_today() + 98, p_until) as far),
  g as (select s::date as s, least(s::date + r.weeks * 7 - 1, r.ends) as e, r.weeks, r.due_before
          from d, submit_rules r cross join generate_series(r.starts::timestamp, least(r.ends, d.far)::timestamp, make_interval(days => r.weeks * 7)) s where r.team_id = p_team and r.starts <= d.far)
  select g.s, g.e, g.s - g.weeks * 7, coalesce(p.submit_until, g.s - g.due_before),
         case when p.submit_open is not null then p.submit_open and d.today <= g.e else d.today >= g.s - g.weeks * 7 and d.today < g.s end, coalesce(p.published, false)
    from g cross join d left join submit_periods p on p.team_id = p_team and p.starts = g.s;
$function$;
-- 그 달에 N주인 날이 하루라도 있나 (p_every 면 모든 날이)
create or replace function public._weekly(p_team bigint, p_ym text, p_every boolean) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select coalesce((select sum(least(r.ends, m.b) - greatest(r.starts, m.a) + 1) from submit_rules r where r.team_id = p_team and r.starts <= m.b and r.ends >= m.a), 0) >= case when p_every then m.b - m.a + 1 else 1 end
    from (select (p_ym || '-01')::date as a, ((p_ym || '-01')::date + interval '1 month -1 day')::date as b) m;
$function$;
-- 규칙이 있는 날짜면 그 기간의 공개, 없으면 null (달을 보세요)
create or replace function public._period_shown(p_team bigint, p_date date) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select coalesce((select p.published from submit_periods p where p.team_id = p_team and p_date between p.starts and p.ends), false)
    from submit_rules r where r.team_id = p_team and p_date between r.starts and r.ends;
$function$;

-- ── 3. 뷰 ── 손님에게는 구간과 공개 여부만
-- 뷰 안의 함수는 읽는 사람의 권한으로 불려요. _periods 는 밖에서 못 부르니, 내 팀 것만 돌려주는 이 함수를 거쳐요
create or replace function public._req_periods()
returns table(team_id bigint, starts date, ends date, published boolean, opens date, due date, submit_open boolean, my_sent_at timestamptz)
language sql stable security definer rows 30 set search_path to 'public' as $function$
  select g.team_id, x.starts, x.ends, x.published, case when g.signed then x.opens end, case when g.signed then x.due end, g.signed and x.is_open,
         (select s.sent_at from submit_sends s where s.team_id = g.team_id and s.starts = x.starts and s.staff_id = g.staff_id)
    from _req_teams() g cross join lateral _periods(g.team_id) x;
$function$;
create or replace view public.submit_period_view with (security_barrier = true) as
  select x.team_id, x.starts, x.ends, x.published, x.opens, x.due, x.submit_open, x.my_sent_at from _req_periods() x join _req_teams() g on g.team_id = x.team_id;
create or replace view public.submit_send_view with (security_barrier = true) as
  select s.team_id, s.starts, s.staff_id, s.sent_at from submit_sends s join _req_teams() g on g.team_id = s.team_id
    join team_members m on m.team_id = s.team_id and m.staff_id = s.staff_id where g.adm;
create or replace view public.submit_rule_view with (security_barrier = true) as
  select r.team_id, r.starts, nullif(r.ends, 'infinity') as ends, r.weeks, r.due_before from submit_rules r join _req_teams() g on g.team_id = r.team_id where g.adm;
revoke all on public.submit_period_view, public.submit_send_view, public.submit_rule_view from public, anon, authenticated;
grant select on public.submit_period_view, public.submit_send_view, public.submit_rule_view to anon, authenticated;

-- ── 4. 내기 ── 그 기간의 답만 지우고 다시 넣어요. 답이 하나는 있어야 하고 (야간만이어도 돼요), 같은 날짜가 두 번 오면 뒤의 것
create or replace function public.submit_period(p_staff_id bigint, p_pin text, p_team bigint, p_starts date, p_answers jsonb)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; e date; n int; nq bigint[];
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  t := _my_team(v, p_team);
  perform 1 from teams where id = t for share;                                  -- 단위를 바꾸는 중이면 기다려요
  select x.ends into e from _periods(t) x where x.starts = p_starts;
  if e is null then raise exception '지금은 제출 기간이 아니에요'; end if;
  insert into submit_periods(team_id, starts, ends) values (t, p_starts, e) on conflict (team_id, starts) do nothing;
  perform 1 from submit_periods where team_id = t and starts = p_starts for share;   -- 마감하는 중이면 기다려요
  if not exists (select 1 from _periods(t) x where x.starts = p_starts and x.is_open) then raise exception '지금은 제출 기간이 아니에요'; end if;
  nq := array(select q.id from submission_night_q q join stores s on s.name = q.workplace where s.team_id = t and q.work_date between p_starts and e);
  -- 기간 밖 날짜, 다른 팀 매장, 없는 이름은 같은 오류
  if jsonb_typeof(p_answers) is distinct from 'array' then raise exception '화면을 새로고침한 뒤 다시 제출해 주세요'; end if;
  if exists (select 1 from jsonb_array_elements(p_answers) a where not coalesce(case
        when a->>'qkey' ~ '^d:\d{4}-\d{2}-\d{2}$' then a->>'qkey' in (select 'd:' || d::date from generate_series(p_starts::timestamp, e::timestamp, interval '1 day') d)
          and (coalesce(a->>'choice', '') in ('', '상관없음', '출근불가능') or exists (select 1 from stores s where s.name = a->>'choice' and s.team_id = t))
        when a->>'qkey' ~ '^n:\d+$' then coalesce(a->>'choice', '') in ('', '가능', '불가능') end, false)) then raise exception '화면을 새로고침한 뒤 다시 제출해 주세요'; end if;
  insert into submit_sends(team_id, starts, staff_id) values (t, p_starts, v.id) on conflict (team_id, starts, staff_id) do update set sent_at = now();   -- 같은 사람이 두 기기에서 내면 여기서 차례로
  delete from submission_answers a where a.team_id = t and a.staff_id = v.id
    and a.qkey = any (array(select 'd:' || d::date from generate_series(p_starts::timestamp, e::timestamp, interval '1 day') d) || array(select 'n:' || x from unnest(nq) x));
  insert into submission_answers(team_id, staff_id, ym, qkey, choice)
    select t, v.id, case when k like 'd:%' then substr(k, 3, 7) else (select q.ym from submission_night_q q where 'n:' || q.id = k) end, k, c
      from (select distinct on (a.e->>'qkey') a.e->>'qkey' as k, a.e->>'choice' as c from jsonb_array_elements(p_answers) with ordinality a(e, i) order by a.e->>'qkey', a.i desc) z
     where coalesce(c, '') <> '' and (k like 'd:%' or k = any (array(select 'n:' || x from unnest(nq) x)));   -- 그 사이 지운 야간 문항은 빼요
  get diagnostics n = row_count;
  if n = 0 then raise exception '날짜를 골라 주세요'; end if;
  return n;
end; $function$;

-- ── 5. 관리 ── 받기 · 마감일 · 공개. 보낸 칸만 고쳐요
-- p_set: {"open": true|false} · {"until": "2027-01-08"|null} · {"published": true|false}. 다른 이름이 있으면 멈춰요
create or replace function public.admin_set_period(p_admin_id bigint, p_pin text, p_team bigint, p_starts date, p_set jsonb)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; x record; was boolean; at_ jsonb;
begin
  v := _need_admin(p_admin_id, p_pin);
  if p_team is null then raise exception '팀을 골라 주세요'; end if;
  t := _admin_team(v, p_team);
  if jsonb_typeof(p_set) is distinct from 'object' or p_set = '{}' or p_set - array['open', 'until', 'published'] <> '{}'
     or (p_set ? 'open' and jsonb_typeof(p_set->'open') <> 'boolean') or (p_set ? 'published' and jsonb_typeof(p_set->'published') <> 'boolean')
     or (p_set ? 'until' and coalesce(p_set->>'until', '2000-01-01') !~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$') then raise exception '화면을 새로고침해 주세요'; end if;
  perform 1 from teams where id = t for share;
  select * into x from _periods(t) p where p.starts = p_starts;
  if x.starts is null then raise exception '기간을 찾을 수 없습니다'; end if;
  insert into submit_periods(team_id, starts, ends) values (t, p_starts, x.ends) on conflict (team_id, starts) do nothing;
  select published into was from submit_periods where team_id = t and starts = p_starts for update;
  at_ := jsonb_build_object('from', p_starts, 'to', x.ends);
  if p_set ? 'until' then
    if (p_set->>'until')::date not between x.opens and x.ends then raise exception '마감일을 다시 확인해 주세요'; end if;
    update submit_periods set submit_until = (p_set->>'until')::date, updated_at = now() where team_id = t and starts = p_starts;
    perform _log(v, t, 'submit_until', at_ || jsonb_build_object('d', (p_set->>'until')::date));
  end if;
  if p_set ? 'open' then
    update submit_periods set submit_open = (p_set->>'open')::boolean, updated_at = now() where team_id = t and starts = p_starts;
    perform _log(v, t, case when (p_set->>'open')::boolean then 'submit_on' else 'submit_off' end, at_);
  end if;
  if p_set ? 'published' then
    update submit_periods set published = (p_set->>'published')::boolean, submit_open = case when (p_set->>'published')::boolean and not p_set ? 'open' then false else submit_open end, updated_at = now()
     where team_id = t and starts = p_starts;                                     -- 공개하면 받기도 끝나요. 다시 받을 수 있어요
    if (p_set->>'published')::boolean and not was then
      perform _add_notifications(array(select m.staff_id from team_members m where m.team_id = t and m.staff_id <> v.id),
        'schedule_published', '스케줄 공개', _period_label(p_starts, x.ends) || ' 스케줄이 공개됐어요', jsonb_build_object('tab', 'schedule', 'date', p_starts, 'team', t, 'from', p_starts));
    end if;
    perform _log(v, t, case when (p_set->>'published')::boolean then 'publish' else 'unpublish' end, at_);
  end if;
end; $function$;

-- 받는 사람은 화면의 미제출과 같아요 (admin_remind_submission 과 같은 규칙, 낸 사람만 submit_sends 로)
create or replace function public.admin_remind_period(p_admin_id bigint, p_pin text, p_team bigint, p_starts date)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; n int; e date;
begin
  v := _need_admin(p_admin_id, p_pin);
  if p_team is null then raise exception '팀을 골라 주세요'; end if;
  t := _admin_team(v, p_team);
  select x.ends into e from _periods(t) x where x.starts = p_starts and x.is_open;
  if e is null then raise exception '지금은 제출 기간이 아니에요'; end if;
  insert into staff_notifications(staff_id, kind, title, body, link)
    select m.staff_id, 'submission_reminder', '시프트 제출 알림', _period_label(p_starts, e) || ' 시프트를 아직 제출하지 않았어요', jsonb_build_object('tab', 'submit', 'team', t, 'from', p_starts)
      from team_members m where m.team_id = t and m.submits and not exists (select 1 from _unasked() u where u.team_id = m.team_id and u.staff_id = m.staff_id)
       and not exists (select 1 from submit_sends s where s.team_id = t and s.starts = p_starts and s.staff_id = m.staff_id);
  get diagnostics n = row_count;
  perform _log(v, t, 'remind', jsonb_build_object('from', p_starts, 'to', e, 'c', n));
  return n;
end; $function$;

-- ── 6. 단위 바꾸기 ──
-- 달의 공개 · 받기 적기. 본점팀은 옛 화면이 읽는 schedule_status 에도. null 은 그대로 둬요
create or replace function public._month_put(p_team bigint, p_ym text, p_pub boolean, p_open boolean) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare r team_months;
begin
  insert into team_months(team_id, ym, published, submit_open, updated_at)
    select p_team, p_ym, coalesce(p_pub, x.month_default_public and p_ym <= _open_until()), coalesce(p_open, false), now() from teams x where x.id = p_team
    on conflict (team_id, ym) do update set published = coalesce(p_pub, team_months.published), submit_open = coalesce(p_open, team_months.submit_open), updated_at = now() returning * into r;
  if (select is_home from teams where id = p_team) then
    insert into schedule_status(ym, published, submit_open, updated_at) values (p_ym, r.published, r.submit_open, now())
      on conflict (ym) do update set published = excluded.published, submit_open = excluded.submit_open, updated_at = now(); end if;
end; $function$;
-- 앞으로의 근무와 야간 한 줄씩, 지금 직원에게 보이는지. 신청하면서 저절로 생긴 빈 줄(auto_slots)은 관리자가 짠 근무가 아니라 빼요
create or replace function public._shown_days(p_team bigint, p_from date) returns table(d date, shown boolean)
language sql stable security definer set search_path to 'public' as $function$
  select z.d, _store_month(z.wp, z.d) from (select x.work_date as d, x.workplace as wp from shifts x where x.staff_id is not null or x.guest_name is not null or not exists (select 1 from auto_slots a where a.shift_id = x.id) union select x.work_date, x.workplace from night_members x) z
    join stores s on s.name = z.wp where s.team_id = p_team and z.d >= p_from;
$function$;

-- p_weeks 가 null 이면 그날부터 한 달. 이미 손댄 기간 뒤부터만 바꿔요. 같은 첫날 · 같은 단위면 마감만 고쳐요
create or replace function public.admin_set_submit_rule(p_admin_id bigint, p_pin text, p_team bigint, p_starts date, p_weeks integer, p_due_before integer default 7)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; r record; last_ date; today date := _biz_today(); ym0 text := to_char(p_starts, 'YYYY-MM'); shown date[]; hid date[]; far date;
begin
  v := _need_super(p_admin_id, p_pin);
  perform 1 from teams where id = p_team for no key update; if not found then raise exception '팀을 찾을 수 없습니다'; end if;   -- 내는 중인 사람을 기다려요
  if p_starts is null then raise exception '첫날을 골라 주세요'; end if;
  if p_weeks is not null and (p_weeks not between 1 and 4 or coalesce(p_due_before, -1) not between 0 and p_weeks * 7) then raise exception '마감을 다시 확인해 주세요'; end if;
  update submit_rules set due_before = p_due_before, updated_at = now(), updated_by = v.id where team_id = p_team and starts = p_starts and weeks = p_weeks and ends = 'infinity';
  if found then perform _log(v, p_team, 'submit_rule', jsonb_build_object('d', p_starts, 'c', p_weeks, 'b', p_due_before)); return; end if;
  if p_starts < today then raise exception '오늘부터 고를 수 있어요'; end if;
  select max(p.ends) into last_ from submit_periods p join submit_rules u on u.team_id = p.team_id and p.starts between u.starts and u.ends where p.team_id = p_team;
  if p_starts <= last_ then raise exception '%부터 바꿀 수 있어요', _md_label(last_ + 1); end if;
  -- 아직 아무도 손대지 않은 같은 단위의 첫날을 뒤로 미루는 것은 고치는 것이에요. 앞 규칙이 짧은 토막으로 남지 않게
  delete from submit_rules u where u.team_id = p_team and u.weeks = p_weeks and u.starts between today and p_starts and not exists (select 1 from submit_periods p where p.team_id = p_team and p.starts between u.starts and u.ends);
  if p_weeks is null then
    if extract(day from p_starts) <> 1 then raise exception '한 달은 1일부터 시작해요'; end if;
    if not exists (select 1 from submit_rules where team_id = p_team and ends >= p_starts) then raise exception '이미 한 달이에요'; end if;
  elsif extract(day from p_starts) <> 1 and exists (select 1 from generate_series(date_trunc('month', p_starts), p_starts::timestamp - interval '1 day', interval '1 day') d
          where not exists (select 1 from submit_rules u where u.team_id = p_team and d::date between u.starts and u.ends))
     and not coalesce((select m.published from team_months m where m.team_id = p_team and m.ym = ym0), (select x.month_default_public and ym0 <= _open_until() from teams x where x.id = p_team)) then
    raise exception '%부터 시작해 주세요', _md_label(date_trunc('month', p_starts)::date);   -- 그 달 앞쪽의 날을 아무도 받지 않게 돼요
  end if;
  select array_agg(z.d) filter (where z.shown), array_agg(z.d) filter (where not z.shown), max(z.d) into shown, hid, far from _shown_days(p_team, p_starts) z;   -- 바꾸기 전에 보이던 것
  delete from submit_rules where team_id = p_team and starts >= p_starts;
  update submit_rules set ends = p_starts - 1, updated_at = now(), updated_by = v.id where team_id = p_team and ends >= p_starts;
  if p_weeks is null then
    -- 안 보이던 근무가 달을 따라 갑자기 보이지 않게
    for r in select distinct to_char(d, 'YYYY-MM') as ym from unnest(hid) d loop perform _month_put(p_team, r.ym, false, null); end loop;
  else
    insert into submit_rules(team_id, starts, weeks, due_before, updated_by) values (p_team, p_starts, p_weeks, p_due_before, v.id);
    delete from submit_periods p where p.team_id = p_team and p.starts >= p_starts and not exists (select 1 from _periods(p_team, greatest(far, p.ends)) x where x.starts = p.starts and x.ends = p.ends);   -- 예전 규칙의 남은 줄
    update submit_periods set published = false, updated_at = now() where team_id = p_team and starts >= p_starts and published;   -- 급히 되돌리기 전의 공개가 살아나지 않게. 지금 보이는 것만 아래에서 다시 공개로
    for r in select x.starts, x.ends from _periods(p_team, far) x where x.starts >= p_starts and exists (select 1 from unnest(shown) d where d between x.starts and x.ends) loop
      if exists (select 1 from unnest(hid) d where d between r.starts and r.ends) then raise exception '%에 공개한 근무와 공개 전 근무가 섞여 있어요', _period_label(r.starts, r.ends); end if;
      insert into submit_periods(team_id, starts, ends, published) values (p_team, r.starts, r.ends, true) on conflict (team_id, starts) do update set published = true;
    end loop;
    -- 여는 날에 모두 답이 있는 사람만 낸 것으로
    for r in select x.starts, x.ends, array(select 'd:' || d::date from generate_series(x.starts::timestamp, x.ends::timestamp, interval '1 day') d
                 where exists (select 1 from stores s where s.team_id = p_team and not _rest_day(d::date, s.name))) as ks from _periods(p_team) x where x.starts >= p_starts loop
      if cardinality(r.ks) = 0 or not exists (select 1 from submission_answers a where a.team_id = p_team and a.qkey = any (r.ks) group by a.staff_id having count(*) = cardinality(r.ks)) then continue; end if;
      insert into submit_periods(team_id, starts, ends) values (p_team, r.starts, r.ends) on conflict (team_id, starts) do nothing;
      insert into submit_sends(team_id, starts, staff_id, sent_at) select p_team, r.starts, a.staff_id, max(a.updated_at) from submission_answers a
        where a.team_id = p_team and a.qkey = any (r.ks) group by a.staff_id having count(*) = cardinality(r.ks) on conflict do nothing;
    end loop;
    -- 달로 받던 것 닫기: 첫날의 달부터 모두, 지난달도. 첫 기간을 곧 받으면 이번 달까지
    for r in select m.ym from team_months m where m.team_id = p_team and m.submit_open and (m.ym >= ym0 or m.ym < to_char(today, 'YYYY-MM') or p_starts - today <= p_weeks * 7 + 7) loop perform _month_put(p_team, r.ym, null, false); end loop;
  end if;
  perform _log(v, p_team, 'submit_rule', jsonb_build_object('d', p_starts, 'c', coalesce(p_weeks, 0), 'b', case when p_weeks is not null then p_due_before end));
end; $function$;

-- 급히 한 달로 (SQL Editor 에서만). 답은 그대로이고, 직원에게 보이던 근무는 그대로 보이고 안 보이던 것은 그대로 안 보여요
-- 한 달에 둘이 섞이면 그 달은 공개 전이 돼요 (답의 "감춘 달"). 이번 달과 다음 달의 받기를 다시 열어요
create or replace function public._submit_rule_clear(p_team bigint) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare r record; today date := _biz_today(); a date; hid text[] := '{}';
begin
  perform 1 from teams where id = p_team for no key update;
  select min(starts) into a from submit_rules where team_id = p_team; if a is null then return '{}'; end if;
  for r in with z as materialized (select to_char(x.d, 'YYYY-MM') as ym, x.d, x.shown from _shown_days(p_team, date_trunc('month', a)::date) x)
      select z.ym, bool_and(z.shown) as pub, bool_or(z.shown) as some from z group by z.ym having bool_or(z.d >= a) loop
    perform _month_put(p_team, r.ym, r.pub, null); if r.some and not r.pub then hid := hid || r.ym; end if;
  end loop;
  delete from submit_rules where team_id = p_team;
  perform _month_put(p_team, x.ym, null, true) from (values (to_char(today, 'YYYY-MM')), (to_char(today + interval '1 month', 'YYYY-MM'))) x(ym) where x.ym >= to_char(a, 'YYYY-MM');
  return jsonb_build_object('감춘 달', to_jsonb(hid));
end; $function$;

-- ── 7. 있던 것에 한 줄씩 ── 이미 바뀌었으면 지나가고, 모르는 모양이면 멈춰요
create or replace function pg_temp.pd_view(v text) returns void language plpgsql as $patch$
declare d text := pg_get_viewdef(v::regclass); k text;
begin
  if position('submit_rules' in d) > 0 then return; end if;
  k := (regexp_match(d, 'LEFT JOIN team_months tm ON \(\(\(tm\.team_id = g\.team_id\) AND \(tm\.ym = to_char\((?:\((\w+\.work_date)\)::timestamp with time zone|d\.d), ''YYYY-MM''::text\)\)\)\)'))[1];
  if v = 'rest_day_view' then k := '(d.d)::date'; end if;
  if k is null or length(d) - length(replace(d, 'COALESCE(tm.published', '')) <> length('COALESCE(tm.published') then raise exception '% 의 정의가 기대와 달라서 고치지 않았어요', v; end if;
  d := regexp_replace(d, '(LEFT JOIN team_months tm ON [^\n]*)\n  WHERE', E'\\1\n     LEFT JOIN submit_rules sr ON sr.team_id = g.team_id AND ' || k || E' BETWEEN sr.starts AND sr.ends\n     LEFT JOIN submit_periods sp ON sp.team_id = sr.team_id AND ' || k || E' BETWEEN sp.starts AND sp.ends\n  WHERE');
  if position('submit_rules' in d) = 0 then raise exception '% 의 정의가 기대와 달라서 고치지 않았어요', v; end if;
  execute format('create or replace view public.%I with (security_barrier = true) as ', v) || replace(d, 'COALESCE(tm.published', 'COALESCE(CASE WHEN sr.team_id IS NOT NULL THEN COALESCE(sp.published, false) END, tm.published');
end $patch$;
create or replace function pg_temp.pd_fn(f text, a text, b text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(f::regprocedure);
begin
  if position(b in d) > 0 then return; end if;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception '% 의 정의가 기대와 달라서 고치지 않았어요: %', f, a; end if;
  execute replace(d, a, b);
end $patch$;
do $do$ declare v text; g text := 't := _admin_team(v, p_team);'; begin
  foreach v in array array['shift_view','closure_view','day_event_view','night_view','night_member_view','application_view','rest_day_view'] loop perform pg_temp.pd_view(v); end loop;
  perform pg_temp.pd_fn('public._store_month(text,date)', 'coalesce(tm.published, t.month', 'coalesce(_period_shown(s.team_id, p_date), tm.published, t.month');
  perform pg_temp.pd_fn('public.staff_day_shorts(bigint,text,date,date)', 'coalesce(tm.published, t.month', 'coalesce(_period_shown(s.team_id, d.work_date), tm.published, t.month');
  perform pg_temp.pd_fn('public.submit_shift(bigint,text,text,jsonb,bigint)', '  if not exists (select 1 from team_months where team_id = t and ym = p_ym and submit_open) then',
    E'  if _weekly(t, p_ym, false) then raise exception ''이 팀은 제출 단위가 바뀌었어요. 화면을 새로고침한 뒤 다시 제출해 주세요''; end if;\n  if not exists (select 1 from team_months where team_id = t and ym = p_ym and submit_open) then');
  perform pg_temp.pd_fn('public.admin_set_submit_open(bigint,text,text,boolean,bigint)', g, g || ' if p_open and _weekly(t, p_ym, false) then raise exception ''화면을 새로고침해 주세요''; end if;');
  perform pg_temp.pd_fn('public.admin_set_submit_until(bigint,text,text,date,bigint)', '  -- 줄이 없던 달은 팀 기본값으로', E'  if _weekly(t, p_ym, false) then raise exception ''화면을 새로고침해 주세요''; end if;\n  -- 줄이 없던 달은 팀 기본값으로');
  perform pg_temp.pd_fn('public.admin_set_published(bigint,text,text,boolean,bigint)', g, g || ' if p_pub and _weekly(t, p_ym, true) then raise exception ''화면을 새로고침해 주세요''; end if;');
  if to_regprocedure('public.admin_merge_staff(bigint,text,bigint,bigint)') is not null then
    perform pg_temp.pd_fn('public.admin_merge_staff(bigint,text,bigint,bigint)', '  update slot_applications x set applicant_id = b.id',
      E'  update submit_sends x set staff_id = b.id where staff_id = a.id and not exists (select 1 from submit_sends y where y.team_id = x.team_id and y.starts = x.starts and y.staff_id = b.id);\n  update slot_applications x set applicant_id = b.id'); end if;
end $do$;

-- ── 8. 권한 ──
do $do$ declare r record; begin
  for r in select p.oid::regprocedure::text f, p.proname like '\_%' as inner_ from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('_req_periods','_biz_today','_period_label','_periods','_weekly','_period_shown','_month_put','_shown_days','_submit_rule_clear','submit_period','admin_set_period','admin_remind_period','admin_set_submit_rule') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    if not r.inner_ or r.f = '_req_periods()' then execute format('grant execute on function %s to anon, authenticated, service_role', r.f); end if; end loop;
end $do$;
notify pgrst, 'reload schema';
commit;
