-- 팀을 나눈 뒤의 자료와 시험 도구
insert into staff(name, pin) values ('HMK관리둘','333333'), ('빠진사람','333333'), ('HMK사람','333333'), ('TMK사람','333333');
update teams set name = 'TMK팀', title = 'TMK제목', slug = 'lab' where not is_home;
update teams set title = 'HMK제목' where is_home;
do $$
declare h bigint := (select id from teams where is_home); o bigint := (select id from teams where not is_home);
begin
  delete from team_members where staff_id in (3, 7);
  insert into team_members(team_id, staff_id, role) values (h,2,'admin'), (o,3,'admin'), (h,8,'admin'), (h,10,'staff'), (o,11,'staff') on conflict (team_id, staff_id) do update set role = excluded.role;
  update staff set waiting = true where id = 7;
  update staff set locked = true, instagram = 'x' where id in (10, 11);
  insert into team_months(team_id, ym, published, submit_open) values (o,'2027-01',true,false), (o,'2027-02',false,true);
end $$;
insert into shifts(work_date, workplace, start_time, end_time, staff_id, memo) values ('2027-01-14','메이드','','',10,'HMK옮길'), ('2027-01-14','시험점','','',11,'TMK옮길');
insert into shifts(work_date, workplace, start_time, end_time, guest_name, memo) values ('2027-01-15','데빌','','','손님','HMK'), ('2027-01-15','시험점','','','손님','TMK');
insert into shifts(work_date, workplace, start_time, end_time) values ('2027-01-16','데빌','',''), ('2027-01-16','시험점','',''), ('2027-01-17','데빌','',''), ('2027-01-17','시험점','',''), ('2027-02-17','데빌','',''), ('2027-02-17','시험점','','');
insert into slot_applications(shift_id, applicant_id) select id, case workplace when '데빌' then 10 else 11 end from shifts where work_date in ('2027-01-16') and staff_id is null;
insert into closures values ('2027-01-18','데빌'), ('2027-01-18','시험점');
insert into day_events values ('2027-01-13','데빌','HMK행사'), ('2027-01-13','시험점','TMK행사'), ('2027-02-13','데빌','HMKDRAFT행사'), ('2027-02-13','시험점','TMKDRAFT행사') on conflict (work_date, workplace) do update set event = excluded.event;
insert into night_days values ('2027-01-13','데빌','밤'), ('2027-01-13','시험점','밤');
insert into night_members(work_date, workplace, member_name) values ('2027-01-13','데빌','HMK밤손님'), ('2027-01-13','시험점','TMK밤손님'), ('2027-02-13','데빌','HMKDRAFT밤'), ('2027-02-13','시험점','TMKDRAFT밤');
insert into day_short values ('2027-01-13','데빌'), ('2027-01-13','시험점'), ('2027-02-13','데빌');
-- 팀에서 빠졌는데 근무와 신청이 남은 사람 (9)
alter table shifts disable trigger shifts_member; alter table night_members disable trigger night_members_member;   -- 지금은 생길 수 없는 자료라 막는 트리거를 잠깐 꺼요
insert into shifts(work_date, workplace, start_time, end_time, staff_id) values ('2027-01-21','데빌','','',9);
insert into night_members(work_date, workplace, staff_id) values ('2027-01-21','데빌',9);
alter table shifts enable trigger shifts_member; alter table night_members enable trigger night_members_member;
alter table slot_applications disable trigger slot_applications_member;
insert into slot_applications(shift_id, applicant_id) select id, 9 from shifts where work_date = '2027-01-16' and workplace = '데빌';
alter table slot_applications enable trigger slot_applications_member;
insert into submission_night_q(ym, label, workplace, work_date) values ('2027-02','HMK야간','데빌','2027-02-13'), ('2027-02','TMK야간','시험점','2027-02-13');
insert into submission_answers(team_id, staff_id, ym, qkey, choice) select t.id, case when t.is_home then 10 else 11 end, '2027-02', 'd:2027-02-08', '상관없음' from teams t;
insert into swap_requests(shift_id, requester_id, reason) select id, staff_id, left(memo, 3) || '사유' from shifts where work_date = '2027-01-14';
insert into swap_comments(request_id, author_id, body) select r.id, r.requester_id, left(r.reason, 3) || '댓글' from swap_requests r;
update shifts set status = 'seeking_sub' where id in (select shift_id from swap_requests where status = 'open');
insert into staff_notifications(staff_id, kind, title, link) select s, 'x', k || '알림', jsonb_build_object('workplace', w) from (values (4,'HMK','데빌'),(5,'TMK','시험점'),(6,'HMK','데빌'),(6,'TMK','시험점'),(2,'TMK','시험점'),(3,'HMK','데빌')) v(s, k, w);
-- 종합 관리자는 메이트유에 연결돼 있고, 10 번에는 예전 팀 관리자가 자기 메이트유를 붙여 둔 상태
update staff set mateyou_member_id = '00000000-0000-0000-0000-000000000001', mateyou_pin_tag = _mateyou_pin_tag(pin), mateyou_pp = true where id = 1;
update staff set mateyou_member_id = '00000000-0000-0000-0000-000000000010', mateyou_pin_tag = _mateyou_pin_tag(pin), mateyou_pp = true where id = 10;
-- 상태 줄이 없는 앞으로의 달에 짜는 중인 근무. 겹친 줄 막기를 넣기 전에 이미 두 번 들어간 근무 (휴무를 풀 때 그대로 되살아나야 해요)
insert into shifts(work_date, workplace, start_time, end_time, staff_id, memo) values ('2027-06-10','데빌','','',4,'HMKDRAFT'), ('2027-06-10','시험점','','',5,'TMKDRAFT');
alter table shifts disable trigger shifts_once;
insert into shifts(work_date, workplace, start_time, end_time, staff_id) values ('2027-01-23','데빌','','',4), ('2027-01-23','데빌','','',4);
alter table shifts enable trigger shifts_once;
insert into push_subscriptions(staff_id, endpoint, p256dh, auth) values (9, 'p9', 'a', 'b');
-- 요일별 기본 인원: 두 팀에 똑같이. 첫 매장은 날마다 주간 3명, 둘째 매장은 월요일에 닫음. 2월 22일(월)은 닫기 전에 넣은 근무가 있음
insert into shifts(work_date, workplace, start_time, end_time) values ('2027-02-22','마츠리','',''), ('2027-02-22','시험점둘','','');
insert into store_week(workplace, dow, open, day_need) select w, d, true, 3 from unnest(array['데빌','시험점']) w, generate_series(1, 7) d union all select w, 1, false, null from unnest(array['마츠리','시험점둘']) w;
-- 메이트유가 서명한 표를 흉내 내 로그인 (열쇠는 base.sql 의 시험용 값). {token 이 있나, 누구}
create function t_ticket(sub text) returns text language plpgsql security definer set search_path to 'public' as $$
declare v text := repeat('ab', 32); h text; p text; k text := (select decrypted_secret from vault.decrypted_secrets where name = 'mateyou_link_secret');
begin
  h := rtrim(translate(encode(convert_to('{"alg":"HS256"}', 'UTF8'), 'base64'), E'+/\n', '-_'), '=');
  p := rtrim(translate(encode(convert_to(json_build_object('iss','mateyou','aud','moetable','sub',sub,'pp',true,'jti',gen_random_uuid(),'state',left(_token_hash(v), 32),'exp',extract(epoch from now())::bigint + 60)::text, 'UTF8'), 'base64'), E'+/\n', '-_'), '=');
  return h || '.' || p || '.' || rtrim(translate(encode(extensions.hmac(h || '.' || p, k, 'sha256'), 'base64'), E'+/\n', '-_'), '=');
