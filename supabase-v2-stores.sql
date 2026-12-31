-- v2 매장 목록과 가리기 (2026-12-30)
-- 매장 목록을 DB 로 옮기고, 매장마다 가리기를 켜고 꺼요. 가린 매장은 관리자만 읽어요.
--
-- 바뀌는 것
--   1) stores 표 + store_view. 근무 자료 7개 표의 workplace 가 stores(name) 을 가리켜요 (세 이름만 받던 CHECK 는 뺌)
--   2) 공개 뷰 10개가 가린 매장 줄을 빼요. 관리자 화면은 요청 머리글 x-moe-token 에 세션 토큰을 실어 보내고 _req_admin() 이 확인해요
--      머리글이 없거나 틀리면 가려진 쪽이 기본이에요. 그래서 옛 화면은 관리자에게도 가린 매장이 안 보여요 (깨지지는 않아요)
--   3) 직원이 부르는 함수는 가린 매장을 '없는 번호'와 똑같이 다뤄요. 알림도 가린 매장 것은 일반 직원에게 만들지 않아요
--   4) 관리자 함수: admin_set_store_hidden, admin_update_store
--      직원 이름표(staff_directory)는 가린 매장에만 근무가 있는 직원을 빼요
--   5) 공개 뷰 11개의 쓰기 권한을 거둬요. 단순 뷰는 자동으로 고칠 수 있어서 로그인 없이도 쓸 수 있었어요
--
-- notify 함수도 같이 올려요 (댓글 푸시가 가린 매장 글이면 보내지 않게). 순서: 이 파일 → notify → 화면
-- 적용: 파일 전체가 한 트랜잭션이에요. 여러 번 돌려도 같아요. 시험은 맨 끝 commit 을 rollback 으로 바꿔서.
-- 되돌리기: 화면만 되돌리면 돼요. 뷰를 예전으로 돌리면 가린 매장이 드러나니 가린 매장이 있는 동안에는 돌리지 않아요.

begin;
set local lock_timeout = '5s';   -- 표를 못 잡으면 화면을 세워 두지 말고 멈춰요

-- ── 1. 매장 ──
create table if not exists public.stores (
  name       text primary key check (name = btrim(name) and char_length(name) between 1 and 10),
  code       text not null unique check (code ~ '^[a-z][a-z0-9-]{1,19}$'),            -- data-theme, 그림 파일 이름
  floor      text check (floor is null or char_length(floor) between 1 and 6),         -- '3층'. 없으면 null
  sort       integer not null,                                                         -- 작은 수가 위
  color      text not null check (color ~ '^#[0-9a-f]{6}$'),                           -- 흰 글자가 읽히는 진한 색
  instagram  text check (instagram is null or char_length(instagram) between 1 and 200),
  logo_url   text check (logo_url is null or logo_url ~ '^https://'),                  -- 없으면 첫 글자
  night      boolean not null default false,
  hidden     boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by bigint
);
alter table public.stores enable row level security;
revoke all on table public.stores from public, anon, authenticated;

insert into public.stores(name, code, floor, sort, color, instagram, night, hidden) values
  ('데빌',   'devil',   '3층', 10, '#26211f', 'https://www.instagram.com/moemoekyung_devil/',    true,  false),
  ('메이드', 'maid',    '2층', 20, '#d94079', 'https://www.instagram.com/moemoekyung_maidcafe/', false, false),
  ('마츠리', 'matsuri', '1층', 30, '#e0452e', 'https://www.instagram.com/moemoekyung_maturi/',   false, false)
on conflict (name) do nothing;

alter table public.shifts    drop constraint if exists shifts_workplace_check;
alter table public.day_short drop constraint if exists day_short_workplace_check;
do $do$
declare t text;
begin
  foreach t in array array['shifts','closures','day_events','night_days','night_members','day_short','submission_night_q'] loop
    if not exists (select 1 from pg_constraint where conrelid = format('public.%I', t)::regclass and conname = t || '_workplace_fkey') then
      execute format('alter table public.%I add constraint %I foreign key (workplace) references public.stores(name)', t, t || '_workplace_fkey');
    end if;
  end loop;
end $do$;

-- ── 2. 누가 읽나 ──
-- 관리자 세션 토큰이 머리글에 있을 때만 true. 뷰에서 (select _req_admin()) 으로 질의마다 한 번만 불러요
create or replace function public._req_admin()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1 from staff_sessions ss join staff s on s.id = ss.staff_id
     where s.is_admin
       and ss.token_hash = _token_hash(nullif(current_setting('request.headers', true), '')::json ->> 'x-moe-token'));
$function$;
revoke all on function public._req_admin() from public;
grant execute on function public._req_admin() to anon, authenticated, service_role;   -- 뷰를 읽는 사람이 부르는 것이라 필요해요

