-- v2 요일별 기본 인원 표 (2026-12-31)
-- 매장마다 요일 일곱 줄: 여는지, 주간 기본 인원, 야간 기본 인원. 모자란 수는 화면과 서버가 그때그때 셈해서 빈자리로 보여요.
-- 줄이 없는 매장은 예전과 똑같아요 (모두 열고 인원을 정하지 않은 것). 그래서 이 파일만 넣으면 아무것도 바뀌지 않아요.
--
-- 새로 생기는 것
--   표   store_week(요일별) · store_day_plan(하루만 다르게) · auto_slots(신청이 들어와 만든 빈 줄 번호)
--   뷰   rest_day_view(쉬는 요일의 날짜) · week_store_view(요일표를 쓰는 매장 이름). 손님도 읽어요. 인원 수는 나가지 않아요
--   함수 staff_day_plan · apply_open_slot (직원), admin_store_week · admin_set_store_week · admin_set_day_plan (관리자)
--   트리거 rest_day_block: 쉬는 요일에 근무 · 야간 · 야간 일정 · 희망을 넣지 못하게
-- 바뀌는 것: admin_set_day_off (쉬는 요일을 그날만 열고 닫기)
--
-- 어느 쪽이 이기나: 그날 휴무(closures) → 그날만 열기(store_day_plan.open) → 요일.
-- 쉬는 요일이어도 근무나 야간이 이미 있는 날은 쉬는 날로 치지 않아요. 여는 요일을 바꿔도 있던 근무가 화면에서 사라지지 않게
--
-- 먼저: supabase-v2-stores.sql, supabase-v2-store-logo.sql. 순서: 이 파일 → 화면
-- 적용: 한 트랜잭션이고 여러 번 돌려도 같아요. 되돌리기: 맨 끝의 주석 (화면을 먼저 되돌려요)

begin;
set local lock_timeout = '5s';

-- ── 1. 표 ──
create table if not exists public.store_week (
  workplace  text not null references public.stores(name) on update cascade on delete cascade,
  dow        smallint not null check (dow between 1 and 7),                 -- 1 월 … 7 일
  open       boolean not null default true,
  day_need   smallint check (day_need between 0 and 99),                    -- null = 정하지 않음
  night_need smallint check (night_need between 0 and 99),
  primary key (workplace, dow)
);
create table if not exists public.store_day_plan (
  work_date  date not null,
  workplace  text not null references public.stores(name) on update cascade on delete cascade,
  open       boolean not null default false,                                -- 쉬는 요일이지만 그날만 열기
  day_need   smallint check (day_need between 0 and 99),                    -- null = 요일 값
  night_need smallint check (night_need between 0 and 99),
  primary key (work_date, workplace)
);
create table if not exists public.auto_slots (
  shift_id bigint primary key references public.shifts(id) on delete cascade
);
alter table public.store_week enable row level security;
alter table public.store_day_plan enable row level security;
alter table public.auto_slots enable row level security;
revoke all on public.store_week, public.store_day_plan, public.auto_slots from public, anon, authenticated;

-- ── 2. 셈 ──
create or replace function public._rest_day(p_date date, p_workplace text)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from store_week w where w.workplace = p_workplace and w.dow = extract(isodow from p_date) and not w.open)
     and not exists (select 1 from store_day_plan p where p.work_date = p_date and p.workplace = p_workplace and p.open)
     and not exists (select 1 from shifts s where s.work_date = p_date and s.workplace = p_workplace)
     and not exists (select 1 from night_days n where n.work_date = p_date and n.workplace = p_workplace)
     and not exists (select 1 from night_members m where m.work_date = p_date and m.workplace = p_workplace);
$function$;