end $$;
create function t_mateyou(sub text) returns text language plpgsql security definer set search_path to 'public' as $$
declare r record;
begin
  select * into r from mateyou_signin(t_ticket(sub), repeat('ab', 32));
  return coalesce(r.name, '없음') || '/' || (r.token is not null) || '/' || (r.link is not null) || coalesce('/' || r.err, '');
end $$;
-- 빠진 사람이 같은 메이트유로 새로 가입해 모든 팀을 하나씩 골라 봐요. {들어간 팀, 기다리나}. mid 는 메이트유로 들어온 뒤 가입하기 전에 하는 일
create function t_comeback(sub text, mid text default null) returns text language plpgsql security definer set search_path to 'public' as $$
declare r record; n record; t bigint;
begin
  select * into r from mateyou_signin(t_ticket(sub), repeat('ab', 32));
  if r.link is null then return coalesce(r.err, '새 가입이 아님 ' || coalesce(r.name, '')); end if;
  if mid is not null then execute mid; end if;
  select * into n from mateyou_join(r.link, '돌아온이');
  if n.token is null then return '가입 못 함 ' || n.err; end if;
  for t in select id from teams order by id loop
    begin perform join_teams(n.id, n.token, array[t]); exception when others then if sqlerrm <> '고를 수 없는 팀이에요' then raise; end if; end;
  end loop;
  return coalesce((select string_agg(case when x.is_home then '본점' else '새 팀' end, ',' order by x.id) from team_members m join teams x on x.id = m.team_id where m.staff_id = n.id), '없음') || ' 기다림 ' || (select waiting from staff where id = n.id);
