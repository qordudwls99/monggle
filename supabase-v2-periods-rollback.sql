-- supabase-v2-periods.sql 되돌리기. 화면을 먼저 되돌린 뒤에 넣어요
-- N주 팀을 먼저 한 달로 돌리고 (_submit_rule_clear: 보이던 근무는 그대로, 안 보이던 것은 그대로), 뷰와 함수를 앞의 줄로 돌리고, 새 뷰와 함수를 지워요
-- 표 셋은 남겨요: 아무도 읽지 않고, 낸 기록이 사라지지 않아요. 낸 답은 처음부터 고치지 않았어요
-- 되돌린 뒤 옛 화면은 N주 팀도 달로 받아요. 이번 달과 다음 달의 받기가 열려 있어요
begin;
set local lock_timeout = '5s';
do $do$ declare r record; j jsonb; begin
  if to_regprocedure('public._submit_rule_clear(bigint)') is null then return; end if;
  for r in select distinct team_id from submit_rules loop execute 'select _submit_rule_clear($1)' into j using r.team_id; raise notice '팀 %: %', r.team_id, j; end loop;
end $do$;
create or replace function pg_temp.pd_view_back(v text) returns void language plpgsql as $patch$
declare d text := pg_get_viewdef(v::regclass);
begin
  if position('submit_rules' in d) = 0 then return; end if;
  -- 이은 두 줄을 빼고, 그 두 줄만큼 여는 괄호를 덜어요
  d := regexp_replace(d, '\n\s+LEFT JOIN submit_rules sr ON [^\n]*\n\s+LEFT JOIN submit_periods sp ON [^\n]*', '');
  d := regexp_replace(d, '\n   FROM \(\(', E'\n   FROM ');
  d := regexp_replace(d, 'COALESCE\(\s*CASE\s+WHEN \(sr\.team_id IS NOT NULL\) THEN COALESCE\(sp\.published, false\)\s+ELSE NULL::boolean\s+END, tm\.published', 'COALESCE(tm.published');
  if position('submit_' in d) > 0 or position('sp.' in d) > 0 then raise exception '% 의 정의가 기대와 달라서 되돌리지 않았어요', v; end if;
  execute format('create or replace view public.%I with (security_barrier = true) as ', v) || d;
end $patch$;
create or replace function pg_temp.pd_back(f text, a text, b text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(f::regprocedure);
begin
  if position(a in d) = 0 then return; end if;
  execute replace(d, a, b);
end $patch$;
do $do$ declare v text; begin
  foreach v in array array['shift_view','closure_view','day_event_view','night_view','night_member_view','application_view','rest_day_view'] loop perform pg_temp.pd_view_back(v); end loop;
  perform pg_temp.pd_back('public._store_month(text,date)', '_period_shown(s.team_id, p_date), ', '');
  perform pg_temp.pd_back('public.staff_day_shorts(bigint,text,date,date)', '_period_shown(s.team_id, d.work_date), ', '');
  perform pg_temp.pd_back('public.submit_shift(bigint,text,text,jsonb,bigint)', E'  if _weekly(t, p_ym, false) then raise exception ''이 팀은 제출 단위가 바뀌었어요. 화면을 새로고침한 뒤 다시 제출해 주세요''; end if;\n', '');
  perform pg_temp.pd_back('public.admin_set_submit_open(bigint,text,text,boolean,bigint)', ' if p_open and _weekly(t, p_ym, false) then raise exception ''화면을 새로고침해 주세요''; end if;', '');
  perform pg_temp.pd_back('public.admin_set_submit_until(bigint,text,text,date,bigint)', E'  if _weekly(t, p_ym, false) then raise exception ''화면을 새로고침해 주세요''; end if;\n', '');
  perform pg_temp.pd_back('public.admin_set_published(bigint,text,text,boolean,bigint)', ' if p_pub and _weekly(t, p_ym, true) then raise exception ''화면을 새로고침해 주세요''; end if;', '');
  if to_regprocedure('public.admin_merge_staff(bigint,text,bigint,bigint)') is not null then
    perform pg_temp.pd_back('public.admin_merge_staff(bigint,text,bigint,bigint)', E'  update submit_sends x set staff_id = b.id where staff_id = a.id and not exists (select 1 from submit_sends y where y.team_id = x.team_id and y.starts = x.starts and y.staff_id = b.id);\n', ''); end if;
end $do$;
drop view if exists public.submit_period_view, public.submit_send_view, public.submit_rule_view;
drop function if exists public.submit_period(bigint, text, bigint, date, jsonb), public.admin_set_period(bigint, text, bigint, date, jsonb), public.admin_remind_period(bigint, text, bigint, date), public.admin_set_submit_rule(bigint, text, bigint, date, integer, integer),
  public._req_periods(), public._submit_rule_clear(bigint), public._shown_days(bigint, date), public._month_put(bigint, text, boolean, boolean), public._period_shown(bigint, date), public._weekly(bigint, text, boolean), public._periods(bigint, date), public._period_label(date, date), public._biz_today();
notify pgrst, 'reload schema';
commit;