-- 빈자리를 직원에게 보여도 되는 달. 줄이 없는 앞날의 달은 아직 짜지 않은 달이에요
create or replace function public._need_month(p_date date)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select coalesce((select z.published from schedule_status z where z.ym = to_char(p_date, 'YYYY-MM')),
                  to_char(p_date, 'YYYY-MM') <= to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM'));
$function$;

-- 그날의 기본 인원. 쉬는 요일을 그날만 열었으면 그날 적은 수만 (없으면 정하지 않음)
create or replace function public._day_plan(p_from date, p_to date)
returns table(work_date date, workplace text, day_need integer, night_need integer, day_base integer, night_base integer)
language sql stable security definer set search_path to 'public' as $function$
  select d.d::date, s.name,
         coalesce(p.day_need, case when w.open then w.day_need end)::int, coalesce(p.night_need, case when w.open then w.night_need end)::int,
         case when w.open then w.day_need end::int, case when w.open then w.night_need end::int
    from generate_series(p_from::timestamp, least(p_to, p_from + 400)::timestamp, interval '1 day') d(d)
    cross join stores s
    left join store_week w on w.workplace = s.name and w.dow = extract(isodow from d.d)
    left join store_day_plan p on p.workplace = s.name and p.work_date = d.d::date
   where w.day_need is not null or w.night_need is not null or p.workplace is not null;
$function$;

-- 신청 때문에 만든 빈 줄 가운데 열린 신청이 없는 것을 지워요. 남겨 두면 쉬는 요일이 된 날이 계속 열려 있고, 인원을 비운 날에 빈자리로 남아요.
-- 줄을 먼저 잠그고 지워요: 그 사이 들어온 신청(apply_slot)이 줄과 같이 사라지지 않게
create or replace function public._prune_auto_slots(p_workplace text, p_date date default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  perform 1 from shifts s join auto_slots a on a.shift_id = s.id
   where s.workplace = p_workplace and (p_date is null or s.work_date = p_date) order by s.id for update of s;
  delete from shifts s using auto_slots a
   where a.shift_id = s.id and s.workplace = p_workplace and (p_date is null or s.work_date = p_date)
     and s.staff_id is null and s.guest_name is null
     and not exists (select 1 from slot_applications x where x.shift_id = s.id and x.status = 'open')
     and not exists (select 1 from swap_requests r where r.shift_id = s.id);
end; $function$;
revoke all on function public._rest_day(date, text), public._need_month(date), public._day_plan(date, date), public._prune_auto_slots(text, date) from public, anon, authenticated;

-- 쉬는 요일의 날짜 (앞뒤 400일). 공개 전 달은 근무가 있어도 손님 · 직원에게는 쉬는 날로만 보여요 (근무가 있다는 것이 새지 않게)
create or replace view public.rest_day_view with (security_barrier = true) as
  select d.d::date as work_date, w.workplace
    from store_week w
    join stores s on s.name = w.workplace
    cross join generate_series((current_date - 400)::timestamp, (current_date + 400)::timestamp, interval '1 day') d(d)
   where not w.open and w.dow = extract(isodow from d.d)
     and ((select _req_admin()) or not s.hidden)
     and not exists (select 1 from store_day_plan p where p.work_date = d.d::date and p.workplace = w.workplace and p.open)
     and not (((select _req_admin()) or not exists (select 1 from schedule_status z where z.ym = to_char(d.d, 'YYYY-MM') and not z.published))
              and (exists (select 1 from shifts x where x.work_date = d.d::date and x.workplace = w.workplace)
                or exists (select 1 from night_days n where n.work_date = d.d::date and n.workplace = w.workplace)
                or exists (select 1 from night_members m where m.work_date = d.d::date and m.workplace = w.workplace)));
revoke all on public.rest_day_view from public, anon, authenticated;
grant select on public.rest_day_view to anon, authenticated;

-- 요일표를 쓰는 매장 이름. 이 매장은 여는 날에 근무가 없으면 휴무가 아니라 아직 근무가 없는 날로 보여요. 인원 수는 나가지 않아요
create or replace view public.week_store_view with (security_barrier = true) as
  select s.name as workplace from stores s
   where ((select _req_admin()) or not s.hidden) and exists (select 1 from store_week w where w.workplace = s.name);
revoke all on public.week_store_view from public, anon, authenticated;
grant select on public.week_store_view to anon, authenticated;

-- ── 3. 쉬는 요일 막기 ──
create or replace function public._block_rest_day()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare d date; w text;
begin
  if tg_table_name = 'submission_answers' then
    if new.qkey !~ '^d:\d{4}-\d{2}-\d{2}$' then return new; end if;
    d := substr(new.qkey, 3)::date; w := new.choice;
  else
    d := new.work_date; w := new.workplace;
    if tg_op = 'UPDATE' and d = old.work_date and w = old.workplace then return new; end if;
  end if;
  if d is not null and w is not null and _rest_day(d, w) then
    raise exception '%은 % 쉬는 요일이에요', _md_label(d), w;
  end if;
  return new;
end; $function$;
revoke all on function public._block_rest_day() from public, anon, authenticated;
do $do$
declare t text;
begin
  foreach t in array array['shifts','night_days','night_members','submission_night_q','submission_answers'] loop
    execute format('drop trigger if exists rest_day_block on public.%I', t);
    execute format('create trigger rest_day_block before insert%s on public.%I for each row execute function public._block_rest_day()',
      case when t = 'submission_answers' then '' else ' or update of work_date, workplace' end, t);
  end loop;
end $do$;

-- ── 4. 직원 ──
-- 날짜별 기본 인원. 직원에게는 공개한 달만. auto_ids = 셈한 빈자리에 신청이 들어와 만든 줄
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
     where v.is_admin or (not _store_hidden(p.workplace) and _need_month(p.work_date))
     order by p.work_date, p.workplace;
end; $function$;

-- 셈한 빈자리에 신청: 이때 빈 줄 하나를 만들고(이미 만든 줄이 비어 있으면 그 줄에) 신청을 걸어요
create or replace function public.apply_open_slot(p_staff_id bigint, p_pin text, p_date date, p_workplace text)
returns bigint
language plpgsql security definer set search_path to 'public' as $function$
declare v staff; need int; have int; autos int; sid bigint;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  if p_date is null or not exists (select 1 from stores where name = p_workplace) or (not v.is_admin and (_store_hidden(p_workplace) or not _need_month(p_date))) then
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

-- ── 5. 관리자 ──
-- 요일 일곱 줄과, p_closed 요일(없으면 지금 쉬는 요일)에 오늘부터 남아 있는 근무 · 야간 · 희망 수
create or replace function public.admin_store_week(p_admin_id bigint, p_pin text, p_name text, p_closed integer[] default null)
returns json
language plpgsql stable security definer set search_path to 'public' as $function$
declare v staff; today date := ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date; off int[];
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if not exists (select 1 from stores where name = p_name) then raise exception '매장을 찾을 수 없습니다'; end if;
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

-- p_days: [{dow, open, day, night}] 일곱 줄을 통째로. 정하지 않은 요일은 줄을 남기지 않아요
create or replace function public.admin_set_store_week(p_admin_id bigint, p_pin text, p_name text, p_days jsonb)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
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

-- 하루만 다른 인원. null 이면 요일 값으로 돌아가요
create or replace function public.admin_set_day_plan(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_day integer, p_night integer)
returns void
language plpgsql security definer set search_path to 'public' as $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_date is null or not exists (select 1 from stores where name = p_workplace) then raise exception '근무지가 올바르지 않습니다'; end if;
  if p_day not between 0 and 99 or p_night not between 0 and 99 then raise exception '인원은 0명부터 99명까지 적어 주세요'; end if;
  perform pg_advisory_xact_lock(hashtext('admin_set_day_off:' || p_date || ':' || p_workplace));
  insert into store_day_plan(work_date, workplace, day_need, night_need) values (p_date, p_workplace, p_day, p_night)
    on conflict (work_date, workplace) do update set day_need = excluded.day_need, night_need = excluded.night_need;
  delete from store_day_plan where work_date = p_date and workplace = p_workplace and not open and day_need is null and night_need is null;
  perform _prune_auto_slots(p_workplace, p_date);
end; $function$;

do $do$
declare f text;
begin
  foreach f in array array['staff_day_plan(bigint, text, date, date)', 'apply_open_slot(bigint, text, date, text)', 'admin_store_week(bigint, text, text, integer[])',
                           'admin_set_store_week(bigint, text, text, jsonb)', 'admin_set_day_plan(bigint, text, date, text, integer, integer)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated, service_role', f);
  end loop;
end $do$;

-- 하루 휴무: 쉬는 요일이면 풀 때 그날만 여는 줄을 남기고, 다시 휴무로 하면 그 줄을 지워요. 나머지는 supabase-v2.sql 과 같아요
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
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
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
      from shifts where work_date = p_date;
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

notify pgrst, 'reload schema';
commit;

-- ── 되돌리기 (화면을 먼저 되돌린 뒤) ──
-- 신청으로 생긴 빈 줄은 보통 빈 자리로 남아요. 쉬는 요일과 기본 인원은 지워져요. admin_set_day_off 는 supabase-v2.sql 의 것으로 다시 만들어요
