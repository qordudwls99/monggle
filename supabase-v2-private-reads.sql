-- v2 공개 전 달 · 제출 답 · 대타를 로그인 없이 읽지 못하게 (2026-12-30 작성)
-- 지금까지는 화면에서만 가렸고, 공개 키로 API 를 부르면 누구나 읽을 수 있었어요.
--
-- 바뀌는 것 (표와 쓰는 함수는 그대로)
--   1) 근무 · 휴무 · 이벤트 · 야간 · 야간 멤버 · 빈자리 신청 뷰: 공개 전 달은 관리자에게만
--   2) 대타 · 대타 댓글 · 빈자리 신청 · 야간 문항 뷰: 로그인한 직원만
--   3) 제출 답 뷰: 관리자만. 본인 답은 my_submission 으로 읽어요
--   4) staff_day_shorts: 공개 전 달의 부족 표시는 관리자에게만
--   5) 앞으로의 달은 상태 줄이 없으면 공개 전. 관리자가 「공개하기」를 눌러야 보여요 (지난 달과 _open_until() 까지는 줄이 없어도 공개)
--   6) submit_shift: 야간 문항을 못 받은 옛 화면에서 다시 제출해도 냈던 야간 답은 그대로
--   7) 같은 사람을 같은 날 같은 매장에 두 번 넣지 못해요. 토큰을 안 보내는 옛 화면의 관리자에게는 공개 전 달이 비어 보여서 또 넣을 수 있어요
--   8) 사진 보관함(avatars)의 파일 목록을 아무도 못 읽어요. 올리기와 공개 주소로 보기는 그대로예요 (공개 버킷이라 이 정책을 안 봐요)
-- 직원이 보는 화면은 그대로예요. 공개 전 달은 화면에서도 이미 숨겼고, 제출(본인 답 · 야간 문항)과 대타 게시판은 로그인해서 읽어요.
--
-- 먼저 있어야 하는 것
--   supabase-v2-stores.sql (_req_admin, 매장 가리기), supabase-v2-store-week.sql (요일별 기본 인원). 없으면 멈춰요
--   로그인한 직원이 x-moe-token 을 보내는 화면. 화면이 나가고 며칠 뒤에 넣어요. 옛 화면이 열린 채면 대타와 야간 문항이 비어 보여요
--   넣기 직전에 관리자들이 화면을 새로고침해야 해요
--
-- 적용: 파일 전체가 한 트랜잭션이에요. 여러 번 돌려도 같아요.
-- 되돌리기: supabase-v2-stores.sql 을 다시 돌리면 읽기 막기(1~4)와 6)이 풀려요. 5) 7) 8)은 남고, 매장 가리기는 그대로예요. 통째로 되돌리려면 배포 스크립트의 rollback 으로.
--           거꾸로, 이 파일을 넣은 뒤에 그 파일을 다시 돌리면 이 파일도 다시 돌려야 해요.

begin;
set local lock_timeout = '5s';

do $do$ begin
  if to_regprocedure('public._req_admin()') is null then raise exception 'supabase-v2-stores.sql 을 먼저 넣어 주세요'; end if;
  if to_regclass('public.store_week') is null then raise exception 'supabase-v2-store-week.sql 을 먼저 넣어 주세요'; end if;
end $do$;

-- 로그인한 사람의 세션 토큰이 머리글에 있을 때만 true (관리자 포함)
create or replace function public._req_staff()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from staff_sessions ss
     where ss.token_hash = _token_hash(nullif(current_setting('request.headers', true), '')::json ->> 'x-moe-token'));
$function$;
revoke all on function public._req_staff() from public;
grant execute on function public._req_staff() to anon, authenticated, service_role;   -- 뷰를 읽는 사람이 부르는 것이라 필요해요