end $$;
-- PIN 을 다섯 번 틀린 뒤: PIN 로그인의 답과 메이트유 로그인의 답
create function t_locked(nm text, pn text, sub text) returns text language plpgsql security definer set search_path to 'public' as $$
declare e text;
begin
  for i in 1..5 loop perform staff_signin(nm, '99999' || i); end loop;
  select err into e from staff_signin(nm, pn);
  return (select locked from staff where name = nm) || '|' || e || '|' || t_mateyou(sub);
end $$;
insert into staff_sessions(token_hash, staff_id) select _token_hash('tk_' || r), i from (values ('super',1),('homeAdmin',2),('t2Admin',3),('homeStaff',4),('t2Staff',5),('dual',6),('waiting',7),('gone',9),('p10',10)) v(r, i);

-- 메이트유로 로그인한 세션 (my_<이름>). 이름 · PIN 세션(tk_<이름>)과 견줘요
update staff set mateyou_member_id = ('00000000-0000-0000-0000-0000000000' || lpad(id::text, 2, '0'))::uuid, mateyou_pin_tag = _mateyou_pin_tag(pin), mateyou_pp = true where id in (2, 4, 6, 7, 9);
insert into staff_sessions(token_hash, staff_id) select _token_hash('my_' || r), i from (values ('homeAdmin',2),('homeStaff',4),('dual',6),('waiting',7),('gone',9)) v(r, i);
insert into mateyou_sessions select _token_hash('my_' || r) from unnest(array['homeAdmin','homeStaff','dual','waiting','gone']) r;

delete from team_removed; delete from team_removed_members;   -- 위에서 자료를 맞추느라 뺀 것
-- 근무가 하나도 없는 사람 (계정 지우기는 이런 사람만)
with n as (insert into staff(name, pin) values ('HMK빈사람','333333'), ('TMK빈사람','333333') returning id, name) insert into team_members(team_id, staff_id) select t.id, n.id from n join teams t on t.is_home = (n.name like 'HMK%');

create function t_targets() returns json language sql as $$
  select json_object_agg(k, j) from (select case when t.is_home then 'home' else 't2' end k, json_build_object('team', t.id,
    'wp', case when t.is_home then '데빌' else '시험점' end, 'wp2', case when t.is_home then '마츠리' else '시험점둘' end,
    'person', case when t.is_home then 10 else 11 end,
    'bare', (select id from staff where name = case when t.is_home then 'HMK빈사람' else 'TMK빈사람' end),
    'shift', (select min(id) from shifts x where work_date = '2027-01-13' and x.workplace in ('데빌','시험점') and (x.workplace = '데빌') = t.is_home),
    'slot', (select min(id) from shifts x where work_date = '2027-01-17' and (x.workplace = '데빌') = t.is_home),
    'app', (select min(a.id) from slot_applications a join shifts x on x.id = a.shift_id where (x.workplace = '데빌') = t.is_home),
    'req', (select min(r.id) from swap_requests r join shifts x on x.id = r.shift_id where (x.workplace <> '시험점') = t.is_home),
    'cm', (select min(c.id) from swap_comments c join swap_requests r on r.id = c.request_id join shifts x on x.id = r.shift_id where (x.workplace <> '시험점') = t.is_home),
    'nm', (select min(id) from night_members x where (x.workplace = '데빌') = t.is_home), 'nq', (select min(id) from submission_night_q x where (x.workplace = '데빌') = t.is_home)) j from teams t) z;