create or replace function public._store_hidden(p_name text)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (select 1 from stores s where s.name = p_name and s.hidden);
$function$;
revoke all on function public._store_hidden(text) from public, anon, authenticated;

create or replace view public.store_view with (security_barrier = true) as
  select s.name, s.code, s.floor, s.sort, s.color, s.instagram, s.logo_url, s.night, s.hidden
    from stores s
   where not s.hidden or (select _req_admin());

-- 근무가 모두 가린 매장인 직원. 휴무로 치워 둔 근무(closure_shift_backup)도 근무로 쳐요.
-- 다른 뷰와 함수가 안에서만 읽어요 (아래에서 권한을 모두 거둬요)
create or replace view public._hidden_only_staff as
  select x.staff_id
    from (select staff_id, workplace from shifts
          union all select staff_id, workplace from night_members
          union all select nullif(shift_row->>'staff_id', '')::bigint, workplace from closure_shift_backup) x
    left join stores s on s.name = x.workplace
   where x.staff_id is not null
   group by x.staff_id
  having bool_and(coalesce(s.hidden, false));
revoke all on public._hidden_only_staff from public, anon, authenticated;

-- 뷰: 열은 그대로, 가린 매장 줄만 빼요

create or replace view public.shift_view with (security_barrier = true) as
  select sh.id, sh.work_date, sh.workplace, sh.start_time, sh.end_time, sh.status, sh.memo, sh.staff_id,
         st.name as staff_name, sh.guest_name, coalesce(st.name, sh.guest_name) as display_name,
         (sh.staff_id is null and sh.guest_name is not null and sh.show_guest) as is_guest,
         st.instagram as staff_instagram, st.avatar_url as staff_avatar, sh.show_guest
    from shifts sh left join staff st on st.id = sh.staff_id
   where (select _req_admin()) or sh.workplace not in (select s.name from stores s where s.hidden);

create or replace view public.closure_view with (security_barrier = true) as
  select c.work_date, c.workplace from closures c
   where (select _req_admin()) or c.workplace not in (select s.name from stores s where s.hidden);

create or replace view public.day_event_view with (security_barrier = true) as
  select e.work_date, e.workplace, e.event from day_events e
   where (select _req_admin()) or e.workplace not in (select s.name from stores s where s.hidden);

create or replace view public.night_view with (security_barrier = true) as
  select n.work_date, n.workplace, n.hours from night_days n
   where (select _req_admin()) or n.workplace not in (select s.name from stores s where s.hidden);

create or replace view public.night_member_view with (security_barrier = true) as
  select nm.id, nm.work_date, nm.workplace, nm.staff_id, coalesce(st.name, nm.member_name) as member_name,
         st.avatar_url as avatar, st.instagram, (nm.staff_id is null and nm.show_guest) as is_guest,
         nm.show_guest, nm.start_time, nm.end_time
    from night_members nm left join staff st on st.id = nm.staff_id
   where (select _req_admin()) or nm.workplace not in (select s.name from stores s where s.hidden)
   order by nm.id;

create or replace view public.application_view with (security_barrier = true) as
  select a.id, a.shift_id, a.applicant_id, st.name as applicant_name, sh.work_date, sh.workplace
    from slot_applications a join staff st on st.id = a.applicant_id join shifts sh on sh.id = a.shift_id
   where a.status = 'open' and ((select _req_admin()) or sh.workplace not in (select s.name from stores s where s.hidden));

create or replace view public.swap_view with (security_barrier = true) as
  select sw.id, sw.shift_id, sw.status, sw.reason, sw.created_at, sw.requester_id, rq.name as requester_name,
         sw.taker_id, tk.name as taker_name, sh.work_date, sh.workplace, sh.start_time, sh.end_time
    from swap_requests sw join shifts sh on sh.id = sw.shift_id
    join staff rq on rq.id = sw.requester_id left join staff tk on tk.id = sw.taker_id
   where (select _req_admin()) or sh.workplace not in (select s.name from stores s where s.hidden);

create or replace view public.swap_comment_view with (security_barrier = true) as
  select c.id, c.request_id, c.author_id, coalesce(st.name, '(삭제됨)') as author_name, st.avatar_url as avatar, c.body, c.created_at
    from swap_comments c left join staff st on st.id = c.author_id
   where (select _req_admin()) or c.request_id not in (
         select r.id from swap_requests r join shifts sh on sh.id = r.shift_id join stores s on s.name = sh.workplace where s.hidden)
   order by c.created_at;

create or replace view public.submission_night_view with (security_barrier = true) as
  select q.id, q.ym, q.label, q.sort, q.workplace, q.work_date, q.hours from submission_night_q q
   where (select _req_admin()) or coalesce(q.workplace, '') not in (select s.name from stores s where s.hidden);