-- 상태 줄이 없는 달: 여기까지는 공개, 그 뒤는 공개 전. 이 파일을 쓸 때 근무가 있던 마지막 달이에요
create or replace function public._open_until() returns text language sql immutable as $function$ select '2027-01'::text $function$;
revoke all on function public._open_until() from public;
grant execute on function public._open_until() to anon, authenticated, service_role;   -- 뷰를 읽는 사람이 부르는 것이라 필요해요

-- 화면이 읽는 달 상태: 줄이 없는 앞으로의 달도 「공개 전」 한 줄로 내려요 (화면은 줄이 없으면 공개로 봐요)
create or replace view public.schedule_status_view with (security_barrier = true) as
  select ym, published, submit_open from schedule_status
  union all
  select m.ym, false, false
    from (select to_char(d, 'YYYY-MM') as ym from generate_series((_open_until() || '-01')::timestamp + interval '1 month',
            date_trunc('month', now() at time zone 'Asia/Seoul') + interval '24 months', interval '1 month') d) m
   where not exists (select 1 from schedule_status s where s.ym = m.ym);

create or replace view public.shift_view with (security_barrier = true) as
  select sh.id, sh.work_date, sh.workplace, sh.start_time, sh.end_time, sh.status, sh.memo, sh.staff_id,
         st.name as staff_name, sh.guest_name, coalesce(st.name, sh.guest_name) as display_name,
         (sh.staff_id is null and sh.guest_name is not null and sh.show_guest) as is_guest,
         st.instagram as staff_instagram, st.avatar_url as staff_avatar, sh.show_guest
    from shifts sh left join staff st on st.id = sh.staff_id
   where (select _req_admin()) or (sh.workplace not in (select s.name from stores s where s.hidden)
         and (to_char(sh.work_date, 'YYYY-MM') in (select ym from schedule_status where published)
              or (to_char(sh.work_date, 'YYYY-MM') <= _open_until() and to_char(sh.work_date, 'YYYY-MM') not in (select ym from schedule_status where not published))));

create or replace view public.closure_view with (security_barrier = true) as
  select c.work_date, c.workplace from closures c
   where (select _req_admin()) or (c.workplace not in (select s.name from stores s where s.hidden)
         and (to_char(c.work_date, 'YYYY-MM') in (select ym from schedule_status where published)
              or (to_char(c.work_date, 'YYYY-MM') <= _open_until() and to_char(c.work_date, 'YYYY-MM') not in (select ym from schedule_status where not published))));

create or replace view public.day_event_view with (security_barrier = true) as
  select e.work_date, e.workplace, e.event from day_events e
   where (select _req_admin()) or (e.workplace not in (select s.name from stores s where s.hidden)
         and (to_char(e.work_date, 'YYYY-MM') in (select ym from schedule_status where published)
              or (to_char(e.work_date, 'YYYY-MM') <= _open_until() and to_char(e.work_date, 'YYYY-MM') not in (select ym from schedule_status where not published))));

create or replace view public.night_view with (security_barrier = true) as
  select n.work_date, n.workplace, n.hours from night_days n
   where (select _req_admin()) or (n.workplace not in (select s.name from stores s where s.hidden)
         and (to_char(n.work_date, 'YYYY-MM') in (select ym from schedule_status where published)
              or (to_char(n.work_date, 'YYYY-MM') <= _open_until() and to_char(n.work_date, 'YYYY-MM') not in (select ym from schedule_status where not published))));

create or replace view public.night_member_view with (security_barrier = true) as
  select nm.id, nm.work_date, nm.workplace, nm.staff_id, coalesce(st.name, nm.member_name) as member_name,
         st.avatar_url as avatar, st.instagram, (nm.staff_id is null and nm.show_guest) as is_guest,
         nm.show_guest, nm.start_time, nm.end_time
    from night_members nm left join staff st on st.id = nm.staff_id
   where (select _req_admin()) or (nm.workplace not in (select s.name from stores s where s.hidden)
         and (to_char(nm.work_date, 'YYYY-MM') in (select ym from schedule_status where published)
              or (to_char(nm.work_date, 'YYYY-MM') <= _open_until() and to_char(nm.work_date, 'YYYY-MM') not in (select ym from schedule_status where not published))))
   order by nm.id;