$$;
-- 팀별 자료의 지문
create function t_fp() returns json language sql as $$
  select json_object_agg(case when t.is_home then 'home' else 't2' end, md5(concat_ws('|',
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from shifts x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(to_jsonb(x)::text, ',' order by x.id) from night_members x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(x::text, ',' order by x::text) from closures x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(x::text, ',' order by x::text) from day_events x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(x::text, ',' order by x::text) from night_days x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(x.work_date || x.workplace, ',' order by x::text) from day_short x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(x::text, ',' order by x.id) from submission_night_q x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(x.staff_id || x.qkey || x.choice, ',' order by x.staff_id, x.qkey) from submission_answers x where x.team_id = t.id),
    (select string_agg(x.id || x.status, ',' order by x.id) from swap_requests x join shifts h on h.id = x.shift_id join stores s on s.name = h.workplace where s.team_id = t.id),
    (select string_agg(x.id || x.body, ',' order by x.id) from swap_comments x join swap_requests r on r.id = x.request_id join shifts h on h.id = r.shift_id join stores s on s.name = h.workplace where s.team_id = t.id),
    (select string_agg(x.shift_id || '-' || x.applicant_id || x.status, ',' order by x.id) from slot_applications x join shifts h on h.id = x.shift_id join stores s on s.name = h.workplace where s.team_id = t.id),
    (select string_agg(x.ym || x.published || x.submit_open || coalesce(x.submit_until::text, ''), ',' order by x.ym) from team_months x where x.team_id = t.id),
    (select string_agg(x.starts || '~' || x.ends || x.weeks || x.due_before, ',' order by x.starts) from submit_rules x where x.team_id = t.id), (select string_agg(x.starts || coalesce(x.submit_open::text, '') || coalesce(x.submit_until::text, '') || x.published, ',' order by x.starts) from submit_periods x where x.team_id = t.id),
    (select string_agg(x.starts || '-' || x.staff_id, ',' order by x.starts, x.staff_id) from submit_sends x where x.team_id = t.id),
    (select string_agg(x::text, ',' order by x::text) from store_week x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(x::text, ',' order by x::text) from store_day_plan x join stores s on s.name = x.workplace where s.team_id = t.id),
    (select string_agg(to_jsonb(x)::text, ',' order by x.name) from stores x where x.team_id = t.id), to_jsonb(t)::text,
    -- 이 팀에만 있는 사람 (두 팀 사람은 양쪽이 바꿀 수 있어서 빼요)
    (select string_agg(to_jsonb(p)::text || m.role || m.submits, ',' order by p.id) from staff p join team_members m on m.staff_id = p.id where m.team_id = t.id and p.id not in (1, 6)))))
  from teams t;
$$;
-- 손님 역할로 한 번 부르고 되돌려요. {v: 답, e: 오류, fp: 부른 뒤 지문, c: 되돌리기 전에 읽은 확인값}
create function t_run(q text, h text, chk text default null) returns json language plpgsql as $$
declare v text; e text; f json; c text;
begin
  begin
    perform set_config('request.headers', h, true);
    begin
      set local role anon;
      execute q into v;
    exception when others then e := sqlerrm; v := null; end;
    reset role;
    f := t_fp();
    if chk is not null then execute replace(chk, '$r', coalesce(quote_literal(v), 'null')) into c; end if;
    raise exception 'back' using errcode = 'ZZ999';
  exception when sqlstate 'ZZ999' then null; end;
  return json_build_object('v', v, 'e', e, 'fp', f, 'c', c);
