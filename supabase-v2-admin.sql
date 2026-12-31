-- v2 관리 화면 (2026-12-31)
-- 표로 한꺼번에 짜기, 누가 무엇을 바꿨는지 기록, 희망 마감일, 직원 공지, 팀 · 매장 만들기. 설계는 design.md (관리 화면)
--
-- 지키는 것
--   근무를 지우고 새로 넣지 않아요. 같은 매장이면 그대로, 옮기면 매장 칸만 바꿔요. 시간 · 메모 · 대타 글 · 댓글이 남아요
--   빼는 줄은 shift_trash 에 그대로 담아요. 되돌리면 번호까지 같은 줄로 돌아와요
--   되돌리는 방법은 서버가 돌려줘요 (admin_set_assignments 의 undo). 화면은 그것을 다시 보내기만 해요
--   기록은 _log() 로만 써요. 관리자 함수를 새로 만들면 tests/teams/registry.json 의 logs 에 적어야 시험을 지나요
--
-- 먼저 있어야 하는 것: supabase-v2-teams.sql (PIN 을 그대로 두는 2026-12-31 14:37 고침까지). 이 파일 뒤에 그 파일을 다시 돌리면 team_month_view 의 칸이 줄어 오류로 멈춰요 (기록이 조용히 빠지지 않게)
-- 되돌리기: supabase-v2-admin-rollback.sql. 다섯 기능을 한 트랜잭션으로 넣고 빼요. 여러 번 돌려도 같아요
begin;
set local lock_timeout = '5s';   -- 누가 쓰는 중이면 기다리다 멈춰요. 바뀐 것 없이 끝나니 다시 넣으면 돼요
-- 같은 이름 받기를 넣은 뒤에는 넣지 않아요 (아직 같은 이름이 없어도, 나중에 생기면 로그인이 막혀요)
do $do$ begin
  if to_regclass('public.staff_name_pin_key') is not null then raise exception '같은 이름 받기가 들어 있어 멈췄어요. 이 파일의 로그인 · PIN 정의는 이름이 하나뿐이던 때 것이라, 넣으면 PIN 쓰는 사람이 못 들어올 수 있어요 (supabase-v2-same-name.sql)'; end if;
end $do$;
do $do$ begin if to_regprocedure('public._left(staff)') is not null then raise exception '퇴사 처리(supabase-v2-leave.sql)가 들어가 있어요. 이 파일을 다시 넣으면 막은 것이 풀려요. supabase-v2-leave-rollback.sql 을 먼저 넣어 주세요'; end if; end $do$;
do $do$
begin
  if to_regprocedure('public._store_month(text, date)') is null then raise exception 'supabase-v2-teams.sql 을 먼저 넣어 주세요'; end if;
end $do$;

-- ── 1. 표 ──
create table if not exists public.admin_logs (
  id         bigint generated always as identity primary key,
  team_id    bigint references public.teams(id) on delete cascade,             -- null = 팀이 없는 일. 종합 관리자만 봐요
  staff_id   bigint references public.staff(id) on delete set null,
  staff_name text not null,                                                    -- 그때 이름. 지운 사람도 남아요
  outside    boolean not null default false,                                   -- 그 팀 사람이 아닌 종합 관리자가 한 일. 팀 관리자에게는 이름을 주지 않아요
  at         timestamptz not null default now(),
  kind       text not null,
  body       jsonb not null default '{}'
);
create index if not exists admin_logs_team_idx on public.admin_logs (team_id, id desc);
create table if not exists public.shift_trash (
  k        text not null check (k in ('d', 'n')),                              -- d 주간(shifts) · n 야간(night_members)
  row_id   bigint not null,
  team_id  bigint not null references public.teams(id) on delete cascade,
  row      jsonb not null,
  swaps    jsonb not null default '[]',
  comments jsonb not null default '[]',
  apps     jsonb not null default '[]',
  auto     boolean not null default false,
  at       timestamptz not null default now(),
  primary key (k, row_id)
);
create index if not exists shift_trash_team_idx on public.shift_trash (team_id, at);
alter table public.team_months add column if not exists submit_until date;     -- 희망 마감일. 지나도 닫지 않고 알려 주기만 해요
alter table public.admin_logs enable row level security;
alter table public.shift_trash enable row level security;
revoke all on table public.admin_logs, public.shift_trash from public, anon, authenticated;

-- 마감일은 로그인한 사람에게만 (손님도 읽는 뷰라서)
create or replace view public.team_month_view with (security_barrier = true) as
  select g.team_id, m.ym, coalesce(x.published, false) as published, coalesce(x.submit_open, false) as submit_open,
         case when g.signed then x.submit_until end as submit_until
    from _req_teams() g
    cross join lateral (select y.ym from team_months y where y.team_id = g.team_id
      union select to_char(d, 'YYYY-MM') from generate_series((_open_until() || '-01')::timestamp + interval '1 month',
        date_trunc('month', now() at time zone 'Asia/Seoul') + interval '24 months', interval '1 month') d) m
    left join team_months x on x.team_id = g.team_id and x.ym = m.ym;

-- ── 2. 기록 ── body: d 날짜 · wp 매장 · s 사람 번호 · n 그때 이름 · c 수. PIN 과 메이트유 값은 적지 않아요
create or replace function public._log(v staff, p_team bigint, p_kind text, p_body jsonb default '{}') returns void
language plpgsql security definer set search_path to 'public' as $function$
declare b jsonb := jsonb_strip_nulls(coalesce(p_body, '{}'));
begin
  if b ? 's' and not b ? 'n' then b := b || jsonb_strip_nulls(jsonb_build_object('n', (select name from staff where id = (b->>'s')::bigint))); end if;
  insert into admin_logs(team_id, staff_id, staff_name, outside, kind, body)
    values (p_team, v.id, v.name, v.is_admin and p_team is not null and not exists (select 1 from team_members m where m.team_id = p_team and m.staff_id = v.id), p_kind, b);
  -- 1년 지난 것은 쓸 때마다 그 팀 것만 조금씩
  delete from admin_logs where id in (select x.id from admin_logs x where x.team_id is not distinct from p_team order by x.id limit 20) and at < now() - interval '1 year';