create or replace view public.application_view with (security_barrier = true) as
  select a.id, a.shift_id, a.applicant_id, st.name as applicant_name, sh.work_date, sh.workplace
    from slot_applications a join staff st on st.id = a.applicant_id join shifts sh on sh.id = a.shift_id
   where a.status = 'open' and ((select _req_admin()) or ((select _req_staff()) and sh.workplace not in (select s.name from stores s where s.hidden)
         and (to_char(sh.work_date, 'YYYY-MM') in (select ym from schedule_status where published)
              or (to_char(sh.work_date, 'YYYY-MM') <= _open_until() and to_char(sh.work_date, 'YYYY-MM') not in (select ym from schedule_status where not published)))));

create or replace view public.swap_view with (security_barrier = true) as
  select sw.id, sw.shift_id, sw.status, sw.reason, sw.created_at, sw.requester_id, rq.name as requester_name,
         sw.taker_id, tk.name as taker_name, sh.work_date, sh.workplace, sh.start_time, sh.end_time
    from swap_requests sw join shifts sh on sh.id = sw.shift_id
    join staff rq on rq.id = sw.requester_id left join staff tk on tk.id = sw.taker_id
   where (select _req_admin()) or ((select _req_staff()) and sh.workplace not in (select s.name from stores s where s.hidden));

create or replace view public.swap_comment_view with (security_barrier = true) as
  select c.id, c.request_id, c.author_id, coalesce(st.name, '(삭제됨)') as author_name, st.avatar_url as avatar, c.body, c.created_at
    from swap_comments c left join staff st on st.id = c.author_id
   where (select _req_admin()) or ((select _req_staff()) and c.request_id not in (
         select r.id from swap_requests r join shifts sh on sh.id = r.shift_id join stores s on s.name = sh.workplace where s.hidden))
   order by c.created_at;

create or replace view public.submission_night_view with (security_barrier = true) as
  select q.id, q.ym, q.label, q.sort, q.workplace, q.work_date, q.hours from submission_night_q q
   where (select _req_admin()) or ((select _req_staff()) and coalesce(q.workplace, '') not in (select s.name from stores s where s.hidden));

create or replace view public.submission_answer_view with (security_barrier = true) as
  select a.staff_id, s.name as staff_name, a.ym, a.qkey, a.choice
    from submission_answers a join staff s on s.id = a.staff_id
   where (select _req_admin());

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
  return query select d.work_date, d.workplace from day_short d
    where d.work_date between p_from and p_to
      and (v.is_admin or (not _store_hidden(d.workplace)
           and (to_char(d.work_date, 'YYYY-MM') in (select ym from schedule_status where published)
              or (to_char(d.work_date, 'YYYY-MM') <= _open_until() and to_char(d.work_date, 'YYYY-MM') not in (select ym from schedule_status where not published))))) order by d.work_date, d.workplace;
end; $function$;

