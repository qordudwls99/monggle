-- v2 이벤트의 원본을 한 곳으로, 같은 사람이 두 줄 들어가는 남은 길 막기 (2026-12-31)
-- 왜: 이벤트가 day_events(날짜 · 매장)와 그날 근무 줄마다의 shifts.memo 에 함께 있었어요. 손님 화면은 memo 를 읽어서,
--     근무를 다른 매장으로 옮기면 이벤트도 따라가 두 매장에 나왔어요. 이벤트를 넣은 뒤 더한 근무에는 이벤트가 없었고요
--
-- 바뀌는 것
--   뷰     shift_view            memo 를 day_events 에서 읽어요. 화면은 고치지 않아요. shifts.memo 는 아무 화면도 읽지 않게 돼요
--   함수   _shift_once           시작 시간을 지우거나 같게 고쳐서 겹치는 것, 휴무를 푸는 순간 다른 관리자가 넣어서 겹치는 것도 막아요
--   트리거 shifts_once           시작 시간이 바뀔 때도 봐요
--   함수   admin_add_shift · admin_import_shifts   옛 화면이 근무와 함께 보내는 이벤트를 day_events 에도 적어요 (memo 에만 적으면 이제 안 보여서)
--   자료   day_events            memo 에만 있던 이벤트를 처음 한 번 옮겨 적어요. 같은 날 다른 매장의 이벤트와 이름이 같으면 근무를 따라온 것으로 보고 옮기지 않아요
-- 그대로  이미 겹쳐 있는 줄은 지우지 않아요. 시작 시간을 서로 다르게 적거나 한 줄을 지우면 돼요
--
-- 있던 정의는 지금 DB 의 것에서 그 줄만 고쳐요. 퇴사 처리(supabase-v2-leave.sql)나 같은 이름 받기가 먼저 들어가 있어도 그쪽 고침이 남아요. 모르는 모양이면 멈춰요
-- 이 파일 뒤에 shift_view 를 통째로 만드는 파일(퇴사 처리, 팀 나누기)을 넣으면 memo 가 옛것으로 돌아가요. 그때는 이 파일을 한 번 더 넣으세요
-- 먼저: supabase-v2-admin.sql. 한 트랜잭션이고 여러 번 돌려도 같아요. 되돌리기: supabase-v2-event-source-rollback.sql
begin;
set local lock_timeout = '5s';

