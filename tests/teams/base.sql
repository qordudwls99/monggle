-- 팀 나누기 시험용 바탕: 2026-12-30 운영 DB 의 구조만 (자료 없음). supabase-v2-stores.sql 을 넣기 전 상태예요

create schema extensions; create extension pgcrypto schema extensions; grant usage on schema extensions,public to anon,authenticated,service_role; set check_function_bodies=off; create sequence staff_notifications_id_seq;
create schema vault; create table vault.decrypted_secrets(name text, decrypted_secret text); insert into vault.decrypted_secrets values ('mateyou_link_secret','locallink'),('mateyou_push_secret','localpush');
create table public.closure_shift_backup ("shift_id" bigint not null, "work_date" date not null, "workplace" text not null, "shift_row" jsonb not null, "swap_requests" jsonb default '[]'::jsonb not null, "swap_comments" jsonb default '[]'::jsonb not null, "slot_applications" jsonb default '[]'::jsonb not null, "closed_at" timestamp with time zone default now() not null, "closed_by" bigint); alter table public.closure_shift_backup enable row level security;
create table public.closures ("work_date" date not null, "workplace" text not null); alter table public.closures enable row level security;
create table public.day_events ("work_date" date not null, "workplace" text not null, "event" text not null); alter table public.day_events enable row level security;
create table public.day_short ("work_date" date not null, "workplace" text not null, "created_at" timestamp with time zone default now() not null); alter table public.day_short enable row level security;
create table public.mateyou_handoffs ("state_hash" text not null, "member_id" uuid not null, "code_hash" text not null, "tries" integer default 0 not null, "expires_at" timestamp with time zone not null, "pp" boolean default true not null, "prof" jsonb); alter table public.mateyou_handoffs enable row level security;
create table public.mateyou_link_tickets ("token_hash" text not null, "member_id" uuid not null, "expires_at" timestamp with time zone not null, "pp" boolean default true not null, "prof" jsonb); alter table public.mateyou_link_tickets enable row level security;
create table public.mateyou_sync_state ("id" integer default 1 not null, "last_ts" bigint default 0 not null, "synced_at" timestamp with time zone); alter table public.mateyou_sync_state enable row level security;
create table public.mateyou_used_tickets ("jti" text not null, "used_at" timestamp with time zone default now() not null); alter table public.mateyou_used_tickets enable row level security;
create table public.night_days ("work_date" date not null, "workplace" text not null, "hours" text default '22:00~05:00'::text not null); alter table public.night_days enable row level security;
create table public.night_members ("id" bigint generated always as identity not null, "work_date" date not null, "workplace" text not null, "member_name" text, "created_at" timestamp with time zone default now() not null, "staff_id" bigint, "show_guest" boolean default true not null, "start_time" text, "end_time" text); alter table public.night_members enable row level security;
create table public.push_subscriptions ("id" bigint generated always as identity not null, "staff_id" bigint not null, "endpoint" text not null, "p256dh" text not null, "auth" text not null, "created_at" timestamp with time zone default now() not null); alter table public.push_subscriptions enable row level security;
create table public.schedule_status ("ym" text not null, "published" boolean default false not null, "updated_at" timestamp with time zone default now() not null, "submit_open" boolean default false not null); alter table public.schedule_status enable row level security;
create table public.shifts ("id" bigint generated always as identity not null, "work_date" date not null, "workplace" text not null, "start_time" text not null, "end_time" text not null, "staff_id" bigint, "status" text default 'confirmed'::text not null, "memo" text, "created_at" timestamp with time zone default now() not null, "guest_name" text, "show_guest" boolean default true not null); alter table public.shifts enable row level security;
create table public.slot_applications ("id" bigint generated always as identity not null, "shift_id" bigint not null, "applicant_id" bigint not null, "status" text default 'open'::text not null, "created_at" timestamp with time zone default now() not null); alter table public.slot_applications enable row level security;
create table public.staff ("id" bigint generated always as identity not null, "name" text not null, "pin" text, "is_admin" boolean default false not null, "created_at" timestamp with time zone default now() not null, "instagram" text, "failed_attempts" integer default 0 not null, "locked" boolean default false not null, "avatar_url" text, "pin_temp" boolean default false not null, "mateyou_member_id" uuid, "mateyou_pin_tag" text, "mateyou_pp" boolean, "mateyou_name" text, "mateyou_avatar" text); alter table public.staff enable row level security;
create table public.staff_notifications ("id" bigint default nextval('staff_notifications_id_seq'::regclass) not null, "staff_id" bigint not null, "kind" text not null, "title" text not null, "body" text, "link" jsonb, "created_at" timestamp with time zone default now() not null, "read_at" timestamp with time zone, "pushed_at" timestamp with time zone); alter table public.staff_notifications enable row level security;
create table public.staff_sessions ("token_hash" text not null, "staff_id" bigint not null, "created_at" timestamp with time zone default now() not null); alter table public.staff_sessions enable row level security;
create table public.submission_answers ("id" bigint generated always as identity not null, "staff_id" bigint not null, "ym" text not null, "qkey" text not null, "choice" text not null, "updated_at" timestamp with time zone default now() not null); alter table public.submission_answers enable row level security;
create table public.submission_night_q ("id" bigint generated always as identity not null, "ym" text not null, "label" text not null, "sort" integer default 0 not null, "created_at" timestamp with time zone default now() not null, "workplace" text, "work_date" date, "hours" text); alter table public.submission_night_q enable row level security;
create table public.swap_comments ("id" bigint generated always as identity not null, "request_id" bigint not null, "author_id" bigint, "body" text not null, "created_at" timestamp with time zone default now() not null); alter table public.swap_comments enable row level security;
create table public.swap_requests ("id" bigint generated always as identity not null, "shift_id" bigint not null, "requester_id" bigint not null, "taker_id" bigint, "reason" text, "status" text default 'open'::text not null, "created_at" timestamp with time zone default now() not null, "resolved_at" timestamp with time zone); alter table public.swap_requests enable row level security;
alter table staff add constraint staff_pkey PRIMARY KEY (id);
alter table schedule_status add constraint schedule_status_pkey PRIMARY KEY (ym);
alter table day_events add constraint day_events_pkey PRIMARY KEY (work_date, workplace);
alter table shifts add constraint shifts_pkey PRIMARY KEY (id);
alter table swap_requests add constraint swap_requests_pkey PRIMARY KEY (id);
alter table closures add constraint closures_pkey PRIMARY KEY (work_date, workplace);
alter table slot_applications add constraint slot_applications_pkey PRIMARY KEY (id);
alter table night_days add constraint night_days_pkey PRIMARY KEY (work_date, workplace);
alter table night_members add constraint night_members_pkey PRIMARY KEY (id);
alter table swap_comments add constraint swap_comments_pkey PRIMARY KEY (id);
alter table push_subscriptions add constraint push_subscriptions_pkey PRIMARY KEY (id);
alter table submission_night_q add constraint submission_night_q_pkey PRIMARY KEY (id);
alter table submission_answers add constraint submission_answers_pkey PRIMARY KEY (id);
alter table staff_sessions add constraint staff_sessions_pkey PRIMARY KEY (token_hash);
alter table staff_notifications add constraint staff_notifications_pkey PRIMARY KEY (id);
alter table closure_shift_backup add constraint closure_shift_backup_pkey PRIMARY KEY (shift_id);
alter table day_short add constraint day_short_pkey PRIMARY KEY (work_date, workplace);
alter table mateyou_used_tickets add constraint mateyou_used_tickets_pkey PRIMARY KEY (jti);
alter table mateyou_link_tickets add constraint mateyou_link_tickets_pkey PRIMARY KEY (token_hash);
alter table mateyou_handoffs add constraint mateyou_handoffs_pkey PRIMARY KEY (state_hash);
alter table mateyou_sync_state add constraint mateyou_sync_state_pkey PRIMARY KEY (id);
alter table staff add constraint staff_name_key UNIQUE (name);
alter table submission_answers add constraint submission_answers_staff_id_qkey_key UNIQUE (staff_id, qkey);
alter table slot_applications add constraint slot_applications_shift_id_applicant_id_key UNIQUE (shift_id, applicant_id);
alter table push_subscriptions add constraint push_subscriptions_endpoint_key UNIQUE (endpoint);
alter table staff add constraint staff_mateyou_member_id_key UNIQUE (mateyou_member_id);
alter table shifts add constraint shifts_workplace_check CHECK ((workplace = ANY (ARRAY['메이드'::text, '데빌'::text, '마츠리'::text])));
alter table shifts add constraint shifts_status_check CHECK ((status = ANY (ARRAY['confirmed'::text, 'seeking_sub'::text])));
alter table swap_requests add constraint swap_requests_status_check CHECK ((status = ANY (ARRAY['open'::text, 'completed'::text, 'cancelled'::text])));
alter table slot_applications add constraint slot_applications_status_check CHECK ((status = ANY (ARRAY['open'::text, 'approved'::text, 'rejected'::text])));
alter table mateyou_sync_state add constraint mateyou_sync_state_id_check CHECK ((id = 1));
alter table day_short add constraint day_short_workplace_check CHECK ((workplace = ANY (ARRAY['메이드'::text, '데빌'::text, '마츠리'::text])));
alter table submission_answers add constraint submission_answers_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE;
alter table shifts add constraint shifts_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE SET NULL;
alter table swap_requests add constraint swap_requests_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE CASCADE;
alter table swap_requests add constraint swap_requests_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES staff(id) ON DELETE CASCADE;
alter table swap_requests add constraint swap_requests_taker_id_fkey FOREIGN KEY (taker_id) REFERENCES staff(id) ON DELETE SET NULL;
alter table slot_applications add constraint slot_applications_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE CASCADE;
alter table slot_applications add constraint slot_applications_applicant_id_fkey FOREIGN KEY (applicant_id) REFERENCES staff(id) ON DELETE CASCADE;
alter table night_members add constraint night_members_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE;
alter table swap_comments add constraint swap_comments_request_id_fkey FOREIGN KEY (request_id) REFERENCES swap_requests(id) ON DELETE CASCADE;
alter table swap_comments add constraint swap_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES staff(id) ON DELETE SET NULL;
alter table push_subscriptions add constraint push_subscriptions_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE;
alter table staff_sessions add constraint staff_sessions_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE;
alter table staff_notifications add constraint staff_notifications_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX swap_requests_one_open ON public.swap_requests USING btree (shift_id) WHERE (status = 'open'::text);
CREATE INDEX shifts_work_date_idx ON public.shifts USING btree (work_date);
CREATE INDEX staff_sessions_staff_idx ON public.staff_sessions USING btree (staff_id);
CREATE INDEX staff_notifications_staff_created_idx ON public.staff_notifications USING btree (staff_id, created_at DESC);
CREATE INDEX closure_shift_backup_day_idx ON public.closure_shift_backup USING btree (work_date, workplace);
CREATE OR REPLACE FUNCTION public._mateyou_apply_prof(p_id bigint, p jsonb)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  update staff set
    mateyou_name = case when p ? 'nm' then p->>'nm' else staff.mateyou_name end,
    mateyou_avatar = case when p ? 'img' then p->>'img' else staff.mateyou_avatar end,
    avatar_url = case when p ? 'img' and (coalesce(staff.avatar_url, '') = '' or _mateyou_is_img(staff.avatar_url))
                      then p->>'img' else staff.avatar_url end
   where staff.id = p_id and p is not null