end $$;
-- 두 주소 시험: 본점 주소에도 보이기를 켜고 끄고, 매장 하나를 열어요 (부르는 쪽이 손님이라 관리자 권한으로)
create function t_home(o boolean, w text) returns text language plpgsql security definer set search_path to 'public' as $$ begin update teams set on_home = o where not is_home; update stores set hidden = false where name = w; return ''; end $$;
create function t_home(o boolean, w text, q text) returns text language plpgsql as $$ declare v text; begin perform t_home(o, w); execute q into v; return v; end $$;   -- 바꾼 뒤에 손님 역할 그대로 읽기
create function t_app9() returns bigint language sql security definer as $$ select id from public.slot_applications where applicant_id = 9 $$;
create function t_own9(k text) returns bigint language sql security definer as $$ select case k when 'd' then (select id from public.shifts where staff_id = 9) else (select id from public.night_members where staff_id = 9) end $$;
create function t_store(w text) returns text language sql security definer set search_path to 'public' as $$ select '' from stores where name = w and hidden $$;
update team_months set submit_until = '2027-01-25' where ym = '2027-02' and team_id = (select id from teams where is_home);
insert into admin_logs(team_id, staff_id, staff_name, kind, body) select id, null, 'x', 'seed', jsonb_build_object('n', case when is_home then 'HMK기록' else 'TMK기록' end) from teams;
-- 여러 문장을 차례로 (앞의 바뀐 것이 뒤에 보이게). $u 는 바로 앞에서 받은 undo. 되돌리기가 거절되면 그 글을 답으로 (그 문장만 취소)
create function t_seq(l text[]) returns text language plpgsql as $$
declare q text; v text; u text; begin
  foreach q in array l loop
    begin execute replace(q, '$u', coalesce(quote_literal(u), 'null') || '::jsonb') into v;
    exception when raise_exception then return sqlerrm; end;
    if v like '{%"undo"%' then u := v::jsonb->'undo'; end if;
  end loop; return v; end $$;
create function t_shift(d date, last boolean default true) returns bigint language sql security definer set search_path to 'public' as $$ select case when last then max(id) else min(id) end from shifts where work_date = d $$;
create function t_slot14(app boolean) returns void language sql security definer set search_path to 'public' as $$
  with n as (insert into shifts(work_date, workplace, start_time, end_time, memo) values ('2027-01-14', '메이드', '18:00', '23:00', '손으로 올림') returning id) insert into slot_applications(shift_id, applicant_id) select id, 10 from n where app $$;
create function t_swap12(s bigint) returns void language sql security definer set search_path to 'public' as $$ update shifts set staff_id = s where work_date = '2027-01-12' and workplace = '메이드' $$;
create function t_night22(s bigint) returns void language sql security definer set search_path to 'public' as $$ update night_members set staff_id = s where work_date = '2027-01-22' $$;
insert into staff_sessions(token_hash, staff_id) values (_token_hash('tk_p8'), 8);

-- 같은 이름 (supabase-v2-same-name.sql). 여러 문장을 차례로 부르고 답을 이어요. 오류는 !글
create function t_steps(variadic q text[]) returns text language plpgsql security definer set search_path to 'public' as $$
declare x text; v text; o text[] := '{}';
begin
  foreach x in array q loop
    v := null; begin if x ~* '^ *select' then execute x into v; else execute x; end if; exception when others then v := '!' || sqlerrm; end;
    o := o || coalesce(v, '');
  end loop;
  return array_to_string(o, ' | ');
end $$;
-- 본점팀에 PIN 쓰는 하나가 있고, 새 하나가 메이트유로 가입해 본점팀에 들어온 상태. pin 이 null 이면 먼저 있던 하나도 메이트유뿐이에요
create function t_twin(pin text, wait boolean default false) returns text language plpgsql security definer set search_path to 'public' as $$
declare a bigint; n record; h bigint := (select id from teams where is_home);
begin
  insert into staff(name, pin, created_at) values ('하나', pin, '2026-05-02 12:00+09') returning id into a; insert into team_members(team_id, staff_id) values (h, a);
  insert into staff_sessions(token_hash, staff_id) values (_token_hash('tk_a'), a);
  if pin is null then update staff set mateyou_member_id = '00000000-0000-0000-0000-0000000000aa', mateyou_pin_tag = _mateyou_pin_tag(null), mateyou_pp = true where id = a; end if;
  select * into n from mateyou_join_same((select link from mateyou_signin(t_ticket('00000000-0000-0000-0000-0000000000bb'), repeat('ab', 32))), '하나', true);
  insert into staff_sessions(token_hash, staff_id) values (_token_hash('tk_b'), n.id);
  if not wait then insert into team_members(team_id, staff_id) values (h, n.id); update staff set waiting = false where id = n.id; end if;
  return '';