end; $function$;
create or replace function public._log_wp(v staff, p_wp text, p_kind text, p_body jsonb default '{}') returns void
language sql security definer set search_path to 'public' as $function$
  select _log(v, (select team_id from stores where name = p_wp), p_kind, p_body);
$function$;
-- 팀을 받지 않는 함수: 그 사람이 지금 속한 팀마다 한 줄. 팀이 없으면 종합 관리자만 보는 줄
create or replace function public._log_person(v staff, p_target bigint, p_kind text, p_body jsonb default '{}') returns void
language plpgsql security definer set search_path to 'public' as $function$
declare t bigint; any_team boolean := false;
begin
  for t in select team_id from team_members where staff_id = p_target order by team_id loop
    any_team := true; perform _log(v, t, p_kind, jsonb_build_object('s', p_target) || coalesce(p_body, '{}'));
  end loop;
  if not any_team then perform _log(v, null, p_kind, jsonb_build_object('s', p_target) || coalesce(p_body, '{}')); end if;
end; $function$;
-- 읽기. 팀 관리자는 내 팀 줄만. p_team 0 = 모든 팀과 팀 없는 일 (종합 관리자만)
create or replace function public.admin_log(p_admin_id bigint, p_pin text, p_team bigint, p_before bigint default null, p_limit integer default 50)
returns table(id bigint, team_id bigint, at timestamptz, who text, kind text, body jsonb)
language plpgsql stable security definer set search_path to 'public' as $function$
#variable_conflict use_column
declare v staff; t bigint;
begin
  v := _need_admin(p_admin_id, p_pin);
  if p_team is null then raise exception '팀을 골라 주세요'; end if;
  if p_team = 0 then v := _need_super(p_admin_id, p_pin); else t := _admin_team(v, p_team); end if;
  return query select l.id, l.team_id, l.at, case when l.outside and not v.is_admin then '종합 관리자' else l.staff_name end, l.kind, l.body
    from admin_logs l where (p_team = 0 or l.team_id = t) and (p_before is null or l.id < p_before)
    order by l.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
end; $function$;

-- ── 3. 표로 한꺼번에 짜기 ──
-- 뺀 줄 담기. 대타 글 · 댓글 · 신청까지 그대로 (admin_set_day_off 의 백업과 같은 모양)
create or replace function public._trash(p_k text, p_id bigint, p_team bigint) returns void
language plpgsql security definer set search_path to 'public' as $function$
begin
  if p_k = 'd' then
    insert into shift_trash(k, row_id, team_id, row, swaps, comments, apps, auto)
      select 'd', sh.id, p_team, to_jsonb(sh),
             coalesce((select jsonb_agg(to_jsonb(r) order by r.id) from swap_requests r where r.shift_id = sh.id), '[]'),
             coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from swap_comments c join swap_requests r on r.id = c.request_id where r.shift_id = sh.id), '[]'),
             coalesce((select jsonb_agg(to_jsonb(a) order by a.id) from slot_applications a where a.shift_id = sh.id), '[]'),
             exists (select 1 from auto_slots a where a.shift_id = sh.id)
        from shifts sh where sh.id = p_id
      on conflict (k, row_id) do update set team_id = excluded.team_id, row = excluded.row, swaps = excluded.swaps, comments = excluded.comments, apps = excluded.apps, auto = excluded.auto, at = now();
    delete from shifts where id = p_id;
  else
    insert into shift_trash(k, row_id, team_id, row) select 'n', m.id, p_team, to_jsonb(m) from night_members m where m.id = p_id
      on conflict (k, row_id) do update set team_id = excluded.team_id, row = excluded.row, at = now();
    delete from night_members where id = p_id;
  end if;
end; $function$;
create or replace function public._untrash(p_k text, p_id bigint, p_team bigint) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare b shift_trash; sid bigint;
begin
  select * into b from shift_trash where k = p_k and row_id = p_id and team_id = p_team for update;
  if b.row_id is null then raise exception '되돌릴 근무를 찾을 수 없어요'; end if;
  if not exists (select 1 from stores where name = b.row->>'workplace' and team_id = p_team) then raise exception '근무지가 올바르지 않습니다'; end if;
  sid := nullif(b.row->>'staff_id', '')::bigint;
  if sid is not null and not exists (select 1 from team_members where team_id = p_team and staff_id = sid) then raise exception '직원을 찾을 수 없습니다'; end if;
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