$function$;
CREATE OR REPLACE FUNCTION public._token_hash(p_token text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$function$;
CREATE OR REPLACE FUNCTION public.staff_signout(p_staff_id bigint, p_pin text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  delete from staff_sessions where staff_id = p_staff_id and token_hash = _token_hash(p_pin);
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
  if s.id is null then return; end if;                       -- 이름 없음 → 빈 결과
  if s.locked then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '계정이 잠겼어요. 관리자에게 문의하세요.'::text;
    return;
  end if;
  if s.pin is not null and s.pin = p_pin then
    update staff set failed_attempts = 0 where staff.id = s.id;
    if s.mateyou_pp is false and not coalesce(s.is_admin, false) and s.mateyou_member_id is not null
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
           else format('PIN이 틀렸어요. (남은 시도 %s회)', 5 - n) end;
  end if;
end $function$;
CREATE OR REPLACE FUNCTION public.set_my_avatar(p_staff_id bigint, p_pin text, p_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; u text;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  u := nullif(trim(p_url), '');
  if u is not null and u !~ '^https://izpotztbvjazfvcntqyh\.supabase\.co/storage/v1/object/public/avatars/[0-9]+-[0-9]+\.jpg$' then
    raise exception '사진 주소가 올바르지 않습니다'; end if;
  update staff set avatar_url = u where id = p_staff_id;
end; $function$;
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
  if sh.id is null then raise exception '근무를 찾을 수 없습니다'; end if;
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
  if req.id is null then raise exception '요청을 찾을 수 없습니다'; end if;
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
  if req.id is null then raise exception '요청을 찾을 수 없습니다'; end if;
  if req.status <> 'open' then raise exception '이미 처리된 요청이에요'; end if;
  if req.requester_id <> p_staff_id and not v.is_admin then
    raise exception '본인 요청만 취소할 수 있어요'; end if;
  update shifts set status = 'confirmed' where id = req.shift_id;
  update swap_requests set status = 'cancelled', resolved_at = now() where id = p_request_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.claim_shift(p_staff_id bigint, p_pin text, p_shift_id bigint)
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
  if sh.id is null then raise exception '근무를 찾을 수 없습니다'; end if;
  if sh.staff_id is not null then raise exception '이미 담당자가 있는 근무예요'; end if;
  update shifts set staff_id = p_staff_id, status = 'confirmed' where id = p_shift_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_delete_shift(p_admin_id bigint, p_pin text, p_shift_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  delete from shifts where id = p_shift_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_delete_staff(p_admin_id bigint, p_pin text, p_target_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_target_id = p_admin_id then raise exception '본인 계정은 삭제할 수 없어요'; end if;
  delete from staff where id = p_target_id;
end; $function$;
CREATE OR REPLACE FUNCTION public._md_label(p_date date)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select extract(month from p_date)::int || '월 ' || extract(day from p_date)::int || '일';
$function$;
CREATE OR REPLACE FUNCTION public._ym_label(p_ym text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case when p_ym ~ '^\d{4}-\d{2}$' then split_part(p_ym, '-', 2)::int || '월'
              else coalesce(p_ym, '') end;
$function$;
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
       where x is not null and exists (select 1 from staff s where s.id = x);
    get diagnostics n = row_count;
  exception when others then
    raise warning '_add_notifications(%) failed: %', p_kind, sqlerrm;
    n := 0;
  end;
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
     and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_approve_application(p_admin_id bigint, p_pin text, p_app_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; a slot_applications; sh shifts; v_others bigint[];
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  select * into a from slot_applications where id = p_app_id;
  if a.id is null then raise exception '신청을 찾을 수 없습니다'; end if;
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
CREATE OR REPLACE FUNCTION public.admin_remind_submission(p_admin_id bigint, p_pin text, p_ym text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; n int;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if not exists (select 1 from schedule_status where ym = p_ym and submit_open) then
    raise exception '지금은 제출 기간이 아니에요';
  end if;
  insert into staff_notifications(staff_id, kind, title, body, link)
    select s.id, 'submission_reminder', '시프트 제출 알림',
           _ym_label(p_ym) || ' 시프트를 아직 제출하지 않았어요',
           jsonb_build_object('tab','submit','ym',p_ym)
      from staff s
     where s.pin is not null
       and s.id <> p_admin_id
       and not exists (select 1 from submission_answers a where a.staff_id = s.id and a.ym = p_ym);
  get diagnostics n = row_count;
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
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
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
CREATE OR REPLACE FUNCTION public._mateyou_push_claims(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare parts text[]; k text; sig text; h jsonb; c jsonb;
begin
  parts := string_to_array(coalesce(p_token, ''), '.');
  if coalesce(array_length(parts, 1), 0) <> 3 then return null; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'mateyou_push_secret';
  if k is null then return null; end if;
  sig := rtrim(translate(encode(extensions.hmac(parts[1] || '.' || parts[2], k, 'sha256'), 'base64'), '+/', '-_'), '=');
  if sig <> parts[3] then return null; end if;
  begin
    h := convert_from(_b64url(parts[1]), 'UTF8')::jsonb;
    c := convert_from(_b64url(parts[2]), 'UTF8')::jsonb;
  exception when others then return null;
  end;
  if h->>'alg' is distinct from 'HS256' or c->>'iss' is distinct from 'mateyou' or c->>'aud' is distinct from 'moetable'
     or c->>'typ' is distinct from 'pp_sync' or coalesce(c->>'jti', '') = ''
     or jsonb_typeof(c->'exp') is distinct from 'number' or (c->>'exp')::numeric < extract(epoch from now())
     or jsonb_typeof(c->'ts') is distinct from 'number' or jsonb_typeof(c->'active') is distinct from 'array' then
    return null;
  end if;
  delete from mateyou_used_tickets where used_at < now() - interval '1 day';
  insert into mateyou_used_tickets(jti) values ('sync:' || (c->>'jti')) on conflict do nothing;
  if not found then return null; end if;
  return c;
end $function$;
CREATE OR REPLACE FUNCTION public._mateyou_is_img(u text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(char_length(u) <= 500
    and u ~ '^https://(img\.mateyou\.me|api\.mateyou\.me|www\.mateyou\.me|mateyou-media\.s3\.ap-northeast-2\.amazonaws\.com)/([^/?#[:space:]"''<>\\]+/)*profile-images/[^?#[:space:]"''<>\\]+$', false)
$function$;
CREATE OR REPLACE FUNCTION public.admin_set_pin(p_admin_id bigint, p_pin text, p_target_id bigint, p_new_pin text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; np text;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  np := nullif(trim(p_new_pin), '');
  if np is not null and np !~ '^\d{6}$' then raise exception 'PIN은 6자리 숫자로 입력하세요'; end if;
  update staff set pin = np, pin_temp = false where id = p_target_id;
  delete from staff_sessions where staff_id = p_target_id and token_hash <> _token_hash(p_pin);
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_set_guest_label(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_name text, p_show boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; n1 integer; n2 integer; nm text := nullif(trim(p_name), '');
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if nm is null then raise exception '이름이 비어 있어요'; end if;
  update shifts set show_guest = coalesce(p_show, true)
    where work_date = p_date and workplace = p_workplace and staff_id is null and guest_name = nm;
  get diagnostics n1 = row_count;
  update night_members set show_guest = coalesce(p_show, true)
    where work_date = p_date and workplace = p_workplace and staff_id is null and member_name = nm;
  get diagnostics n2 = row_count;
  return n1 + n2;
end; $function$;
CREATE OR REPLACE FUNCTION public._mateyou_prof(c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare o jsonb := '{}'::jsonb; n text; u text;
begin
  if c ? 'nm' then
    if jsonb_typeof(c->'nm') = 'string' then n := left(btrim(regexp_replace(c->>'nm', '[[:cntrl:]]', '', 'g')), 40); end if;
    o := o || jsonb_build_object('nm', nullif(n, ''));
  end if;
  if c ? 'img' then
    if jsonb_typeof(c->'img') = 'string' and _mateyou_is_img(c->>'img') then u := c->>'img'; end if;
    o := o || jsonb_build_object('img', u);
  end if;
  return nullif(o, '{}'::jsonb);
end $function$;
CREATE OR REPLACE FUNCTION public.admin_set_role(p_admin_id bigint, p_pin text, p_target_id bigint, p_is_admin boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_target_id = p_admin_id and not p_is_admin then raise exception '본인 권한은 내릴 수 없어요'; end if;
  update staff set is_admin = p_is_admin where id = p_target_id;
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
    where d.work_date between p_from and p_to order by d.work_date, d.workplace;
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
  if p_workplace not in ('메이드', '데빌', '마츠리') then raise exception '근무지가 올바르지 않습니다'; end if;
  if coalesce(p_on, false) then
    insert into day_short(work_date, workplace) values (p_date, p_workplace) on conflict do nothing;
  else
    delete from day_short where work_date = p_date and workplace = p_workplace;
  end if;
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
      where id = p_id and staff_id = v.id and work_date >= today;
  elsif p_kind = 'night' then
    update night_members set start_time = s, end_time = e
      where id = p_id and staff_id = v.id and work_date >= today;
  else
    raise exception '잘못된 근무예요';
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception '내 근무만, 오늘부터 바꿀 수 있어요'; end if;
  return true;
end; $function$;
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
  if p_workplace not in ('메이드','데빌','마츠리') then raise exception '근무지가 올바르지 않습니다'; end if;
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
CREATE OR REPLACE FUNCTION public.admin_unlock_staff(p_admin_id bigint, p_pin text, p_target_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  update staff set locked = false, failed_attempts = 0 where id = p_target_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_set_day_event(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_event text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; e text;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  e := nullif(trim(p_event), '');
  if e is null then delete from day_events where work_date=p_date and workplace=p_workplace;
  else insert into day_events(work_date, workplace, event) values (p_date, p_workplace, e)
    on conflict (work_date, workplace) do update set event=excluded.event; end if;
  update shifts set memo = e where work_date=p_date and workplace=p_workplace;
end; $function$;
CREATE OR REPLACE FUNCTION public.set_my_instagram(p_staff_id bigint, p_pin text, p_insta text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  update staff set instagram = nullif(trim(p_insta), '') where id = p_staff_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.my_instagram(p_staff_id bigint, p_pin text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  return v.instagram;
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
  return json_build_object('name',v.name,'instagram',v.instagram,'avatar_url',v.avatar_url,'is_admin',v.is_admin,
    'mateyou', case when v.mateyou_member_id is not null and v.mateyou_pin_tag is not distinct from _mateyou_pin_tag(v.pin)
                    then json_build_object('name', v.mateyou_name, 'pp', v.mateyou_pp, 'avatar', v.mateyou_avatar) end);
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_add_staff(p_admin_id bigint, p_pin text, p_name text, p_new_pin text, p_is_admin boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; np text;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  np := nullif(trim(p_new_pin), '');
  if np is not null and np !~ '^\d{6}$' then raise exception 'PIN은 6자리 숫자로 입력하세요'; end if;
  insert into staff(name, pin, is_admin) values (p_name, np, p_is_admin);
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_rename_staff(p_admin_id bigint, p_pin text, p_target_id bigint, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if nullif(trim(p_name),'') is null then raise exception '이름을 입력하세요'; end if;
  update staff set name = trim(p_name) where id = p_target_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_set_instagram(p_admin_id bigint, p_pin text, p_target_id bigint, p_insta text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  update staff set instagram = nullif(trim(p_insta), '') where id = p_target_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_add_shift(p_admin_id bigint, p_pin text, p_work_date date, p_workplace text, p_start text, p_end text, p_assignee bigint DEFAULT NULL::bigint, p_memo text DEFAULT NULL::text, p_guest text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  insert into shifts(work_date, workplace, start_time, end_time, staff_id, guest_name, memo)
    values (p_work_date, p_workplace, p_start, p_end, p_assignee, nullif(trim(p_guest),''), p_memo);
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_update_shift(p_admin_id bigint, p_pin text, p_shift_id bigint, p_start text, p_end text, p_assignee bigint DEFAULT NULL::bigint, p_guest text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  update shifts set start_time = p_start, end_time = p_end,
    staff_id = p_assignee, guest_name = nullif(trim(p_guest),''), status = 'confirmed'
    where id = p_shift_id;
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
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  -- v2: 같은 날+근무지에 대한 동시 지정/해제를 순서대로
  perform pg_advisory_xact_lock(hashtext('admin_set_day_off:' || p_date || ':' || p_workplace));
  if p_off then
    -- v2: 이미 휴무인 날 → 아무것도 하지 않음 (백업을 다시 만들지 않음 · 휴무 중 추가된 근무도 지우지 않음)
    if exists (select 1 from closures where work_date = p_date and workplace = p_workplace) then
      return;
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
      select sh.id, sh.work_date, sh.workplace, to_jsonb(sh),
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
  if sh.id is null then raise exception '근무를 찾을 수 없습니다'; end if;
  if sh.staff_id is not null or sh.guest_name is not null then raise exception '이미 담당자가 있는 근무예요'; end if;
  insert into slot_applications(shift_id, applicant_id) values (p_shift_id, p_staff_id)
    on conflict (shift_id, applicant_id) do update set status='open';
end; $function$;
CREATE OR REPLACE FUNCTION public.cancel_application(p_staff_id bigint, p_pin text, p_shift_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  delete from slot_applications where shift_id = p_shift_id and applicant_id = p_staff_id and status='open';
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_reject_application(p_admin_id bigint, p_pin text, p_app_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; a slot_applications; sh shifts;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  -- v2: 알림용 읽기 (바뀌기 전 상태)
  select * into a from slot_applications where id = p_app_id;
  update slot_applications set status='rejected' where id = p_app_id;
  -- v2: 알림
  if a.id is not null and a.status is distinct from 'rejected' then
    select * into sh from shifts where id = a.shift_id;
    perform _add_notifications(array[a.applicant_id], 'application_rejected', '빈자리 신청이 거절됐어요',
      format('%s %s 신청이 거절됐어요', _md_label(sh.work_date), sh.workplace),
      jsonb_build_object('tab','schedule','date',sh.work_date,'workplace',sh.workplace,'app_id',a.id));
  end if;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_set_default_pin(p_admin_id bigint, p_pin text, p_new_pin text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; np text; n integer;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  np := nullif(trim(p_new_pin), '');
  if np is null or np !~ '^\d{6}$' then raise exception '임시 PIN은 6자리 숫자로 입력하세요'; end if;
  update staff set pin = np, failed_attempts = 0, locked = false, pin_temp = true where pin is null;
  get diagnostics n = row_count;
  return n;
end; $function$;
CREATE OR REPLACE FUNCTION public.set_my_pin(p_staff_id bigint, p_pin text, p_new_pin text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; np text;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception '현재 PIN이 올바르지 않습니다'; end if;
  np := nullif(trim(p_new_pin), '');
  if np is null or np !~ '^\d{6}$' then raise exception '새 PIN은 6자리 숫자로 입력하세요'; end if;
  update staff set pin = np, pin_temp = false where id = p_staff_id;
  delete from staff_sessions where staff_id = p_staff_id and token_hash <> _token_hash(p_pin);
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_set_night(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_on boolean, p_hours text DEFAULT '주간 16:00~22:00 · 야간 22:00~익일 05:00'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_on then
    insert into night_days(work_date, workplace, hours)
      values (p_date, p_workplace, coalesce(nullif(trim(p_hours),''),'주간 16:00~22:00 · 야간 22:00~익일 05:00'))
      on conflict (work_date, workplace) do update set hours = excluded.hours;
  else
    delete from night_days where work_date = p_date and workplace = p_workplace;
    delete from night_members where work_date = p_date and workplace = p_workplace;
  end if;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_remove_night_member(p_admin_id bigint, p_pin text, p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  delete from night_members where id = p_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_add_night_member(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_staff_id bigint DEFAULT NULL::bigint, p_name text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_staff_id is null and nullif(trim(p_name),'') is null then
    raise exception '직원을 선택하거나 게스트 이름을 입력하세요'; end if;
  insert into night_members(work_date, workplace, staff_id, member_name)
    values (p_date, p_workplace, p_staff_id, nullif(trim(p_name),''));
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
  select * into c from swap_comments where id = p_id;
  if c.id is null then return; end if;
  if c.author_id <> p_staff_id and not v.is_admin then
    raise exception '본인 댓글만 지울 수 있어요'; end if;
  delete from swap_comments where id = p_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.save_push_subscription(p_staff_id bigint, p_pin text, p_endpoint text, p_p256dh text, p_auth text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  insert into push_subscriptions(staff_id, endpoint, p256dh, auth)
    values (p_staff_id, p_endpoint, p_p256dh, p_auth)
    on conflict (endpoint) do update set staff_id = excluded.staff_id,
      p256dh = excluded.p256dh, auth = excluded.auth;
end; $function$;
CREATE OR REPLACE FUNCTION public.delete_push_subscription(p_endpoint text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  delete from push_subscriptions where endpoint = p_endpoint;
end; $function$;
CREATE OR REPLACE FUNCTION public.staff_directory()
 RETURNS TABLE(id bigint, name text, is_admin boolean, has_pin boolean, locked boolean, pin_temp boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select id, name, is_admin, null::boolean, null::boolean, null::boolean
  from staff order by name;
$function$;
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
  delete from submission_answers where staff_id = p_staff_id and ym = p_ym;
  insert into submission_answers(staff_id, ym, qkey, choice)
    select p_staff_id, p_ym, e->>'qkey', e->>'choice'
    from jsonb_array_elements(p_answers) e
    where coalesce(e->>'choice','') <> '';
  get diagnostics n = row_count;
  return n;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_del_night_q(p_admin_id bigint, p_pin text, p_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  delete from submission_night_q where id = p_id;
  delete from submission_answers where qkey = 'n:' || p_id;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_set_published(p_admin_id bigint, p_pin text, p_ym text, p_pub boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; v_prev boolean;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  -- v2: 알림용 읽기 (바뀌기 전 상태)
  select published into v_prev from schedule_status where ym = p_ym;
  insert into schedule_status(ym, published, updated_at) values (p_ym, p_pub, now())
    on conflict (ym) do update set published = excluded.published, updated_at = now();
  -- v2: 알림
  if p_pub and v_prev is false then
    perform _add_notifications(
      array(select s.id from staff s where s.pin is not null and s.id <> p_admin_id),
      'schedule_published', '스케줄 공개',
      _ym_label(p_ym) || ' 스케줄이 공개됐어요',
      jsonb_build_object('tab','schedule','ym',p_ym));
  end if;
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
    from submission_answers where staff_id = p_staff_id and ym = p_ym), '[]'::json);
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_assign_from_submission(p_admin_id bigint, p_pin text, p_date date, p_workplace text, p_staff_ids bigint[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_set_submit_open(p_admin_id bigint, p_pin text, p_ym text, p_open boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  insert into schedule_status(ym, published, submit_open, updated_at) values (p_ym, true, p_open, now())
    on conflict (ym) do update set submit_open = excluded.submit_open, updated_at = now();
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_add_night_q(p_admin_id bigint, p_pin text, p_ym text, p_workplace text, p_work_date date, p_hours text, p_label text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if p_work_date is null then raise exception '날짜를 골라주세요'; end if;
  if not exists (select 1 from submission_night_q where ym = p_ym and workplace = p_workplace and work_date = p_work_date) then
    insert into submission_night_q(ym, label, sort, workplace, work_date, hours)
      values (p_ym, p_label, extract(day from p_work_date)::int, p_workplace, p_work_date, nullif(trim(p_hours),''));
  end if;
end; $function$;
CREATE OR REPLACE FUNCTION public._b64url(p text)
 RETURNS bytea
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select decode(rpad(translate(p, '-_', '+/'), (char_length(p) + 3) / 4 * 4, '='), 'base64')
$function$;
CREATE OR REPLACE FUNCTION public._mateyou_claims(p_ticket text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare parts text[]; k text; sig text; h jsonb; c jsonb;
begin
  parts := string_to_array(coalesce(p_ticket, ''), '.');
  if coalesce(array_length(parts, 1), 0) <> 3 then return null; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'mateyou_link_secret';
  if k is null then return null; end if;
  sig := rtrim(translate(encode(extensions.hmac(parts[1] || '.' || parts[2], k, 'sha256'), 'base64'), '+/', '-_'), '=');
  if sig <> parts[3] then return null; end if;
  begin
    h := convert_from(_b64url(parts[1]), 'UTF8')::jsonb;
    c := convert_from(_b64url(parts[2]), 'UTF8')::jsonb;
  exception when others then return null;
  end;
  if h->>'alg' is distinct from 'HS256' or c->>'iss' is distinct from 'mateyou' or c->>'aud' is distinct from 'moetable'
     or jsonb_typeof(c->'exp') is distinct from 'number' or (c->>'exp')::numeric < extract(epoch from now())
     or coalesce(c->>'jti', '') = '' or coalesce(c->>'state', '') !~ '^[0-9a-f]{32}$'
     or coalesce(c->>'sub', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return null;
  end if;
  delete from mateyou_used_tickets where used_at < now() - interval '1 day';
  insert into mateyou_used_tickets(jti) values (c->>'jti') on conflict do nothing;
  if not found then return null; end if;
  return c;
end $function$;
CREATE OR REPLACE FUNCTION public._mateyou_pin_tag(p_pin text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select _token_hash('mateyou:' || coalesce(p_pin, ''))
$function$;
CREATE OR REPLACE FUNCTION public.admin_set_assignment(p_admin_id bigint, p_pin text, p_date date, p_staff_id bigint, p_workplace text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  delete from shifts where work_date = p_date and staff_id = p_staff_id;
  if coalesce(trim(p_workplace),'') <> '' then
    insert into shifts(work_date, workplace, start_time, end_time, staff_id)
      values (p_date, p_workplace, '', '', p_staff_id);
  end if;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_move_shift(p_admin_id bigint, p_pin text, p_shift_id bigint, p_workplace text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  update shifts set workplace = p_workplace where id = p_shift_id;
end; $function$;
CREATE OR REPLACE FUNCTION public._mateyou_session(p_staff_id bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tk text := 'tk_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into staff_sessions(token_hash, staff_id) values (_token_hash(tk), p_staff_id);
  return tk;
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
    if not p_pp and not coalesce(s.is_admin, false) then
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
CREATE OR REPLACE FUNCTION public._mateyou_link_member(p_link text)
 RETURNS mateyou_link_tickets
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from mateyou_link_tickets
   where token_hash = _token_hash(coalesce(p_link, '')) and expires_at > now()
$function$;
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
      '이미 있는 닉네임이에요.'::text;
    return;
  end if;
  insert into staff(name, pin, is_admin, mateyou_member_id, mateyou_pin_tag, mateyou_pp) values (nm, null, false, m, _mateyou_pin_tag(null), true) returning * into s;
  perform _mateyou_apply_prof(s.id, t.prof);
  select * into s from staff where staff.id = s.id;
  delete from mateyou_link_tickets where member_id = m;
  return query select s.id, s.name, s.is_admin, s.avatar_url, false, _mateyou_session(s.id), null::text;
exception when unique_violation then
  get stacked diagnostics cn = constraint_name;
  return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
    case when cn = 'staff_name_key' then '이미 있는 닉네임이에요.' else '이 메이트유 계정은 이미 가입돼 있어요. 다시 로그인해 주세요.' end;
end $function$;
CREATE OR REPLACE FUNCTION public.mateyou_signin(p_ticket text, p_verifier text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, name text, is_admin boolean, avatar_url text, pin_temp boolean, token text, link text, err text, code text, pp boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare c jsonb; m uuid; cd text; ppv boolean; pf jsonb;
begin
  c := _mateyou_claims(p_ticket);
  if c is null then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, null::text,
      '메이트유 로그인 시간이 지났어요. 다시 시도해 주세요.'::text, null::text, null::boolean;
    return;
  end if;
  ppv := coalesce(c->'pp' = 'true'::jsonb, false);
  m := (c->>'sub')::uuid;
  pf := _mateyou_prof(c);
  if p_verifier is null then
    delete from mateyou_handoffs where expires_at < now();
    cd := lpad(((('x' || encode(extensions.gen_random_bytes(3), 'hex'))::bit(24)::int) % 10000)::text, 4, '0');
    insert into mateyou_handoffs(state_hash, member_id, code_hash, tries, expires_at, pp, prof)
      values (_token_hash(c->>'state'), m, _token_hash((c->>'state') || ':' || cd), 0, now() + interval '5 minutes', ppv, pf)
      on conflict (state_hash) do update set member_id = excluded.member_id, code_hash = excluded.code_hash, tries = 0,
        expires_at = excluded.expires_at, pp = excluded.pp, prof = excluded.prof;
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, null::text, null::text, cd, null::boolean;
    return;
  end if;
  if p_verifier !~ '^[0-9a-f]{64}$' or left(_token_hash(p_verifier), 32) <> c->>'state' then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, null::text,
      '메이트유 로그인을 다시 해 주세요.'::text, null::text, null::boolean;
    return;
  end if;
  return query select r.id, r.name, r.is_admin, r.avatar_url, r.pin_temp, r.token, r.link, r.err, null::text, r.pp from _mateyou_resolve(m, ppv, pf) r;
end $function$;
CREATE OR REPLACE FUNCTION public.admin_staff_directory(p_admin_id bigint, p_pin text)
 RETURNS TABLE(id bigint, name text, is_admin boolean, has_pin boolean, locked boolean, pin_temp boolean, mateyou boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  return query select s.id, s.name, s.is_admin, (s.pin is not null),
                      coalesce(s.locked, false), coalesce(s.pin_temp, false),
                      (s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin))
                 from staff s order by s.name;
end; $function$;
CREATE OR REPLACE FUNCTION public.mateyou_claim(p_verifier text, p_code text)
 RETURNS TABLE(id bigint, name text, is_admin boolean, avatar_url text, pin_temp boolean, token text, link text, err text, pp boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare h mateyou_handoffs; st text;
begin
  if coalesce(p_verifier, '') !~ '^[0-9a-f]{64}$' or coalesce(p_code, '') !~ '^[0-9]{4}$' then return; end if;
  st := left(_token_hash(p_verifier), 32);
  select * into h from mateyou_handoffs where state_hash = _token_hash(st) and expires_at > now() for update;
  if h.state_hash is null then return; end if;
  if h.code_hash <> _token_hash(st || ':' || p_code) then
    if h.tries + 1 >= 5 then
      delete from mateyou_handoffs where state_hash = h.state_hash;
      return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, null::text,
        '숫자를 5번 틀렸어요. 메이트유 로그인을 다시 해 주세요.'::text, null::boolean;
    else
      update mateyou_handoffs set tries = tries + 1 where state_hash = h.state_hash;
      return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text, null::text,
        '숫자가 맞지 않아요.'::text, null::boolean;
    end if;
    return;
  end if;
  delete from mateyou_handoffs where state_hash = h.state_hash;
  return query select r.id, r.name, r.is_admin, r.avatar_url, r.pin_temp, r.token, r.link, r.err, r.pp from _mateyou_resolve(h.member_id, h.pp, h.prof) r;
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
  if s.id is null then return; end if;                       -- 이름 없음 → 빈 결과 (staff_signin 과 같아요)
  if s.locked then
    return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
      '계정이 잠겼어요. 관리자에게 문의하세요.'::text;
    return;
  end if;
  if s.pin is not null and s.pin = p_pin then
    if not t.pp and not coalesce(s.is_admin, false) then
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
           else format('PIN이 틀렸어요. (남은 시도 %s회)', 5 - n) end;
  end if;
exception when unique_violation then
  return query select null::bigint, null::text, null::boolean, null::text, null::boolean, null::text,
    '잠시 뒤 다시 시도해 주세요.'::text;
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
   where ss.staff_id = s.id and s.mateyou_pp = false and not coalesce(s.is_admin, false);
  get diagnostics n_r = row_count;
  update mateyou_sync_state set last_ts = t, synced_at = now() where mateyou_sync_state.id = 1;
  return query select count(*) filter (where s.mateyou_member_id is not null)::int,
                      count(*) filter (where s.mateyou_pp)::int,
                      count(*) filter (where s.mateyou_pp = false and not coalesce(s.is_admin, false))::int,
                      n_r, null::text
                 from staff s;
end $function$;
CREATE OR REPLACE FUNCTION public.use_mateyou_avatar(p_staff_id bigint, p_pin text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff;
begin
  v := _verify(p_staff_id, p_pin);
  if v.id is null then raise exception 'PIN이 올바르지 않습니다'; end if;
  if v.mateyou_member_id is null or v.mateyou_pin_tag is distinct from _mateyou_pin_tag(v.pin) or v.mateyou_avatar is null then
    raise exception '메이트유 사진이 없어요'; end if;
  update staff set avatar_url = v.mateyou_avatar where staff.id = v.id;
  return v.mateyou_avatar;
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_remind_mateyou_link(p_admin_id bigint, p_pin text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; n int;
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  insert into staff_notifications(staff_id, kind, title, body, link)
    select s.id, 'mateyou_link_reminder', '메이트유 계정 연결',
           '모에 스케줄을 메이트유 계정으로 써요. 한 번만 연결해 두면 다음부터 바로 들어와요.',
           jsonb_build_object('tab', 'schedule')
      from staff s
     where s.pin is not null
       and s.id <> p_admin_id
       and not (s.mateyou_member_id is not null and s.mateyou_pin_tag is not distinct from _mateyou_pin_tag(s.pin))
       and not exists (select 1 from staff_notifications x
                        where x.staff_id = s.id and x.kind = 'mateyou_link_reminder'
                          and x.created_at > now() - interval '12 hours');
  get diagnostics n = row_count;
  return n;
end; $function$;
create view public.swap_view as  SELECT sw.id,
    sw.shift_id,
    sw.status,
    sw.reason,
    sw.created_at,
    sw.requester_id,
    rq.name AS requester_name,
    sw.taker_id,
    tk.name AS taker_name,
    sh.work_date,
    sh.workplace,
    sh.start_time,
    sh.end_time
   FROM (((swap_requests sw
     JOIN shifts sh ON ((sh.id = sw.shift_id)))
     JOIN staff rq ON ((rq.id = sw.requester_id)))
     LEFT JOIN staff tk ON ((tk.id = sw.taker_id)));
create view public.closure_view as  SELECT work_date,
    workplace
   FROM closures;
create view public.swap_comment_view as  SELECT c.id,
    c.request_id,
    c.author_id,
    COALESCE(st.name, '(삭제됨)'::text) AS author_name,
    st.avatar_url AS avatar,
    c.body,
    c.created_at
   FROM (swap_comments c
     LEFT JOIN staff st ON ((st.id = c.author_id)))
  ORDER BY c.created_at;
create view public.application_view as  SELECT a.id,
    a.shift_id,
    a.applicant_id,
    st.name AS applicant_name,
    sh.work_date,
    sh.workplace
   FROM ((slot_applications a
     JOIN staff st ON ((st.id = a.applicant_id)))
     JOIN shifts sh ON ((sh.id = a.shift_id)))
  WHERE (a.status = 'open'::text);
create view public.day_event_view as  SELECT work_date,
    workplace,
    event
   FROM day_events;
create view public.night_view as  SELECT work_date,
    workplace,
    hours
   FROM night_days;
create view public.shift_view as  SELECT sh.id,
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
   FROM (shifts sh
     LEFT JOIN staff st ON ((st.id = sh.staff_id)));
create view public.schedule_status_view as  SELECT ym,
    published,
    submit_open
   FROM schedule_status;
create view public.submission_answer_view as  SELECT a.staff_id,
    s.name AS staff_name,
    a.ym,
    a.qkey,
    a.choice
   FROM (submission_answers a
     JOIN staff s ON ((s.id = a.staff_id)));
create view public.submission_night_view as  SELECT id,
    ym,
    label,
    sort,
    workplace,
    work_date,
    hours
   FROM submission_night_q;
create view public.night_member_view as  SELECT nm.id,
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
   FROM (night_members nm
     LEFT JOIN staff st ON ((st.id = nm.staff_id)))
  ORDER BY nm.id;
grant all on public.swap_requests to service_role;grant select,insert,update,delete on public.swap_requests to anon,authenticated;
grant all on public.staff to service_role;grant select,insert,update,delete on public.staff to anon,authenticated;
grant all on public.shifts to service_role;grant select,insert,update,delete on public.shifts to anon,authenticated;
grant all on public.swap_view to service_role;grant select,insert,update,delete on public.swap_view to anon,authenticated;
grant all on public.night_days to service_role;grant select,insert,update,delete on public.night_days to anon,authenticated;
grant all on public.closure_view to service_role;grant select on public.closure_view to anon,authenticated;
grant all on public.slot_applications to service_role;grant select,insert,update,delete on public.slot_applications to anon,authenticated;
grant all on public.closures to service_role;grant select,insert,update,delete on public.closures to anon,authenticated;
grant all on public.swap_comment_view to service_role;grant select,insert,update,delete on public.swap_comment_view to anon,authenticated;
grant all on public.day_events to service_role;grant select,insert,update,delete on public.day_events to anon,authenticated;
grant all on public.application_view to service_role;grant select,insert,update,delete on public.application_view to anon,authenticated;
grant all on public.swap_comments to service_role;grant select,insert,update,delete on public.swap_comments to anon,authenticated;
grant all on public.day_event_view to service_role;grant select on public.day_event_view to anon,authenticated;
grant all on public.night_view to service_role;grant select on public.night_view to anon,authenticated;
grant all on public.push_subscriptions to service_role;grant select,insert,update,delete on public.push_subscriptions to anon,authenticated;
grant all on public.staff_sessions to service_role;
grant all on public.shift_view to service_role;grant select,insert,update,delete on public.shift_view to anon,authenticated;
grant all on public.submission_answers to service_role;grant select,insert,update,delete on public.submission_answers to anon,authenticated;
grant all on public.submission_night_q to service_role;grant select,insert,update,delete on public.submission_night_q to anon,authenticated;
grant all on public.night_members to service_role;grant select,insert,update,delete on public.night_members to anon,authenticated;
grant all on public.schedule_status_view to service_role;grant select on public.schedule_status_view to anon,authenticated;
grant all on public.submission_answer_view to service_role;grant select,insert,update,delete on public.submission_answer_view to anon,authenticated;
grant all on public.schedule_status to service_role;grant select,insert,update,delete on public.schedule_status to anon,authenticated;
grant all on public.submission_night_view to service_role;grant select on public.submission_night_view to anon,authenticated;
grant all on public.night_member_view to service_role;grant select,insert,update,delete on public.night_member_view to anon,authenticated;
grant all on public.staff_notifications to service_role;
grant all on public.closure_shift_backup to service_role;
grant all on public.mateyou_used_tickets to service_role;
grant all on public.mateyou_link_tickets to service_role;
grant all on public.mateyou_handoffs to service_role;
grant all on public.mateyou_sync_state to service_role;
grant all on public.day_short to service_role;
revoke all on function _mateyou_apply_prof(bigint,jsonb) from public;
revoke all on function _token_hash(text) from public;
revoke all on function staff_signout(bigint,text) from public;grant execute on function staff_signout(bigint,text) to anon,authenticated,service_role;
revoke all on function staff_signin(text,text) from public;grant execute on function staff_signin(text,text) to anon,authenticated,service_role;
revoke all on function set_my_avatar(bigint,text,text) from public;grant execute on function set_my_avatar(bigint,text,text) to anon,authenticated,service_role;
revoke all on function _verify(bigint,text) from public;
revoke all on function request_sub(bigint,text,bigint,text) from public;grant execute on function request_sub(bigint,text,bigint,text) to anon,authenticated,service_role;
revoke all on function accept_sub(bigint,text,bigint) from public;grant execute on function accept_sub(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function cancel_sub(bigint,text,bigint) from public;grant execute on function cancel_sub(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function claim_shift(bigint,text,bigint) from public;
revoke all on function admin_delete_shift(bigint,text,bigint) from public;grant execute on function admin_delete_shift(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function admin_delete_staff(bigint,text,bigint) from public;grant execute on function admin_delete_staff(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function _md_label(date) from public;
revoke all on function _ym_label(text) from public;
revoke all on function _add_notifications(bigint[],text,text,text,jsonb) from public;
revoke all on function my_notifications(bigint,text,integer) from public;grant execute on function my_notifications(bigint,text,integer) to anon,authenticated,service_role;
revoke all on function mark_my_notifications_read(bigint,text,bigint[]) from public;grant execute on function mark_my_notifications_read(bigint,text,bigint[]) to anon,authenticated,service_role;
revoke all on function admin_approve_application(bigint,text,bigint) from public;grant execute on function admin_approve_application(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function admin_remind_submission(bigint,text,text) from public;grant execute on function admin_remind_submission(bigint,text,text) to anon,authenticated,service_role;
revoke all on function admin_reset_pin(bigint,text,bigint) from public;grant execute on function admin_reset_pin(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function _mateyou_push_claims(text) from public;
revoke all on function _mateyou_is_img(text) from public;
revoke all on function admin_set_pin(bigint,text,bigint,text) from public;grant execute on function admin_set_pin(bigint,text,bigint,text) to anon,authenticated,service_role;
revoke all on function admin_set_guest_label(bigint,text,date,text,text,boolean) from public;grant execute on function admin_set_guest_label(bigint,text,date,text,text,boolean) to anon,authenticated,service_role;
revoke all on function _mateyou_prof(jsonb) from public;
revoke all on function admin_set_role(bigint,text,bigint,boolean) from public;grant execute on function admin_set_role(bigint,text,bigint,boolean) to anon,authenticated,service_role;
revoke all on function staff_day_shorts(bigint,text,date,date) from public;grant execute on function staff_day_shorts(bigint,text,date,date) to anon,authenticated,service_role;
revoke all on function admin_set_day_short(bigint,text,date,text,boolean) from public;grant execute on function admin_set_day_short(bigint,text,date,text,boolean) to anon,authenticated,service_role;
revoke all on function set_my_shift_time(bigint,text,text,bigint,text,text) from public;grant execute on function set_my_shift_time(bigint,text,text,bigint,text,text) to anon,authenticated,service_role;
revoke all on function admin_import_shifts(bigint,text,text,jsonb,boolean) from public;grant execute on function admin_import_shifts(bigint,text,text,jsonb,boolean) to anon,authenticated,service_role;
revoke all on function admin_unlock_staff(bigint,text,bigint) from public;grant execute on function admin_unlock_staff(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function admin_set_day_event(bigint,text,date,text,text) from public;grant execute on function admin_set_day_event(bigint,text,date,text,text) to anon,authenticated,service_role;
revoke all on function set_my_instagram(bigint,text,text) from public;grant execute on function set_my_instagram(bigint,text,text) to anon,authenticated,service_role;
revoke all on function my_instagram(bigint,text) from public;
revoke all on function my_profile(bigint,text) from public;grant execute on function my_profile(bigint,text) to anon,authenticated,service_role;
revoke all on function admin_add_staff(bigint,text,text,text,boolean) from public;grant execute on function admin_add_staff(bigint,text,text,text,boolean) to anon,authenticated,service_role;
revoke all on function admin_rename_staff(bigint,text,bigint,text) from public;grant execute on function admin_rename_staff(bigint,text,bigint,text) to anon,authenticated,service_role;
revoke all on function admin_set_instagram(bigint,text,bigint,text) from public;grant execute on function admin_set_instagram(bigint,text,bigint,text) to anon,authenticated,service_role;
revoke all on function admin_add_shift(bigint,text,date,text,text,text,bigint,text,text) from public;grant execute on function admin_add_shift(bigint,text,date,text,text,text,bigint,text,text) to anon,authenticated,service_role;
revoke all on function admin_update_shift(bigint,text,bigint,text,text,bigint,text) from public;grant execute on function admin_update_shift(bigint,text,bigint,text,text,bigint,text) to anon,authenticated,service_role;
revoke all on function admin_set_day_off(bigint,text,date,text,boolean) from public;grant execute on function admin_set_day_off(bigint,text,date,text,boolean) to anon,authenticated,service_role;
revoke all on function apply_slot(bigint,text,bigint) from public;grant execute on function apply_slot(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function cancel_application(bigint,text,bigint) from public;grant execute on function cancel_application(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function admin_reject_application(bigint,text,bigint) from public;grant execute on function admin_reject_application(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function admin_set_default_pin(bigint,text,text) from public;grant execute on function admin_set_default_pin(bigint,text,text) to anon,authenticated,service_role;
revoke all on function set_my_pin(bigint,text,text) from public;grant execute on function set_my_pin(bigint,text,text) to anon,authenticated,service_role;
revoke all on function admin_set_night(bigint,text,date,text,boolean,text) from public;grant execute on function admin_set_night(bigint,text,date,text,boolean,text) to anon,authenticated,service_role;
revoke all on function admin_remove_night_member(bigint,text,bigint) from public;grant execute on function admin_remove_night_member(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function admin_add_night_member(bigint,text,date,text,bigint,text) from public;grant execute on function admin_add_night_member(bigint,text,date,text,bigint,text) to anon,authenticated,service_role;
revoke all on function add_swap_comment(bigint,text,bigint,text) from public;grant execute on function add_swap_comment(bigint,text,bigint,text) to anon,authenticated,service_role;
revoke all on function delete_swap_comment(bigint,text,bigint) from public;grant execute on function delete_swap_comment(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function save_push_subscription(bigint,text,text,text,text) from public;grant execute on function save_push_subscription(bigint,text,text,text,text) to anon,authenticated,service_role;
revoke all on function delete_push_subscription(text) from public;
revoke all on function staff_directory() from public;grant execute on function staff_directory() to anon,authenticated,service_role;
revoke all on function submit_shift(bigint,text,text,jsonb) from public;grant execute on function submit_shift(bigint,text,text,jsonb) to anon,authenticated,service_role;
revoke all on function admin_del_night_q(bigint,text,bigint) from public;grant execute on function admin_del_night_q(bigint,text,bigint) to anon,authenticated,service_role;
revoke all on function admin_set_published(bigint,text,text,boolean) from public;grant execute on function admin_set_published(bigint,text,text,boolean) to anon,authenticated,service_role;
revoke all on function my_submission(bigint,text,text) from public;grant execute on function my_submission(bigint,text,text) to anon,authenticated,service_role;
revoke all on function admin_assign_from_submission(bigint,text,date,text,bigint[]) from public;grant execute on function admin_assign_from_submission(bigint,text,date,text,bigint[]) to anon,authenticated,service_role;
revoke all on function admin_set_submit_open(bigint,text,text,boolean) from public;grant execute on function admin_set_submit_open(bigint,text,text,boolean) to anon,authenticated,service_role;
revoke all on function admin_add_night_q(bigint,text,text,text,date,text,text) from public;grant execute on function admin_add_night_q(bigint,text,text,text,date,text,text) to anon,authenticated,service_role;
revoke all on function _b64url(text) from public;
revoke all on function _mateyou_claims(text) from public;
revoke all on function _mateyou_pin_tag(text) from public;
revoke all on function admin_set_assignment(bigint,text,date,bigint,text) from public;grant execute on function admin_set_assignment(bigint,text,date,bigint,text) to anon,authenticated,service_role;
revoke all on function admin_move_shift(bigint,text,bigint,text) from public;grant execute on function admin_move_shift(bigint,text,bigint,text) to anon,authenticated,service_role;
revoke all on function _mateyou_session(bigint) from public;
revoke all on function _mateyou_resolve(uuid,boolean,jsonb) from public;
revoke all on function _mateyou_link_member(text) from public;
revoke all on function mateyou_join(text,text) from public;grant execute on function mateyou_join(text,text) to anon,authenticated,service_role;
revoke all on function mateyou_signin(text,text) from public;grant execute on function mateyou_signin(text,text) to anon,authenticated,service_role;
revoke all on function admin_staff_directory(bigint,text) from public;grant execute on function admin_staff_directory(bigint,text) to anon,authenticated,service_role;
revoke all on function mateyou_claim(text,text) from public;grant execute on function mateyou_claim(text,text) to anon,authenticated,service_role;
revoke all on function mateyou_link(text,text,text) from public;grant execute on function mateyou_link(text,text,text) to anon,authenticated,service_role;
revoke all on function mateyou_partner_sync(text) from public;grant execute on function mateyou_partner_sync(text) to anon,authenticated,service_role;
revoke all on function use_mateyou_avatar(bigint,text) from public;grant execute on function use_mateyou_avatar(bigint,text) to anon,authenticated,service_role;
revoke all on function admin_remind_mateyou_link(bigint,text) from public;grant execute on function admin_remind_mateyou_link(bigint,text) to anon,authenticated,service_role;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role; alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;