end $$;
create function t_a() returns bigint language sql security definer as $$ select min(id) from public.staff where name = '하나' $$;
create function t_b() returns bigint language sql security definer as $$ select max(id) from public.staff where name = '하나' $$;
create function t_who(i bigint) returns text language sql security definer as $$ select case i when t_a() then '먼저' when t_b() then '새로' else coalesce(i::text, '없음') end $$;
create function t_as(tk text, q text) returns text language plpgsql security definer set search_path to 'public' as $$ declare v text; o text := current_setting('request.headers', true); begin perform set_config('request.headers', case when tk is null then '{}' else json_build_object('x-moe-token', tk)::text end, true); execute q into v; perform set_config('request.headers', o, true); return v; end $$;

-- ── 퇴사 처리 ──
-- 그 사람이 들어오는 세 길: 켜 둔 로그인 | 이름+PIN | 메이트유
create function t_door(p bigint) returns text language plpgsql security definer set search_path to 'public' as $$
declare k text := 'tk_' || (array['','','','homeStaff','','dual','waiting','','gone','p10'])[p]; a text; b text;
begin
  begin a := my_profile(p, k)->>'name'; exception when raise_exception then a := sqlerrm; end;
  select coalesce(x.err, 'PIN ' || x.name) into b from staff s cross join lateral staff_signin(s.name, '333333') x where s.id = p;
  return a || '|' || b || '|' || t_mateyou('00000000-0000-0000-0000-0000000000' || lpad(p::text, 2, '0'));
end $$;
create function t_bare(p bigint) returns text language sql security definer set search_path to 'public' as $$
  delete from shifts where staff_id = p; delete from night_members where staff_id = p; select '' $$;
create function t_put4() returns text language sql security definer set search_path to 'public' as $$ insert into shifts(work_date, workplace, start_time, end_time, staff_id) values ('2027-01-13', '데빌', '', '', 4); select '' $$;
-- 6번(겸업)의 사흘 전 · 오늘 · 이틀 뒤 근무와 야간
create function t_work6() returns text language plpgsql security definer set search_path to 'public' as $$
declare d date := ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date;
begin
  delete from shifts where staff_id = 6; delete from closures; delete from store_week;
  insert into shifts(work_date, workplace, start_time, end_time, staff_id) values (d - 3, '데빌', '', '', 6), (d, '시험점', '', '', 6), (d + 2, '데빌', '', '', 6);
  insert into night_members(work_date, workplace, staff_id) values (d - 3, '데빌', 6), (d, '데빌', 6), (d + 2, '데빌', 6);
  insert into team_months(team_id, ym, published) select id, to_char(d - 3, 'YYYY-MM'), true from teams on conflict (team_id, ym) do update set published = true;
  update staff set avatar_url = 'https://p/6.jpg', instagram = 'ig6' where id = 6; return '';
end $$;
create function t_break(p bigint) returns text language sql security definer set search_path to 'public' as $$ update staff set pin = '999999' where id = p; select '' $$;   -- PIN 이 바뀌면 메이트유 연결이 풀려요
create function t_hist(m text, p bigint) returns text language sql security definer set search_path to 'public' as $$ insert into mateyou_members(staff_id, member_id) values (p, m::uuid); select '' $$;
create function t_link(sub text, nm text, pn text) returns text language plpgsql security definer set search_path to 'public' as $$
declare r record; begin select * into r from mateyou_signin(t_ticket(sub), repeat('ab', 32)); select * into r from mateyou_link(r.link, nm, pn); return coalesce(r.err, '들어감 ' || r.name); end $$;
create function t_first(sub text) returns text language plpgsql security definer set search_path to 'public' as $$
declare r record; begin
  select * into r from mateyou_signin(t_ticket(sub), repeat('ab', 32)); select * into r from mateyou_join(r.link, '첫가입');
  return (my_profile(r.id, r.token)->>'name') || '/' || (my_team_choices(r.id, r.token)->>'via') || '/' || t_mateyou(sub); end $$;