create or replace view public.submission_answer_view with (security_barrier = true) as
  select a.staff_id, s.name as staff_name, a.ym, a.qkey, a.choice
    from submission_answers a join staff s on s.id = a.staff_id
   where (select _req_admin()) or (
         a.choice not in (select x.name from stores x where x.hidden)
         and a.qkey not in (select 'n:' || q.id from submission_night_q q join stores x on x.name = q.workplace where x.hidden)
         and a.staff_id not in (select h.staff_id from _hidden_only_staff h));

-- 뷰는 읽기만. store_view 는 새로 만든 것이라 권한을 여기서 정해요
do $do$
declare t text;
begin
  foreach t in array array['store_view','shift_view','closure_view','day_event_view','night_view','night_member_view','application_view',
                           'swap_view','swap_comment_view','submission_night_view','submission_answer_view','schedule_status_view'] loop
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
  end loop;
end $do$;
-- 앞으로 만드는 표 · 뷰도 읽기만 (쓰기는 함수로만 해요)
alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated;

-- ── 3. 직원이 부르는 함수: 가린 매장 = 없는 번호 ──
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
  if sh.id is null or (not v.is_admin and _store_hidden(sh.workplace)) then raise exception '근무를 찾을 수 없습니다'; end if;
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
  if sh.id is null or (not v.is_admin and _store_hidden(sh.workplace)) then raise exception '근무를 찾을 수 없습니다'; end if;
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
  if req.id is null or (not v.is_admin and exists (select 1 from shifts x where x.id = req.shift_id and _store_hidden(x.workplace))) then raise exception '요청을 찾을 수 없습니다'; end if;
  -- v2: 근무 행을 먼저 잠그고(알림용 읽기 겸) 요청 행을 잠가 다시 읽음 → 동시 수락은 두 번째가 '이미 처리된 요청이에요'
  select * into sh from shifts where id = req.shift_id for update;
  select * into req from swap_requests where id = p_request_id for update;
  if req.id is null then raise exception '요청을 찾을 수 없습니다'; end if;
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
  if req.id is null or (not v.is_admin and exists (select 1 from shifts x where x.id = req.shift_id and _store_hidden(x.workplace))) then raise exception '요청을 찾을 수 없습니다'; end if;
  if req.status <> 'open' then raise exception '이미 처리된 요청이에요'; end if;
  if req.requester_id <> p_staff_id and not v.is_admin then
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
                  where r.id = p_request_id and (v.is_admin or not _store_hidden(sh.workplace))) then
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
   where c0.id = p_id and (v.is_admin or not _store_hidden(sh.workplace));
  if c.id is null then return; end if;
  if c.author_id <> p_staff_id and not v.is_admin then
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
        and (v.is_admin or not _store_hidden(workplace));
  elsif p_kind = 'night' then
    update night_members set start_time = s, end_time = e
      where id = p_id and staff_id = v.id and work_date >= today
        and (v.is_admin or not _store_hidden(workplace));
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
  return query select d.work_date, d.workplace from day_short d
    where d.work_date between p_from and p_to
      and (v.is_admin or not _store_hidden(d.workplace)) order by d.work_date, d.workplace;
end; $function$;

CREATE OR REPLACE FUNCTION public.my_submission(p_staff_id bigint, p_pin text, p_ym text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  return coalesce((select json_agg(json_build_object('qkey', qkey, 'choice', choice))
    from submission_answers a where a.staff_id = p_staff_id and a.ym = p_ym
      and not _store_hidden(a.choice)
      and not exists (select 1 from submission_night_q q where a.qkey = 'n:' || q.id and _store_hidden(q.workplace))), '[]'::json);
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
  delete from submission_answers a where a.staff_id = p_staff_id and a.ym = p_ym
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
       and (v.is_admin or not _store_hidden(n.link->>'workplace'))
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
     and (v.is_admin or not _store_hidden(link->>'workplace'))
     and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end; $function$;

-- 가린 매장 알림은 관리자에게만 만들어요. 푸시(notify)는 이 줄을 읽어 보내므로 같이 막혀요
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
              and (s.is_admin or not _store_hidden(p_link->>'workplace')));
    get diagnostics n = row_count;
  exception when others then
    raise warning '_add_notifications(%) failed: %', p_kind, sqlerrm;
    n := 0;
  end;
  return n;
end; $function$;

-- 공개 직원 이름표: 가린 매장에만 근무가 있는 직원은 빼요. 관리자는 admin_staff_directory 를 써요
create or replace function public.staff_directory()
returns table(id bigint, name text, is_admin boolean, has_pin boolean, locked boolean, pin_temp boolean)
language sql
security definer
set search_path to 'public'
as $function$
  select st.id, st.name, st.is_admin, null::boolean, null::boolean, null::boolean
    from staff st
   where st.id not in (select h.staff_id from _hidden_only_staff h)
   order by st.name;