-- 한 사람의 하루를 그 매장으로 (null 이면 빼기). 잠금과 팀 확인은 부르는 쪽이 끝낸 뒤예요.
-- p_slots: 그 매장의 빈자리와 본인 신청을 쓸지. 한 칸 저장(admin_set_assignment)은 쓰지 않아요. 그쪽은 되돌리는 줄을 받지 않아서, 넣었다 빼면 빈자리가 사라져요
-- 돌려주는 것: undo 되돌리는 줄들, apps 수락된 신청 번호
create or replace function public._put_day(p_team bigint, p_d date, p_s bigint, p_w text, p_all boolean, p_slots boolean) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare o shifts; e shifts; x shifts; a slot_applications; u jsonb := '[]'; ap jsonb := '[]'; sw bigint; nid bigint; others bigint[];
begin
  if p_w is not null and not exists (select 1 from shifts where work_date = p_d and staff_id = p_s and workplace = p_w) then
    -- ① 본인이 신청한 빈자리가 있으면 그 줄에 넣고 수락으로 (열린 채 두면 나중에 수락할 때 겹쳐요)
    select sh.* into e from shifts sh join slot_applications q on q.shift_id = sh.id and q.applicant_id = p_s and q.status = 'open'
     where p_slots and sh.work_date = p_d and sh.workplace = p_w and sh.staff_id is null and sh.guest_name is null order by sh.id limit 1 for update of sh;
    if e.id is not null then
      select * into a from slot_applications where shift_id = e.id and applicant_id = p_s;
      select array_agg(applicant_id) into others from slot_applications where shift_id = e.id and status = 'open' and id <> a.id;
      update shifts set staff_id = p_s, status = 'confirmed' where id = e.id;
      update slot_applications set status = case when id = a.id then 'approved' else 'rejected' end where shift_id = e.id and status = 'open';
      perform _add_notifications(array[p_s], 'application_approved', '빈자리 신청이 수락됐어요', format('%s %s 근무가 확정됐어요', _md_label(p_d), p_w), jsonb_build_object('tab','schedule','date',p_d,'workplace',p_w,'app_id',a.id));
      perform _add_notifications(others, 'application_rejected', '빈자리 신청이 거절됐어요', format('%s %s 신청이 거절됐어요', _md_label(p_d), p_w), jsonb_build_object('tab','schedule','date',p_d,'workplace',p_w));
      u := u || jsonb_build_object('free', e.id, 's', p_s, 'd', p_d); ap := ap || to_jsonb(a.id);
    else
      select sh.* into o from shifts sh join stores s on s.name = sh.workplace where sh.work_date = p_d and sh.staff_id = p_s and s.team_id = p_team and (p_all or not s.hidden) order by sh.id limit 1 for update of sh;
      -- 신청이 없는 빈 줄. 손으로 올린 것부터
      select sh.* into e from shifts sh where p_slots and sh.work_date = p_d and sh.workplace = p_w and sh.staff_id is null and sh.guest_name is null
         and not exists (select 1 from slot_applications q where q.shift_id = sh.id and q.status = 'open')
       order by exists (select 1 from auto_slots z where z.shift_id = sh.id), sh.id limit 1 for update of sh;
      if o.id is not null then
        -- ② 다른 매장에서 옮기기: 줄은 그대로 두고 매장만. 열린 대타 글은 지우지 않고 닫아요
        update swap_requests set status = 'cancelled', resolved_at = now() where shift_id = o.id and status = 'open' returning id into sw;
        update shifts set workplace = p_w, status = 'confirmed' where id = o.id;
        u := u || jsonb_build_object('move', o.id, 's', p_s, 'w', o.workplace, 'at', p_w, 'd', p_d);
        if sw is not null then u := u || jsonb_build_object('swap', sw, 'd', p_d); end if;
        if e.id is not null then perform _trash('d', e.id, p_team); u := u || jsonb_build_object('back', e.id, 'k', 'd', 'd', p_d); end if;
      elsif e.id is not null then
        -- ③ 빈 줄 채우기. 되돌릴 때는 사람만 비워요
        update shifts set staff_id = p_s, status = 'confirmed' where id = e.id;
        u := u || jsonb_build_object('free', e.id, 's', p_s, 'd', p_d);
      else
        insert into shifts(work_date, workplace, start_time, end_time, staff_id) values (p_d, p_w, '', '', p_s) returning id into nid;
        u := u || jsonb_build_object('drop', nid, 's', p_s, 'at', p_w, 'd', p_d);
      end if;
    end if;
  end if;
  -- 이 팀의 다른 매장 근무는 담아 두고 빼요
  for x in select sh.* from shifts sh join stores s on s.name = sh.workplace
            where sh.work_date = p_d and sh.staff_id = p_s and s.team_id = p_team and sh.workplace is distinct from p_w and (p_all or not s.hidden) order by sh.id loop
    perform _trash('d', x.id, p_team); u := u || jsonb_build_object('back', x.id, 'k', 'd', 'd', p_d);
  end loop;
  return jsonb_build_object('undo', u, 'apps', ap);
end; $function$;
create or replace function public._put_night(p_team bigint, p_d date, p_s bigint, p_w text, p_on boolean) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare e bigint; u jsonb := '[]'; m bigint; nid bigint;
begin
  if not p_on then
    for m in select id from night_members where work_date = p_d and workplace = p_w and staff_id = p_s order by id loop
      perform _trash('n', m, p_team); u := u || jsonb_build_object('back', m, 'k', 'n', 'd', p_d); end loop;
    return u;
  end if;
  if exists (select 1 from night_members where work_date = p_d and workplace = p_w and staff_id = p_s) then return u; end if;
  insert into night_days(work_date, workplace, hours) values (p_d, p_w, '주간 16:00~23:00 · 야간 23:00~익일 05:00') on conflict do nothing;
  if found then u := u || jsonb_build_object('nclose', p_w, 'd', p_d); end if;
  -- 「부족」 자리가 있으면 그 줄을 채워요
  select id into e from night_members where work_date = p_d and workplace = p_w and staff_id is null and member_name = '부족' order by id limit 1 for update;
  if e is not null then
    update night_members set staff_id = p_s, member_name = null where id = e; u := u || jsonb_build_object('nfree', e, 's', p_s, 'd', p_d);
  else
    insert into night_members(work_date, workplace, staff_id) values (p_d, p_w, p_s) returning id into nid; u := u || jsonb_build_object('ndrop', nid, 's', p_s, 'd', p_d);
  end if;
  return u;
end; $function$;
-- 잠금 순서: (팀, 달) → 날짜 · 매장(휴무, 빈자리 신청, 하루 인원과 같은 잠금) → 매장 줄 → 근무 줄. 휴무인지는 잠근 뒤에 봐요
create or replace function public._lock_days(p_team bigint, p_days date[]) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare r record;
begin
  for r in select distinct to_char(d, 'YYYY-MM') ym from unnest(p_days) d order by 1 loop perform pg_advisory_xact_lock(hashtext('admin_month:' || p_team || ':' || r.ym)); end loop;
  for r in select distinct d, s.name from unnest(p_days) d cross join stores s where s.team_id = p_team order by d, s.name loop perform pg_advisory_xact_lock(hashtext('admin_set_day_off:' || r.d || ':' || r.name)); end loop;
  perform 1 from stores where team_id = p_team order by name for key share;
  perform 1 from shifts sh join stores s on s.name = sh.workplace where s.team_id = p_team and sh.work_date = any(p_days) order by sh.id for update of sh;