create function t_after_leave6() returns text language plpgsql security definer set search_path to 'public' as $$ begin perform t_work6(); perform admin_leave_staff(1, 'tk_super', 6); return ''; end $$;
create function t_pic1() returns text language plpgsql security definer set search_path to 'public' as $$ begin perform t_work6(); delete from team_members where staff_id = 1; update staff set avatar_url = 'https://p/1.jpg' where id = 1; update shifts set staff_id = 1 where staff_id = 6 and work_date = (select min(work_date) from shifts where staff_id = 6); return ''; end $$;
create function t_unlink(p bigint) returns text language sql security definer set search_path to 'public' as $$ update staff set mateyou_member_id = null, mateyou_pin_tag = null, mateyou_pp = null where id = p; select '' $$;   -- PIN 이 바뀐 뒤 메이트유 동기화가 지나간 모양
-- 6번이 본점만 그만뒀는데 본점 앞날 근무가 남은 모양 (지금은 생길 수 없어요)
create function t_over6() returns text language sql security definer set search_path to 'public' as $$
  insert into night_members(work_date, workplace, staff_id) values ('2027-01-20', '데빌', 6); delete from team_members m using teams t where t.id = m.team_id and t.is_home and m.staff_id = 6; select '' $$;
create function t_over6(k text) returns bigint language sql security definer set search_path to 'public' as $$ select case k when 'day' then (select id from shifts where staff_id = 6 and workplace = '데빌' and work_date = '2027-01-20') else (select id from night_members where staff_id = 6 and work_date = '2027-01-20') end $$;
create function t_work6(home boolean) returns text language plpgsql security definer set search_path to 'public' as $$ begin perform t_work6(); update shifts set workplace = '데빌' where staff_id = 6; return ''; end $$;   -- 세 날 모두 본점
create function t_d(n int) returns date language sql as $$ select ((now() at time zone 'Asia/Seoul') - interval '6 hours')::date + n $$;
create function t_today4() returns text language sql security definer set search_path to 'public' as $$ delete from store_week; delete from closures; delete from shifts where work_date = t_d(0); insert into shifts(work_date, workplace, start_time, end_time, staff_id) values (t_d(0), '데빌', '', '', 4); select '' $$;
create function t_dayoff(o boolean) returns text language sql security definer set search_path to 'public' as $$ select admin_set_day_off(2, 'tk_homeAdmin', t_d(0), '데빌', o)::text $$;
create function t_who4() returns text language sql security definer set search_path to 'public' as $$ select string_agg(coalesce(staff_id::text, '빈'), ',') from shifts where work_date = t_d(0) and workplace = '데빌' $$;
create function t_older() returns text language sql security definer set search_path to 'public' as $$ update closure_shift_backup set closed_at = closed_at - interval '1 minute'; select '' $$;   -- 시험은 한 트랜잭션이라 닫은 때와 뺀 때가 같아져서, 먼저 닫은 것으로
create function t_past4(n int) returns text language sql security definer set search_path to 'public' as $$ delete from store_week; delete from closures; delete from shifts where work_date = t_d(n); insert into shifts(work_date, workplace, start_time, end_time, staff_id) values (t_d(n), '데빌', '', '', 4); select '' $$;
create function t_rows4(n int) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('d', t_d(n), 's', 4, 'w', null)) $$;
create function t_apply14() returns text language sql security definer set search_path to 'public' as $$ with n as (insert into shifts(work_date, workplace, start_time, end_time) values ('2027-01-14', '메이드', '18:00', '') returning id) insert into slot_applications(shift_id, applicant_id) select id, 10 from n; select '' $$;
create function t_nopin() returns text language sql security definer set search_path to 'public' as $$ update staff set pin = null where id in (9, 10); select '' $$;
-- 파트너+ 가 풀린 사람들: 2 · 8 팀 관리자(안 막힘) · 4 PIN 과 연결 · 6 PIN 이 바뀌어 연결이 풀림(안 막힘) · 10 PIN 없이 연결만. 날짜는 4번과 5번
create function t_info() returns text language plpgsql security definer set search_path to 'public' as $$ begin
  update staff set pin = null where id = 10;
  update staff set mateyou_member_id = ('00000000-0000-0000-0000-0000000000' || case id when 10 then 'e1' else 'd' || id end)::uuid, mateyou_pp = false, mateyou_pin_tag = case when id = 6 then 'x' else _mateyou_pin_tag(pin) end where id in (2, 4, 6, 8, 10);
  update staff set created_at = '2026-06-02 00:30+09' where id = 4; update staff set created_at = '2025-11-03 12:00+09' where id = 5;
  update staff_sessions set created_at = '2026-03-01 12:00+09' where staff_id = 4; update staff_sessions set created_at = '2026-09-05 00:10+09' where token_hash = _token_hash('tk_homeStaff'); delete from staff_sessions where staff_id = 5;
  return ''; end $$;
