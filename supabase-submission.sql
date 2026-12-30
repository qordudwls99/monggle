-- 주의: 다시 돌리지 마세요 (2026-12-30). supabase-v2-stores.sql 뒤에 돌리면 매장 가리기가 풀려요.
-- ============================================================
--  모에 스케줄 · 시프트 제출 + 앱에서 바로 배정
-- ------------------------------------------------------------
--  Supabase → SQL Editor → New query → 붙여넣기 → Run
--  여러 번 실행해도 안전합니다.
-- ============================================================

-- 관리자가 월별로 추가하는 야간 문항 (예: '7/4-5 데빌야간 11-5:00')
create table if not exists submission_night_q (
  id bigint generated always as identity primary key,
  ym text not null,                 -- 'YYYY-MM'
  label text not null,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table submission_night_q enable row level security;

-- 직원 제출 답변 (통합)
--   qkey = 'd:YYYY-MM-DD' (그날 희망 근무지)  또는  'n:<야간문항id>' (야간 가능여부)
--   choice(낮) = 메이드|데빌|마츠리|상관없음|출근불가능
--   choice(야간) = 가능|불가능
create table if not exists submission_answers (
  id bigint generated always as identity primary key,
  staff_id bigint not null references staff(id) on delete cascade,
  ym text not null,
  qkey text not null,
  choice text not null,
  updated_at timestamptz not null default now(),
  unique (staff_id, qkey)
);
alter table submission_answers enable row level security;

-- 야간 문항 목록 (제출폼 렌더용)
create or replace view submission_night_view as
  select id, ym, label, sort, workplace, work_date, hours from submission_night_q;
grant select on submission_night_view to anon, authenticated;

-- 제출 현황 (이름 포함, 관리자/배정용)
create or replace view submission_answer_view as
  select a.staff_id, s.name as staff_name, a.ym, a.qkey, a.choice
  from submission_answers a join staff s on s.id = a.staff_id;
grant select on submission_answer_view to anon, authenticated;

-- 내 제출 불러오기
create or replace function my_submission(p_staff_id bigint, p_pin text, p_ym text)
returns json language plpgsql security definer set search_path = public as $$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  return coalesce((select json_agg(json_build_object('qkey', qkey, 'choice', choice))
    from submission_answers where staff_id = p_staff_id and ym = p_ym), '[]'::json);
end; $$;

-- 제출(저장): 해당 월 답변 전체 교체
create or replace function submit_shift(p_staff_id bigint, p_pin text, p_ym text, p_answers jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare v staff; n int;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  if not exists (select 1 from schedule_status where ym = p_ym and submit_open) then
    raise exception '지금은 제출 기간이 아니에요';
  end if;
  delete from submission_answers where staff_id = p_staff_id and ym = p_ym;
  insert into submission_answers(staff_id, ym, qkey, choice)
    select p_staff_id, p_ym, e->>'qkey', e->>'choice'
    from jsonb_array_elements(p_answers) e
    where coalesce(e->>'choice','') <> '';
  get diagnostics n = row_count;
  return n;
end; $$;

-- 관리자: 야간 문항 추가/삭제
-- 야간 문항은 근무지+날짜로 구조화 (라벨은 표시용으로 저장)
alter table submission_night_q add column if not exists workplace text;
alter table submission_night_q add column if not exists work_date date;
alter table submission_night_q add column if not exists hours text;

drop function if exists admin_add_night_q(bigint, text, text, text);
create or replace function admin_add_night_q(p_admin_id bigint, p_pin text, p_ym text,
  p_workplace text, p_work_date date, p_hours text, p_label text)
returns void language plpgsql security definer set search_path = public as $$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_work_date is null then raise exception '날짜를 골라주세요'; end if;
  -- 같은 근무지+날짜가 이미 있으면 건너뜀 (일괄 추가 안전)
  if not exists (select 1 from submission_night_q where ym = p_ym and workplace = p_workplace and work_date = p_work_date) then
    insert into submission_night_q(ym, label, sort, workplace, work_date, hours)
      values (p_ym, p_label, extract(day from p_work_date)::int, p_workplace, p_work_date, nullif(trim(p_hours),''));
  end if;
end; $$;

create or replace function admin_del_night_q(p_admin_id bigint, p_pin text, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  delete from submission_night_q where id = p_id;
  delete from submission_answers where qkey = 'n:' || p_id;
end; $$;

-- 관리자: 제출 희망자들을 그 날짜·근무지에 한번에 배정 (이미 배정된 사람은 건너뜀)
create or replace function admin_assign_from_submission(p_admin_id bigint, p_pin text,
  p_date date, p_workplace text, p_staff_ids bigint[])
returns integer language plpgsql security definer set search_path = public as $$
declare v staff; sid bigint; n int := 0;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_staff_ids is null then return 0; end if;
  foreach sid in array p_staff_ids loop
    if not exists (select 1 from shifts where work_date = p_date and workplace = p_workplace and staff_id = sid) then
      insert into shifts(work_date, workplace, start_time, end_time, staff_id)
        values (p_date, p_workplace, '', '', sid);
      n := n + 1;
    end if;
  end loop;
  return n;
end; $$;

-- 날짜별 이벤트('○○데이') 저장 (근무가 없는 날도 저장 가능)
create table if not exists day_events (
  work_date date not null,
  workplace text not null,
  event text not null,
  primary key (work_date, workplace)
);
alter table day_events enable row level security;
create or replace view day_event_view as select work_date, workplace, event from day_events;
grant select on day_event_view to anon, authenticated;

-- 이벤트 설정(비우면 삭제) — 표시 호환 위해 그날 근무 메모도 같이 맞춤
create or replace function admin_set_day_event(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_event text)
returns void language plpgsql security definer set search_path = public as $$
declare v staff; e text;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  e := nullif(trim(p_event), '');
  if e is null then delete from day_events where work_date=p_date and workplace=p_workplace;
  else insert into day_events(work_date, workplace, event) values (p_date, p_workplace, e)
    on conflict (work_date, workplace) do update set event=excluded.event; end if;
  update shifts set memo = e where work_date=p_date and workplace=p_workplace;
end; $$;
grant execute on function admin_set_day_event to anon, authenticated;

-- 게스트를 직원으로 전환: 같은 이름 직원 없으면 생성, 그 게스트의 모든 근무/야간을 직원으로 이동
create or replace function admin_guest_to_staff(p_admin_id bigint, p_pin text, p_guest_name text, p_new_pin text)
returns json language plpgsql security definer set search_path = public as $$
declare v staff; g text; sid bigint; np text; moved int; nmoved int;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  g := nullif(trim(p_guest_name), '');
  if g is null then raise exception '게스트 이름이 없어요'; end if;
  np := nullif(trim(p_new_pin), '');
  if np is not null and np !~ '^\d{6}$' then raise exception 'PIN은 6자리 숫자로 입력하세요'; end if;
  select id into sid from staff where name = g limit 1;
  if sid is null then
    insert into staff(name, pin, is_admin) values (g, np, false) returning id into sid;
  end if;
  update shifts set staff_id = sid, guest_name = null where guest_name = g and staff_id is null;
  get diagnostics moved = row_count;
  update night_members set staff_id = sid, member_name = null where member_name = g and staff_id is null;
  get diagnostics nmoved = row_count;
  return json_build_object('staff_id', sid, 'shifts', moved, 'night', nmoved);
end; $$;
grant execute on function admin_guest_to_staff to anon, authenticated;

-- 드래그로 근무지 이동: 한 근무의 근무지를 바꿈
create or replace function admin_move_shift(p_admin_id bigint, p_pin text, p_shift_id bigint, p_workplace text)
returns void language plpgsql security definer set search_path = public as $$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  update shifts set workplace = p_workplace where id = p_shift_id;
end; $$;
grant execute on function admin_move_shift to anon, authenticated;

-- 편성 표: 한 사람의 하루 배정을 지정 (근무지 비우면 그날 그 사람 근무 삭제)
create or replace function admin_set_assignment(p_admin_id bigint, p_pin text,
  p_date date, p_staff_id bigint, p_workplace text)
returns void language plpgsql security definer set search_path = public as $$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  delete from shifts where work_date = p_date and staff_id = p_staff_id;
  if coalesce(trim(p_workplace),'') <> '' then
    insert into shifts(work_date, workplace, start_time, end_time, staff_id)
      values (p_date, p_workplace, '', '', p_staff_id);
  end if;
end; $$;
grant execute on function admin_set_assignment to anon, authenticated;

-- 월별 상태: published(스케줄 공개) + submit_open(제출 받기)
--   published: row 없으면 '공개'로 간주 (기존 데이터 영향 없음)
--   submit_open: row 없으면 '닫힘' → 관리자가 열 때만 직원 제출 가능
create table if not exists schedule_status (
  ym text primary key,
  published boolean not null default false,
  submit_open boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table schedule_status add column if not exists submit_open boolean not null default false;
alter table schedule_status enable row level security;
create or replace view schedule_status_view as select ym, published, submit_open from schedule_status;
grant select on schedule_status_view to anon, authenticated;

-- 스케줄 공개/비공개 (새 row는 submit_open 기본 닫힘)
create or replace function admin_set_published(p_admin_id bigint, p_pin text, p_ym text, p_pub boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  insert into schedule_status(ym, published, updated_at) values (p_ym, p_pub, now())
    on conflict (ym) do update set published = excluded.published, updated_at = now();
end; $$;

-- 제출 받기 열기/닫기 (새 row는 published 기본 공개 → 제출 열어도 스케줄 숨지 않음)
create or replace function admin_set_submit_open(p_admin_id bigint, p_pin text, p_ym text, p_open boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  insert into schedule_status(ym, published, submit_open, updated_at) values (p_ym, true, p_open, now())
    on conflict (ym) do update set submit_open = excluded.submit_open, updated_at = now();
end; $$;

grant execute on function my_submission, submit_shift, admin_add_night_q,
  admin_del_night_q, admin_assign_from_submission, admin_set_published,
  admin_set_submit_open to anon, authenticated;