CREATE OR REPLACE FUNCTION public.submit_shift(p_staff_id bigint, p_pin text, p_ym text, p_answers jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; n int;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  if not exists (select 1 from schedule_status where ym = p_ym and submit_open) then
    raise exception '지금은 제출 기간이 아니에요';
  end if;
  -- 가린 매장과 없는 이름은 같은 오류
  if exists (select 1 from jsonb_array_elements(p_answers) e
              where coalesce(e->>'choice','') not in ('', '상관없음', '출근불가능', '가능', '불가능')
                and not exists (select 1 from stores s where s.name = e->>'choice' and not s.hidden)) then
    raise exception '근무지가 올바르지 않습니다';
  end if;
  -- 다시 가려진 매장에 냈던 답은 본인에게 안 보이니, 다시 제출해도 지우지 않아요 (같은 칸을 새로 골랐을 때만 바뀜)
  -- 야간 문항을 못 받은 옛 화면은 야간 답을 하나도 안 보내요. 그때는 냈던 야간 답을 그대로 둬요 (새 화면은 지운 문항도 빈 값으로 보내요)
  delete from submission_answers a where a.staff_id = p_staff_id and a.ym = p_ym
    and (a.qkey not like 'n:%' or exists (select 1 from jsonb_array_elements(p_answers) e where e->>'qkey' like 'n:%'))
    and (exists (select 1 from jsonb_array_elements(p_answers) e where e->>'qkey' = a.qkey and coalesce(e->>'choice','') <> '')
         or not (_store_hidden(a.choice)
                 or exists (select 1 from submission_night_q q where a.qkey = 'n:' || q.id and _store_hidden(q.workplace))));
  insert into submission_answers(staff_id, ym, qkey, choice)
    select p_staff_id, p_ym, e->>'qkey', e->>'choice'
    from jsonb_array_elements(p_answers) e
    where coalesce(e->>'choice','') <> ''
      -- 없는 야간 문항과 가린 매장의 문항은 똑같이 빼요. 받아 두면 my_submission 과 견줘 개수를 알 수 있어요
      and (e->>'qkey' not like 'n:%'
           or exists (select 1 from submission_night_q q where 'n:' || q.id = e->>'qkey' and not _store_hidden(q.workplace)));
  get diagnostics n = row_count;
  return n;
end; $function$;

-- 처음 공개할 때도 알리고, 줄이 없던 앞으로의 달에 제출을 열어도 공개되지 않게
create or replace function public.admin_set_published(p_admin_id bigint, p_pin text, p_ym text, p_pub boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v staff; v_prev boolean;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  v_prev := coalesce((select published from schedule_status where ym = p_ym), p_ym <= _open_until());
  insert into schedule_status(ym, published, updated_at) values (p_ym, p_pub, now())
    on conflict (ym) do update set published = excluded.published, updated_at = now();
  if p_pub and v_prev is false then
    perform _add_notifications(
      array(select s.id from staff s where s.pin is not null and s.id <> p_admin_id),
      'schedule_published', '스케줄 공개',
      _ym_label(p_ym) || ' 스케줄이 공개됐어요',
      jsonb_build_object('tab','schedule','ym',p_ym));
  end if;
end; $function$;

create or replace function public.admin_set_submit_open(p_admin_id bigint, p_pin text, p_ym text, p_open boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  insert into schedule_status(ym, published, submit_open, updated_at) values (p_ym, p_ym <= _open_until(), p_open, now())
    on conflict (ym) do update set submit_open = excluded.submit_open, updated_at = now();
end; $function$;

-- 같은 사람 · 같은 날 · 같은 매장은 한 번만. 어느 함수로 넣어도 막혀요. 이미 있던 겹친 줄은 그대로 둬요
create or replace function public._shift_once()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare dup boolean; hint text := '';
begin
  if new.staff_id is null then return new; end if;
  if tg_op = 'UPDATE' then
    if new.staff_id is not distinct from old.staff_id and new.work_date = old.work_date and new.workplace = old.workplace then return new; end if;
  end if;
  -- 두 사람이 동시에 넣어도 하나만
  perform pg_advisory_xact_lock(hashtext(tg_table_name || ':' || new.staff_id || ':' || new.work_date || ':' || new.workplace));
  if tg_table_name = 'shifts' then
    -- 휴무를 풀며 되살리는 줄은 원래 있던 그대로
    if exists (select 1 from closure_shift_backup b where b.shift_id = new.id) then return new; end if;
    -- 시작 시간을 둘 다 적었고 서로 다르면 나눠 서는 근무라 돼요
    select exists (select 1 from shifts x where x.staff_id = new.staff_id and x.work_date = new.work_date and x.workplace = new.workplace and x.id <> new.id
      and not (coalesce(x.start_time, '') <> '' and coalesce(new.start_time, '') <> '' and x.start_time <> new.start_time)) into dup;
    -- 어느 한쪽의 시작 시간이 비어 있으면 나눠 서는 근무인지 알 수 없어요
    if dup and (coalesce(new.start_time, '') = '' or exists (select 1 from shifts x where x.staff_id = new.staff_id and x.work_date = new.work_date and x.workplace = new.workplace and x.id <> new.id and coalesce(x.start_time, '') = '')) then
      hint := '. 나눠 서면 두 근무의 시작 시간을 모두 적어 주세요'; end if;
  else
    select exists (select 1 from night_members x where x.staff_id = new.staff_id and x.work_date = new.work_date and x.workplace = new.workplace and x.id <> new.id) into dup;
  end if;
  if dup then raise exception '% %에 이미 들어가 있어요%', _md_label(new.work_date), new.workplace, hint; end if;
  return new;
end; $function$;
revoke all on function public._shift_once() from public, anon, authenticated;
create or replace trigger shifts_once before insert or update of staff_id, work_date, workplace on public.shifts for each row execute function public._shift_once();
create or replace trigger night_members_once before insert or update of staff_id, work_date, workplace on public.night_members for each row execute function public._shift_once();

-- 한꺼번에 가져오기: 겹치는 줄 하나 때문에 전체가 취소되지 않게. 뺀 줄 수는 skipped
CREATE OR REPLACE FUNCTION public.admin_import_shifts(p_admin_id bigint, p_pin text, p_workplace text, p_rows jsonb, p_replace boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; e jsonb; sid bigint; nm text; d date; cnt int := 0; created int := 0; skipped int := 0; mind date; maxd date;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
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

-- 요일별 기본 인원(supabase-v2-store-week.sql)도 줄이 없는 앞으로의 달을 공개 전으로 봐요
create or replace function public._need_month(p_date date)
returns boolean language sql stable security definer set search_path to 'public' as $function$
  select coalesce((select z.published from schedule_status z where z.ym = to_char(p_date, 'YYYY-MM')),
                  to_char(p_date, 'YYYY-MM') <= _open_until());
$function$;
create or replace view public.rest_day_view with (security_barrier = true) as
  select d.d::date as work_date, w.workplace
    from store_week w
    join stores s on s.name = w.workplace
    cross join generate_series((current_date - 400)::timestamp, (current_date + 400)::timestamp, interval '1 day') d(d)
   where not w.open and w.dow = extract(isodow from d.d)
     and ((select _req_admin()) or not s.hidden)
     and not exists (select 1 from store_day_plan p where p.work_date = d.d::date and p.workplace = w.workplace and p.open)
     and not (((select _req_admin()) or coalesce((select z.published from schedule_status z where z.ym = to_char(d.d, 'YYYY-MM')), to_char(d.d, 'YYYY-MM') <= _open_until()))
              and (exists (select 1 from shifts x where x.work_date = d.d::date and x.workplace = w.workplace)
                or exists (select 1 from night_days n where n.work_date = d.d::date and n.workplace = w.workplace)
                or exists (select 1 from night_members m where m.work_date = d.d::date and m.workplace = w.workplace)));

-- 사진 목록: 화면은 올리기(insert)와 공개 주소만 써요. 덮어쓰기(upsert)는 원래도 막혀 있어요
drop policy if exists avatars_read on storage.objects;

-- 뷰는 읽기만 (create or replace 는 권한을 그대로 두지만 한 번 더 맞춰요)
do $do$
declare t text;
begin
  foreach t in array array['shift_view','closure_view','day_event_view','night_view','night_member_view','application_view',
                           'swap_view','swap_comment_view','submission_night_view','submission_answer_view','schedule_status_view'] loop
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
  end loop;
end $do$;

notify pgrst, 'reload schema';
commit;