$function$;

-- ── 4. 관리자 함수 ──
-- 한 사람 하루 배정: 옛 화면은 가린 매장을 못 보니 가린 매장 근무를 지우지 않아요. 새 화면은 p_all 을 보내요
drop function if exists public.admin_set_assignment(bigint, text, date, bigint, text);
CREATE OR REPLACE FUNCTION public.admin_set_assignment(p_admin_id bigint, p_pin text, p_date date, p_staff_id bigint, p_workplace text, p_all boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  delete from shifts where work_date = p_date and staff_id = p_staff_id
    and (p_all or not _store_hidden(workplace) or workplace = p_workplace);
  if coalesce(trim(p_workplace),'') <> '' then
    insert into shifts(work_date, workplace, start_time, end_time, staff_id)
      values (p_date, p_workplace, '', '', p_staff_id);
  end if;
end; $function$;

revoke all on function public.admin_set_assignment(bigint, text, date, bigint, text, boolean) from public;
grant execute on function public.admin_set_assignment(bigint, text, date, bigint, text, boolean) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_import_shifts(p_admin_id bigint, p_pin text, p_workplace text, p_rows jsonb, p_replace boolean DEFAULT false)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; e jsonb; sid bigint; nm text; d date; cnt int := 0; created int := 0; mind date; maxd date;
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
    insert into shifts(work_date, workplace, start_time, end_time, staff_id, memo)
      values (d, p_workplace, e->>'s', e->>'e', sid, nullif(e->>'memo',''));
    cnt := cnt + 1;
  end loop;
  return json_build_object('inserted', cnt, 'new_staff', created, 'from', mind, 'to', maxd);
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_set_day_short(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_on boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if not exists (select 1 from stores where name = p_workplace) then raise exception '근무지가 올바르지 않습니다'; end if;
  if coalesce(p_on, false) then
    insert into day_short(work_date, workplace) values (p_date, p_workplace) on conflict do nothing;
  else
    delete from day_short where work_date = p_date and workplace = p_workplace;
  end if;
end; $function$;

create or replace function public.admin_set_store_hidden(p_admin_id bigint, p_pin text, p_name text, p_hidden boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_hidden is null then raise exception '가릴지 보일지 골라 주세요'; end if;
  -- 두 사람이 동시에 가려도 보이는 매장이 하나는 남게 순서를 세워요
  perform pg_advisory_xact_lock(hashtext('admin_set_store_hidden'));
  if p_hidden and not exists (select 1 from stores where not hidden and name <> p_name) then
    raise exception '보이는 매장이 하나는 있어야 해요'; end if;
  update stores set hidden = p_hidden, updated_at = now(), updated_by = v.id where name = p_name;
  if not found then raise exception '매장을 찾을 수 없습니다'; end if;
end; $function$;

-- 로고(logo_url)는 supabase-v2-store-logo.sql 이 이 함수를 다시 만들면서 더해요. 이 파일을 다시 돌리면 그 파일도 다시 돌려요
-- p_patch 에 든 칸만 고쳐요 (floor, instagram, color, night). 두 사람이 다른 칸을 고치면 둘 다 남아요
create or replace function public.admin_update_store(p_admin_id bigint, p_pin text, p_name text, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v staff; f text := nullif(btrim(p_patch->>'floor'), ''); ig text := nullif(btrim(p_patch->>'instagram'), ''); c text := lower(p_patch->>'color');
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if char_length(f) > 6 then raise exception '층은 6자 이하로 적어 주세요'; end if;
  if char_length(ig) > 200 then raise exception '인스타그램 주소가 너무 길어요'; end if;
  if p_patch ? 'color' and (c is null or c !~ '^#[0-9a-f]{6}$') then raise exception '색을 골라 주세요'; end if;
  update stores set
      floor     = case when p_patch ? 'floor' then f else floor end,
      instagram = case when p_patch ? 'instagram' then ig else instagram end,
      color     = case when p_patch ? 'color' then c else color end,
      night     = case when p_patch ? 'night' then coalesce((p_patch->>'night')::boolean, false) else night end,
      updated_at = now(), updated_by = v.id
    where name = p_name;
  if not found then raise exception '매장을 찾을 수 없습니다'; end if;
end; $function$;

revoke all on function public.admin_set_store_hidden(bigint, text, text, boolean) from public;
revoke all on function public.admin_update_store(bigint, text, text, jsonb) from public;
grant execute on function public.admin_set_store_hidden(bigint, text, text, boolean) to anon, authenticated, service_role;
grant execute on function public.admin_update_store(bigint, text, text, jsonb) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