-- 프로필 사진: 주소에 팀 표식을 넣어 다른 팀에 나가는지 봐요
update staff set avatar_url = 'https://x.test/' || name || '.jpg' where id in (4, 5, 6, 7, 9);
create function t_pics() returns text language plpgsql security definer set search_path to 'public' as $$ declare o text := 'https://img.mateyou.me/profile-images/u/old.jpg'; begin
  update staff set mateyou_member_id = ('00000000-0000-0000-0000-0000000001' || lpad(id::text, 2, '0'))::uuid, mateyou_pp = true, mateyou_pin_tag = _mateyou_pin_tag(pin), mateyou_avatar = case when id = 4 then null else o end,
    avatar_url = case when id in (4, 8) then null when id = 6 then 'https://x.test/up.jpg' else o end where id in (2, 4, 5, 6, 8, 10, 11); return ''; end $$;
create function t_badfollow() returns text language plpgsql security definer set search_path to 'public' as $$ begin execute 'create or replace function _mateyou_follow_img(p_img jsonb) returns void language plpgsql as ''begin raise exception using message = ''''터짐''''; end'''; return ''; end $$;
create function t_drop_pp() returns text language sql security definer set search_path to 'public' as $$ update staff set mateyou_name = '뺌' where id = 4; select '' $$;   -- 4번은 이번 명단에 없음
create function t_sync(p_img jsonb, n int) returns text language plpgsql security definer set search_path to 'public' as $$
declare h text; p text; k text := (select decrypted_secret from vault.decrypted_secrets where name = 'mateyou_push_secret'); r record; begin
  h := rtrim(translate(encode(convert_to('{"alg":"HS256"}', 'UTF8'), 'base64'), E'+/\n', '-_'), '=');
  p := rtrim(translate(encode(convert_to((jsonb_build_object('iss','mateyou','aud','moetable','typ','pp_sync','jti',gen_random_uuid(),'ts',1000 + n,'exp',extract(epoch from now())::bigint + 60,'active',(select jsonb_agg(mateyou_member_id) from staff where mateyou_member_id is not null and mateyou_name is distinct from '뺌')) || case when p_img is null then '{}' else jsonb_build_object('img', p_img) end)::text, 'UTF8'), 'base64'), E'+/\n', '-_'), '=');
  select * into r from mateyou_partner_sync(h || '.' || p || '.' || rtrim(translate(encode(extensions.hmac(h || '.' || p, k, 'sha256'), 'base64'), E'+/\n', '-_'), '=')); return coalesce(r.err, ''); end $$;
-- 1월 14일 10번의 근무(대타 구하는 중)를 관리자가 고침
create function t_edit14(st text, who bigint) returns text language plpgsql security definer set search_path to 'public' as $$ begin perform admin_update_shift(2, 'tk_homeAdmin', (select id from shifts where staff_id = 10 and work_date = '2027-01-14' and status = 'seeking_sub'), st, '', who, null); return ''; end $$;

-- 제출 단위 (supabase-v2-periods.sql). 두 팀 모두 4월의 두 주만 2주 단위로 열어 둬요. 다른 달은 예전 그대로예요. 자세한 것은 period.mjs
create or replace function _biz_today() returns date language sql stable security definer set search_path to 'public' as $$ select '2026-12-31'::date $$;
insert into submit_rules(team_id, starts, ends, weeks) select id, '2027-04-05', '2027-04-18', 2 from teams;
insert into submit_periods(team_id, starts, ends, submit_open) select id, '2027-04-05', '2027-04-18', true from teams;
insert into submit_sends(team_id, starts, staff_id) select id, '2027-04-05', case when is_home then 10 else 11 end from teams;   -- 팀마다 한 사람은 냈어요