-- 정의에서 한 곳만 바꾸기. 이미 바뀌었으면 지나가고, 그 줄이 하나가 아니면 멈춰요
create or replace function pg_temp.ev_patch(f text, a text, b text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(f::regprocedure);
begin
  if position(b in d) > 0 then return; end if;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception '% 의 정의가 기대와 달라서 멈췄어요', f; end if;
  execute replace(d, a, b);
end $patch$;

-- ── 1. memo 에만 있던 이벤트 옮겨 적기 ── 처음 넣을 때만. 다시 돌릴 때 하면 근무를 따라온 이름이 이벤트가 될 수 있어요
do $do$
declare fp text := (select md5(prosrc) from pg_proc where oid = to_regprocedure('public._shift_once()')); n int;
begin
  if fp is null or to_regclass('public.admin_logs') is null then raise exception 'supabase-v2-admin.sql 을 먼저 넣어 주세요'; end if;
  if fp = '94884d4573e9beb93d36fe08a7f024f7' then return; end if;   -- 이 파일의 정의
  if fp <> '91eef41e2e3ecf88f6a9ee6f2f9b8758' then raise exception '_shift_once 가 다른 곳에서 바뀌어 멈췄어요: %', fp; end if;
  insert into day_events(work_date, workplace, event)
    select distinct on (h.work_date, h.workplace) h.work_date, h.workplace, btrim(h.memo) from shifts h
     where btrim(coalesce(h.memo, '')) <> ''
       and not exists (select 1 from day_events e where e.work_date = h.work_date and (e.workplace = h.workplace or btrim(e.event) = btrim(h.memo)))
     order by h.work_date, h.workplace, h.id;
  get diagnostics n = row_count; raise notice 'memo 에만 있던 이벤트 %건을 day_events 에 옮겨 적었어요', n;
end $do$;

-- ── 2. 손님과 직원이 읽는 memo ── 근무 줄이 있는 매장 · 날짜에만 나오는 것과 보이는 범위는 그대로예요
do $do$
declare d text := pg_get_viewdef('public.shift_view'::regclass);
begin
  if position('FROM day_events' in d) > 0 then return; end if;
  if length(d) - length(replace(d, 'sh.memo,', '')) <> length('sh.memo,') then raise exception 'shift_view 의 정의가 기대와 달라서 멈췄어요'; end if;
  execute 'create or replace view public.shift_view with (security_barrier = true) as '
    || replace(d, 'sh.memo,', '(select e.event from day_events e where e.work_date = sh.work_date and e.workplace = sh.workplace) as memo,');
end $do$;

-- ── 3. 같은 사람 · 같은 날 · 같은 매장은 한 번만 ── 어느 함수로 넣거나 고쳐도 막혀요. 이미 있던 겹친 줄은 그대로 둬요
create or replace function public._shift_once()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare dup boolean; same boolean := false; hint text := '';
begin
  if new.staff_id is null then return new; end if;
  if tg_op = 'UPDATE' then
    same := new.staff_id is not distinct from old.staff_id and new.work_date = old.work_date and new.workplace = old.workplace;
    if same and (tg_table_name <> 'shifts' or coalesce(new.start_time, '') = coalesce(old.start_time, '')) then return new; end if;
  end if;
  -- 두 사람이 동시에 넣어도 하나만
  perform pg_advisory_xact_lock(hashtext(tg_table_name || ':' || new.staff_id || ':' || new.work_date || ':' || new.workplace));
  if tg_table_name = 'shifts' then
    -- 시작 시간을 둘 다 적었고 서로 다르면 나눠 서는 근무라 돼요. 휴무를 풀며 함께 되살리는 줄끼리는 원래 있던 그대로
    select exists (select 1 from shifts x where x.staff_id = new.staff_id and x.work_date = new.work_date and x.workplace = new.workplace and x.id <> new.id
      and not (coalesce(x.start_time, '') <> '' and coalesce(new.start_time, '') <> '' and x.start_time <> new.start_time)
      and not (exists (select 1 from closure_shift_backup b where b.shift_id = new.id) and exists (select 1 from closure_shift_backup c where c.shift_id = x.id))) into dup;
    -- 이미 겹쳐 있던 줄이면 시간은 고칠 수 있어요. 막으면 두 줄에 하나씩 시간을 적어 나눌 수가 없어요
    if dup and same then
      select not exists (select 1 from shifts x where x.staff_id = new.staff_id and x.work_date = new.work_date and x.workplace = new.workplace and x.id <> new.id
        and not (coalesce(x.start_time, '') <> '' and coalesce(old.start_time, '') <> '' and x.start_time <> old.start_time)) into dup;
    end if;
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
create or replace trigger shifts_once before insert or update of staff_id, work_date, workplace, start_time on public.shifts for each row execute function public._shift_once();

-- ── 4. 옛 화면이 근무와 함께 보내는 이벤트 ── 새 화면은 보내지 않아요. 하나씩 넣을 때는 있던 이벤트를 두고, 엑셀은 엑셀 것으로
select pg_temp.ev_patch('public.admin_add_shift(bigint,text,date,text,text,text,bigint,text,text)',
$a$nullif(trim(p_guest),''), p_memo);
$a$, $b$nullif(trim(p_guest),''), p_memo);
  insert into day_events(work_date, workplace, event) select p_work_date, p_workplace, trim(p_memo) where trim(p_memo) <> '' on conflict do nothing;
$b$);
select pg_temp.ev_patch('public.admin_import_shifts(bigint,text,text,jsonb,boolean)',
$a$nullif(e->>'memo',''));
$a$, $b$nullif(e->>'memo',''));
      insert into day_events(work_date, workplace, event) select d, p_workplace, trim(e->>'memo') where trim(e->>'memo') <> '' on conflict (work_date, workplace) do update set event = excluded.event;
$b$);
notify pgrst, 'reload schema';
commit;
