-- 이벤트 원본 · 겹친 줄 되돌리기: supabase-v2-event-source.sql 을 넣기 전의 정의로. 다른 파일이 같은 뷰와 함수에 넣은 고침은 남겨요. 여러 번 돌려도 같아요
-- 손님 화면이 다시 shifts.memo 를 읽어서, 옮긴 근무의 이벤트가 두 매장에 나오던 것도 돌아와요. day_events 에 옮겨 적은 이벤트는 지우지 않아요
begin;
set local lock_timeout = '5s';
do $do$
declare h text := (select md5(prosrc) from pg_proc where oid = to_regprocedure('public._shift_once()')); d text; r record;
begin
  if h is null or h not in ('94884d4573e9beb93d36fe08a7f024f7', '91eef41e2e3ecf88f6a9ee6f2f9b8758') then raise exception '_shift_once 가 다른 곳에서 바뀌어 멈췄어요: %', h; end if;
  d := pg_get_viewdef('public.shift_view'::regclass);
  if position('FROM day_events' in d) > 0 then
    d := regexp_replace(d, '\( SELECT e\.event\s+FROM day_events e\s+WHERE [^;]*?\) AS memo,', 'sh.memo,');
    if position('day_events' in d) > 0 then raise exception 'shift_view 의 정의가 기대와 달라서 멈췄어요'; end if;
    execute 'create or replace view public.shift_view with (security_barrier = true) as ' || d;
  end if;
  for r in select oid from pg_proc where oid in ('public.admin_add_shift(bigint,text,date,text,text,text,bigint,text,text)'::regprocedure, 'public.admin_import_shifts(bigint,text,text,jsonb,boolean)'::regprocedure) loop
    d := pg_get_functiondef(r.oid);
    if position('insert into day_events' in d) > 0 then execute regexp_replace(d, '\n +insert into day_events[^\n]*', ''); end if;
  end loop;
end $do$;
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
create or replace trigger shifts_once before insert or update of staff_id, work_date, workplace on public.shifts for each row execute function public._shift_once();
notify pgrst, 'reload schema';
commit;