end; $function$;

-- p_rows 의 한 줄: {d, s, w} 그날 그 매장으로 (w 가 null 이면 빼기) · {d, s, night, on} 야간.
--   되돌리기 줄(이 함수가 돌려준 것): {move, s, at, w} 그 줄의 매장 칸만 · {drop, s, at} 새로 넣은 줄 빼기 · {free, s} 사람만 비우기 · {back, k} 뺀 줄 살리기 · {swap} 대타 글 다시 열기
--     야간은 {ndrop, s} · {nfree, s} 「부족」으로 · {nclose} 열었던 야간 닫기. 빈자리와 신청은 보지 않아요
--     그 줄이 넣었을 때와 다르면 (사람이나 매장이 바뀌었거나 없어졌으면) 하나도 되돌리지 않아요. 그 사이 확정된 다른 사람의 근무를 비우지 않게
-- 모두 되거나 모두 안 돼요. 넣기를 먼저, 빼기를 나중에 해요 (쉬는 요일에 한 명뿐인 근무를 먼저 빼면 다음 넣기가 막혀요)
create or replace function public.admin_set_assignments(p_admin_id bigint, p_pin text, p_team bigint, p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; r record; res jsonb; u jsonb := '[]'; ap jsonb := '[]'; days date[]; at_row text := ''; n int := 0; puts int := 0; outs int := 0; w text; prune record; hit bigint; UNDO constant text[] := array['move','drop','free','back','swap','ndrop','nfree','nclose']; is_undo boolean;
begin
  v := _need_admin(p_admin_id, p_pin);
  if p_team is null then raise exception '팀을 골라 주세요'; end if;
  t := _admin_team(v, p_team);
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception '바꿀 근무가 없어요'; end if;
  if jsonb_array_length(p_rows) > 1500 then raise exception '한 번에 1,500칸까지 바꿀 수 있어요'; end if;
  if jsonb_array_length(p_rows) = 0 then return jsonb_build_object('n', 0, 'undo', u, 'apps', ap); end if;
  select array_agg(distinct (e->>'d')::date) into days from jsonb_array_elements(p_rows) e;
  if array_position(days, null) is not null or cardinality(days) > 62 then raise exception '날짜를 다시 확인해 주세요'; end if;
  -- 줄마다 그 매장이 이 팀 것인지, 그 사람이 이 팀 사람인지. 남의 팀 것과 없는 것은 같은 답
  if exists (select 1 from jsonb_array_elements(p_rows) e cross join lateral (values (nullif(btrim(e->>'w'), '')), (e->>'night'), (e->>'nclose')) q(wp)
              where q.wp is not null and not exists (select 1 from stores s where s.name = q.wp and s.team_id = t)) then raise exception '근무지가 올바르지 않습니다'; end if;
  if exists (select 1 from jsonb_array_elements(p_rows) e where not (e ?| UNDO)
              and not exists (select 1 from team_members m where m.team_id = t and m.staff_id = (e->>'s')::bigint)) then raise exception '직원을 찾을 수 없습니다'; end if;
  is_undo := exists (select 1 from jsonb_array_elements(p_rows) e where e ?| UNDO);
  perform _lock_days(t, days);
  begin
    for r in select e, i, (e->>'d')::date d, (e->>'s')::bigint s,
                    case when e ? 'night' then case when coalesce((e->>'on')::boolean, true) then 1 else 5 end when e ? 'move' then 1 when e ? 'swap' then 3 when e ?| array['drop','ndrop'] then 5 when e ? 'nclose' then 6 when e ?| array['free','nfree','back'] then 2
                         when nullif(btrim(e->>'w'), '') is not null then 0 else 4 end o
               from jsonb_array_elements(p_rows) with ordinality q(e, i) order by 5, i loop
      at_row := _md_label(r.d) || coalesce(' ' || (select p.name from staff p join team_members m on m.staff_id = p.id and m.team_id = t where p.id = r.s) || '님', '');   -- 되돌리기 줄은 사람을 먼저 거르지 않아서, 이 팀 사람일 때만 이름을 써요
      w := coalesce(nullif(btrim(r.e->>'w'), ''), case when r.o = 1 then r.e->>'night' end); hit := null;
      if w is not null and exists (select 1 from closures c where c.work_date = r.d and c.workplace = w) then raise exception '% 휴무일이에요', w; end if;
      res := '[]';
      if r.e ? 'move' then
        update shifts sh set workplace = w from stores s where s.name = sh.workplace and s.team_id = t and sh.id = (r.e->>'move')::bigint and sh.work_date = r.d and sh.staff_id = r.s and sh.workplace = r.e->>'at' returning sh.id into hit;
        if hit is null then raise exception '그 사이 바뀌어서 되돌리지 못했어요'; end if;
        -- 옮긴 뒤에 새로 올린 대타 글은 닫아요 (옮기기 전에 있던 글은 아래 swap 줄이 다시 열어요)
        update swap_requests set status = 'cancelled', resolved_at = now() where shift_id = hit and status = 'open'; update shifts set status = 'confirmed' where id = hit; res := '[1]';
      elsif r.e ? 'drop' then
        select sh.id into hit from shifts sh join stores s on s.name = sh.workplace where s.team_id = t and sh.id = (r.e->>'drop')::bigint and sh.work_date = r.d and sh.staff_id = r.s and sh.workplace = r.e->>'at';
        if hit is null then raise exception '그 사이 바뀌어서 되돌리지 못했어요'; end if;
        perform _trash('d', hit, t); res := '[1]';
      elsif r.e ? 'free' then
        update shifts sh set staff_id = null, status = 'confirmed' from stores s where s.name = sh.workplace and s.team_id = t and sh.id = (r.e->>'free')::bigint and sh.work_date = r.d and sh.staff_id = r.s returning sh.id into hit;
        if hit is null then raise exception '그 사이 바뀌어서 되돌리지 못했어요'; end if;
        update swap_requests set status = 'cancelled', resolved_at = now() where shift_id = hit and status = 'open';
        -- 신청해서 들어갔던 사람이면 그 신청도 다시 열어요. 함께 거절된 다른 사람의 신청은 이미 알림이 갔으니 그대로 둬요
        update slot_applications set status = 'open' where shift_id = hit and applicant_id = r.s and status = 'approved'; res := '[1]';
      elsif r.e ? 'ndrop' then
        select m.id into hit from night_members m join stores s on s.name = m.workplace where s.team_id = t and m.id = (r.e->>'ndrop')::bigint and m.work_date = r.d and m.staff_id = r.s for update of m;
        if hit is null then raise exception '그 사이 바뀌어서 되돌리지 못했어요'; end if;
        perform _trash('n', hit, t); res := '[1]';
      elsif r.e ? 'nfree' then
        update night_members m set staff_id = null, member_name = '부족' from stores s where s.name = m.workplace and s.team_id = t and m.id = (r.e->>'nfree')::bigint and m.work_date = r.d and m.staff_id = r.s returning m.id into hit;
        if hit is null then raise exception '그 사이 바뀌어서 되돌리지 못했어요'; end if; res := '[1]';
      elsif r.e ? 'back' then
        if exists (select 1 from shift_trash b join closures c on c.work_date = (b.row->>'work_date')::date and c.workplace = b.row->>'workplace' where b.k = r.e->>'k' and b.row_id = (r.e->>'back')::bigint and b.team_id = t) then raise exception '휴무일이에요'; end if;
        perform _untrash(r.e->>'k', (r.e->>'back')::bigint, t); res := '[1]';
      elsif r.e ? 'swap' then
        update shifts sh set status = 'seeking_sub' from swap_requests q, stores s where q.id = (r.e->>'swap')::bigint and q.shift_id = sh.id and s.name = sh.workplace and s.team_id = t and q.status = 'cancelled' and sh.staff_id = q.requester_id and sh.work_date = r.d
          and not exists (select 1 from swap_requests z where z.shift_id = sh.id and z.status = 'open');
        if found then update swap_requests set status = 'open', resolved_at = null where id = (r.e->>'swap')::bigint; end if; res := '[1]';
      elsif r.e ? 'nclose' then delete from night_days d where d.work_date = r.d and d.workplace = r.e->>'nclose' and not exists (select 1 from night_members m where m.work_date = d.work_date and m.workplace = d.workplace and (m.staff_id is not null or m.member_name is distinct from '부족'));
      elsif r.o in (0, 4) then res := _put_day(t, r.d, r.s, w, true, true); ap := ap || (res->'apps'); res := res->'undo';
      else res := _put_night(t, r.d, r.s, r.e->>'night', r.o = 1);
      end if;
      if jsonb_array_length(res) > 0 then
        n := n + 1; if r.o in (4, 5) or r.e ?| array['free','nfree'] then outs := outs + 1; else puts := puts + 1; end if;
        if jsonb_typeof(res->0) = 'object' then u := u || res; end if;
        -- 몇 칸이면 칸마다, 많으면 아래에서 한 줄로
        if jsonb_array_length(p_rows) <= 3 and not is_undo then
          perform _log(v, t, case r.o when 0 then case when res->0 ? 'move' then 'shift_move' else 'shift_put' end when 1 then 'night_put' when 4 then 'shift_out' else 'night_out' end,
            jsonb_build_object('d', r.d, 's', r.s, 'wp', coalesce(w, r.e->>'night', (select b.row->>'workplace' from shift_trash b where b.k = 'd' and b.row_id = (res->0->>'back')::bigint)), 'from', case when r.o = 0 then res->0->>'w' end)); end if;
      end if;
    end loop;
  exception when raise_exception then raise exception '%: %', at_row, sqlerrm using detail = coalesce(r.i::text, '');
  end;
  if n > 0 and (is_undo or jsonb_array_length(p_rows) > 3) then
    perform _log(v, t, case when is_undo then 'grid_undo' else 'grid' end, jsonb_build_object('ym', to_char(days[1], 'YYYY-MM'), 'c', n, 'in', puts, 'out', outs)); end if;
  for prune in select distinct s.name, d from stores s cross join unnest(days) d where s.team_id = t and exists (select 1 from auto_slots a join shifts x on x.id = a.shift_id where x.workplace = s.name and x.work_date = d) loop perform _prune_auto_slots(prune.name, prune.d); end loop;
  delete from shift_trash where team_id = t and at < now() - interval '30 days';
  return jsonb_build_object('n', n, 'undo', u, 'apps', ap);
end; $function$;

-- 옛 화면의 한 칸 저장도 같은 길로. 지우고 새로 넣지 않아요. 빈자리와 신청은 건드리지 않아요 (옛 정의와 같게)
create or replace function public.admin_set_assignment(p_admin_id bigint, p_pin text, p_date date, p_staff_id bigint, p_workplace text,
  p_all boolean default false, p_team bigint default null)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; wp text := nullif(btrim(p_workplace), ''); was text; res jsonb;
begin
  if wp is not null then
    v := _need_store(p_admin_id, p_pin, wp);
    select team_id into t from stores where name = wp;
  else
    v := _need_admin(p_admin_id, p_pin);
    t := _admin_team(v, p_team);
  end if;
  if not exists (select 1 from team_members where team_id = t and staff_id = p_staff_id) then raise exception '직원을 찾을 수 없습니다'; end if;
  perform _lock_days(t, array[p_date]);
  if wp is not null and exists (select 1 from closures where work_date = p_date and workplace = wp) then raise exception '% % 휴무일이에요', _md_label(p_date), wp; end if;
  select sh.workplace into was from shifts sh join stores s on s.name = sh.workplace where s.team_id = t and sh.work_date = p_date and sh.staff_id = p_staff_id order by sh.id limit 1;
  -- 이 팀 매장의 근무만 바꿔요. p_all 이 없으면(옛 화면) 가린 매장 근무도 남겨요
  res := _put_day(t, p_date, p_staff_id, wp, coalesce(p_all, false), false);
  if jsonb_array_length(res->'undo') > 0 then
    perform _log(v, t, case when wp is null then 'shift_out' when was is null then 'shift_put' else 'shift_move' end, jsonb_build_object('d', p_date, 'wp', coalesce(wp, was), 's', p_staff_id, 'from', case when wp is not null then was end)); end if;
end; $function$;

-- ── 4. 있던 함수에 기록 한 줄씩 ── (정의는 지금 운영과 같고 _log 줄만 더했어요)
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
  perform _log_wp(v, p_workplace, 'shift_put', jsonb_build_object('d', p_work_date, 'wp', p_workplace, 's', p_assignee, 'n', nullif(trim(p_guest), '')));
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
  perform _log_wp(v, p_workplace, 'night_put', jsonb_build_object('d', p_date, 'wp', p_workplace, 's', p_staff_id, 'n', nullif(trim(p_name), '')));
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
      perform _log_wp(v, p_workplace, 'shift_put', jsonb_build_object('d', p_date, 'wp', p_workplace, 's', sid));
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
    perform _log_wp(v, p_workplace, 'nq_add', jsonb_build_object('d', p_work_date, 'wp', p_workplace));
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
  perform _log_wp(v, p_workplace, case when p_on then 'night_on' else 'night_off' end, jsonb_build_object('d', p_date, 'wp', p_workplace, 'h', case when p_on then p_hours end));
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
  perform _log_wp(v, p_workplace, 'event', jsonb_build_object('d', p_date, 'wp', p_workplace, 'e', e));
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
  if n1 + n2 > 0 then perform _log_wp(v, p_workplace, 'guest_label', jsonb_build_object('d', p_date, 'wp', p_workplace, 'n', nm, 'on', coalesce(p_show, true))); end if;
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
  perform _log_wp(v, p_workplace, 'short', jsonb_build_object('d', p_date, 'wp', p_workplace, 'on', coalesce(p_on, false)));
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
  if not coalesce(p_off, false) then perform _log_wp(v, p_workplace, 'day_on', jsonb_build_object('d', p_date, 'wp', p_workplace)); end if;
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
    perform _log_wp(v, p_workplace, 'day_off', jsonb_build_object('d', p_date, 'wp', p_workplace));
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
  perform _log_wp(v, p_name, 'store_week', jsonb_build_object('wp', p_name));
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
  perform _log_wp(v, p_workplace, 'day_need', jsonb_build_object('d', p_date, 'wp', p_workplace, 'day', p_day, 'night', p_night));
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
  perform _log_wp(v, p_name, case when p_hidden then 'store_hide' else 'store_show' end, jsonb_build_object('wp', p_name));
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
  perform _log_wp(v, p_name, 'store_edit', jsonb_build_object('wp', p_name, 'k', (select jsonb_agg(k order by k) from jsonb_object_keys(p_patch) k)));
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_update_shift(p_admin_id bigint, p_pin text, p_shift_id bigint, p_start text, p_end text, p_assignee bigint DEFAULT NULL::bigint, p_guest text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; o shifts;
begin
  v := _need_admin(p_admin_id, p_pin);
  if not exists (select 1 from shifts x where x.id = p_shift_id and _can_store(v, x.workplace)) then return; end if;
  if p_assignee is not null and not exists (select 1 from shifts x where x.id = p_shift_id and (x.staff_id = p_assignee or _works_at(p_assignee, x.workplace))) then raise exception '직원을 찾을 수 없습니다'; end if;
  select * into o from shifts where id = p_shift_id for update;
  update shifts set start_time = p_start, end_time = p_end,
    staff_id = p_assignee, guest_name = nullif(trim(p_guest),''), status = 'confirmed'
    where id = p_shift_id;
  perform _log_wp(v, o.workplace, 'shift_edit', jsonb_build_object('d', o.work_date, 'wp', o.workplace, 'from', coalesce((select name from staff where id = o.staff_id), o.guest_name), 's', p_assignee, 'n', nullif(trim(p_guest), '')));
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_delete_shift(p_admin_id bigint, p_pin text, p_shift_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; o shifts;
begin
  v := _need_admin(p_admin_id, p_pin);
  delete from shifts where id = p_shift_id and _can_store(v, workplace) returning * into o;
  if o.id is not null then perform _log_wp(v, o.workplace, 'shift_out', jsonb_build_object('d', o.work_date, 'wp', o.workplace, 's', o.staff_id, 'n', o.guest_name)); end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_remove_night_member(p_admin_id bigint, p_pin text, p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; o night_members;
begin
  v := _need_admin(p_admin_id, p_pin);
  delete from night_members where id = p_id and _can_store(v, workplace) returning * into o;
  if o.id is not null then perform _log_wp(v, o.workplace, 'night_out', jsonb_build_object('d', o.work_date, 'wp', o.workplace, 's', o.staff_id, 'n', o.member_name)); end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_del_night_q(p_admin_id bigint, p_pin text, p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; o submission_night_q;
begin
  v := _need_admin(p_admin_id, p_pin);
  if not exists (select 1 from submission_night_q q where q.id = p_id and _can_store(v, q.workplace)) then return; end if;
  delete from submission_night_q where id = p_id returning * into o;
  perform _log_wp(v, o.workplace, 'nq_del', jsonb_build_object('d', o.work_date, 'wp', o.workplace));
  delete from submission_answers where qkey = 'n:' || p_id;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_move_shift(p_admin_id bigint, p_pin text, p_shift_id bigint, p_workplace text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; o shifts;
begin
  v := _need_store(p_admin_id, p_pin, p_workplace);
  if not exists (select 1 from shifts x where x.id = p_shift_id and _can_store(v, x.workplace)) then return; end if;
  if exists (select 1 from shifts x where x.id = p_shift_id and x.staff_id is not null and not _works_at(x.staff_id, p_workplace)) then raise exception '직원을 찾을 수 없습니다'; end if;
  select * into o from shifts where id = p_shift_id for update;
  update shifts set workplace = p_workplace where id = p_shift_id;
  -- 종합 관리자가 다른 팀 매장으로 옮기면 두 팀에 나눠 적어요. 어느 팀으로 갔는지는 적지 않아요
  if (select a.team_id = b.team_id from stores a, stores b where a.name = o.workplace and b.name = p_workplace) then
    perform _log_wp(v, p_workplace, 'shift_move', jsonb_build_object('d', o.work_date, 'from', o.workplace, 'wp', p_workplace, 's', o.staff_id, 'n', o.guest_name));
  else
    perform _log_wp(v, o.workplace, 'shift_out', jsonb_build_object('d', o.work_date, 'wp', o.workplace, 's', o.staff_id, 'n', o.guest_name));
    perform _log_wp(v, p_workplace, 'shift_put', jsonb_build_object('d', o.work_date, 'wp', p_workplace, 's', o.staff_id, 'n', o.guest_name));
  end if;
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
  perform _log_wp(v, sh.workplace, 'app_ok', jsonb_build_object('d', sh.work_date, 'wp', sh.workplace, 's', a.applicant_id));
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
    perform _log_wp(v, sh.workplace, 'app_no', jsonb_build_object('d', sh.work_date, 'wp', sh.workplace, 's', a.applicant_id));
    perform _add_notifications(array[a.applicant_id], 'application_rejected', '빈자리 신청이 거절됐어요',
      format('%s %s 신청이 거절됐어요', _md_label(sh.work_date), sh.workplace),
      jsonb_build_object('tab','schedule','date',sh.work_date,'workplace',sh.workplace,'app_id',a.id));
  end if;
end; $function$;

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
  perform _log(v, t, case when p_pub then 'publish' else 'unpublish' end, jsonb_build_object('ym', p_ym));
end; $function$;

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
  perform _log(v, t, case when p_open then 'submit_on' else 'submit_off' end, jsonb_build_object('ym', p_ym));
end; $function$;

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
  perform _log(v, t, 'remind', jsonb_build_object('ym', p_ym, 'c', n));
  return n;
end; $function$;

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
  perform _log(v, t, 'remind_link', jsonb_build_object('c', n));
  return n;
end; $function$;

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
  perform _log_person(v, p_target_id, 'pin_reset');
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
  perform _log_person(v, p_target_id, 'ig');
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
  perform _log_person(v, p_target_id, 'unlock');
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
  perform _log_person(v, p_target_id, 'pin_set');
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
  perform _log_person(v, p_target_id, 'rename', jsonb_build_object('from', (select name from staff where id = p_target_id), 'n', trim(p_name)));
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
  perform _log_person(v, p_target_id, 'staff_del');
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
  perform _log(v, null, 'default_pin', jsonb_build_object('c', n));
  return n;
end; $function$;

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
  if was is distinct from p_is_admin then perform _log_person(v, p_target_id, case when p_is_admin then 'super_on' else 'super_off' end); end if;
  return null;   -- 역할이 바뀌어도 PIN 과 로그인은 그대로예요 (대표님 2026-12-31)
end; $function$;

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
  perform _log(v, t, 'staff_add', jsonb_build_object('s', nid));
end; $function$;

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
  perform _log(v, t.id, 'team_edit', jsonb_build_object('k', (select jsonb_agg(k order by k) from jsonb_object_keys(p_patch) k)));
end; $function$;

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
  perform _log(v, cur, 'store_gone', jsonb_build_object('wp', p_name));
  perform _log(v, p_team, 'store_in', jsonb_build_object('wp', p_name));
  update stores set team_id = p_team, hidden = true, updated_at = now(), updated_by = v.id where name = p_name;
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
  if req.requester_id <> v.id then perform _log_wp(v, x.workplace, 'swap_del', jsonb_build_object('d', x.work_date, 'wp', x.workplace, 's', req.requester_id)) from shifts x where x.id = req.shift_id; end if;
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
  if c.author_id is distinct from v.id then perform _log_wp(v, sh.workplace, 'comment_del', jsonb_build_object('d', sh.work_date, 'wp', sh.workplace, 's', c.author_id)) from swap_requests r join shifts sh on sh.id = r.shift_id where r.id = c.request_id; end if;
  delete from swap_comments where id = p_id;
end; $function$;

-- ── 5. 희망 마감일 · 공지 · 만들기 ──
create or replace function public.admin_set_submit_until(p_admin_id bigint, p_pin text, p_ym text, p_date date, p_team bigint)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint;
begin
  v := _need_admin(p_admin_id, p_pin);
  if p_team is null then raise exception '팀을 골라 주세요'; end if;
  t := _admin_team(v, p_team);
  if p_ym !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception '달을 다시 확인해 주세요'; end if;
  if p_date > ((p_ym || '-01')::date + interval '1 month') then raise exception '마감일을 다시 확인해 주세요'; end if;
  -- 줄이 없던 달은 팀 기본값으로 (admin_set_submit_open 과 같아요). 마감일을 정했다고 달이 공개되면 안 돼요
  insert into team_months(team_id, ym, published, submit_until, updated_at)
    select t, p_ym, x.month_default_public and p_ym <= _open_until(), p_date, now() from teams x where x.id = t
    on conflict (team_id, ym) do update set submit_until = excluded.submit_until, updated_at = now();
  perform _log(v, t, 'submit_until', jsonb_build_object('ym', p_ym, 'd', p_date));
end; $function$;

-- 앱 알림에 넣고, 푸시는 notify 가 link.team 으로 골라 보내요 (event: 'notice')
create or replace function public.admin_send_notice(p_admin_id bigint, p_pin text, p_team bigint, p_body text, p_staff_ids bigint[] default null)
returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint; n int; b text := btrim(coalesce(p_body, ''));
begin
  v := _need_admin(p_admin_id, p_pin);
  if p_team is null then raise exception '팀을 골라 주세요'; end if;
  t := _admin_team(v, p_team);
  if b = '' then raise exception '내용을 입력해 주세요'; end if;
  if char_length(b) > 120 then raise exception '120자까지 보낼 수 있어요'; end if;
  if p_staff_ids is not null and cardinality(p_staff_ids) = 0 then raise exception '받을 사람을 골라 주세요'; end if;
  if exists (select 1 from unnest(p_staff_ids) x where not exists (select 1 from team_members m where m.team_id = t and m.staff_id = x)) then raise exception '직원을 찾을 수 없습니다'; end if;
  insert into staff_notifications(staff_id, kind, title, body, link)
    select m.staff_id, 'notice', '공지', b, jsonb_build_object('tab', 'schedule', 'team', t) from team_members m
     where m.team_id = t and m.staff_id <> v.id and (p_staff_ids is null or m.staff_id = any(p_staff_ids));
  get diagnostics n = row_count;
  perform _log(v, t, 'notice', jsonb_build_object('c', n, 'b', left(b, 60)));
  return n;
end; $function$;

create or replace function public.admin_add_team(p_admin_id bigint, p_pin text, p_name text)
returns bigint
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; nid bigint; nm text := btrim(coalesce(p_name, ''));
begin
  v := _need_super(p_admin_id, p_pin);
  if char_length(nm) not between 1 and 20 then raise exception '이름은 1자부터 20자까지 적어 주세요'; end if;
  begin insert into teams(name) values (nm) returning id into nid;
  exception when unique_violation then raise exception '이미 쓰는 이름이에요'; end;
  perform _log(v, nid, 'team_add', jsonb_build_object('n', nm));
  return nid;
end; $function$;
-- 매장: 가린 채로 만들어요. 그 팀 직원에게는 바로 보여요. 코드와 순서는 서버가 정해요
create or replace function public.admin_add_store(p_admin_id bigint, p_pin text, p_team bigint, p_name text)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; nm text := btrim(coalesce(p_name, ''));
begin
  v := _need_super(p_admin_id, p_pin);
  if not exists (select 1 from teams where id = p_team) then raise exception '팀을 찾을 수 없습니다'; end if;
  if char_length(nm) not between 1 and 10 then raise exception '이름은 1자부터 10자까지 적어 주세요'; end if;
  -- 희망 답과 자리 표시에 쓰는 글자, 화면이 묶음 이름으로 쓰는 글자
  if nm in ('상관없음', '출근불가능', '가능', '불가능', '부족', '전체', '야간', '주간') then raise exception '쓸 수 없는 이름이에요'; end if;
  begin
    insert into stores(name, code, sort, color, hidden, team_id, updated_by)
      values (nm, 's' || encode(extensions.gen_random_bytes(5), 'hex'), (select coalesce(max(sort), 0) + 10 from stores), '#4b5563', true, p_team, v.id);
  exception when unique_violation then raise exception '이미 있는 매장이에요'; end;
  perform _log(v, p_team, 'store_add', jsonb_build_object('wp', nm));
end; $function$;
-- 잘못 만든 매장 지우기: 근무도 제출도 없을 때만
create or replace function public.admin_delete_store(p_admin_id bigint, p_pin text, p_name text)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; t bigint;
begin
  v := _need_super(p_admin_id, p_pin);
  select team_id into t from stores where name = p_name for update;
  if t is null then raise exception '매장을 찾을 수 없습니다'; end if;
  if exists (select 1 from shifts where workplace = p_name) or exists (select 1 from night_members where workplace = p_name) or exists (select 1 from night_days where workplace = p_name)
     or exists (select 1 from closures where workplace = p_name) or exists (select 1 from day_events where workplace = p_name) or exists (select 1 from closure_shift_backup where workplace = p_name)
     or exists (select 1 from submission_night_q where workplace = p_name) or exists (select 1 from submission_answers where choice = p_name) or exists (select 1 from shift_trash where row->>'workplace' = p_name) then
    raise exception '근무나 제출이 있는 매장은 지울 수 없어요'; end if;
  if not exists (select 1 from stores where team_id = t and name <> p_name and not hidden) and (select is_home from teams where id = t) then raise exception '보이는 매장이 하나는 있어야 해요'; end if;
  delete from day_short where workplace = p_name;
  delete from stores where name = p_name;
  perform _log(v, t, 'store_del', jsonb_build_object('wp', p_name));
end; $function$;

-- ── 6. 권한 ──
do $do$
declare r record;
begin
  for r in select p.oid::regprocedure::text f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('_log','_log_wp','_log_person','_trash','_untrash','_put_day','_put_night','_lock_days') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f); end loop;
  for r in select p.oid::regprocedure::text f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('admin_log','admin_set_assignments','admin_set_submit_until','admin_send_notice','admin_add_team','admin_add_store','admin_delete_store') loop
    execute format('revoke all on function %s from public', r.f);
    execute format('grant execute on function %s to anon, authenticated, service_role', r.f); end loop;
end $do$;
revoke all on public.team_month_view from public, anon, authenticated;
grant select on public.team_month_view to anon, authenticated;
notify pgrst, 'reload schema';
commit;
