-- 같은 이름 받기를 통째로 되돌려요. 같은 이름이 하나라도 있으면 멈춰요 (예전 제약을 걸 수 없고, 예전 로그인은 PIN 쓰는 사람을 막아요). 그때는 supabase-v2-same-name-stop.sql
-- 새 화면은 이 함수들이 없어도 예전처럼 움직여요. admin_set_default_pin 은 고친 채로 둬요 (예전 것은 메이트유 연결을 끊어요)
begin;
set local lock_timeout = '5s';
lock table public.staff in share row exclusive mode;
do $do$ begin
  if exists (select 1 from public.staff group by normalize(name, NFC) having count(*) > 1) then raise exception '같은 이름이 있어서 되돌릴 수 없어요. supabase-v2-same-name-stop.sql 을 넣어 주세요'; end if;
end $do$;
do $do$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.staff'::regclass and conname = 'staff_name_key') then alter table public.staff add constraint staff_name_key unique (name); end if;
end $do$;
-- 정의를 통째로 다시 쓰지 않고, 지금 DB 에 있는 정의에서 그 줄만 바꿔요. 다른 파일(퇴사 처리 등)이 같은 함수에 넣은 것이 사라지지 않게. 이미 바뀌었으면 그냥 지나가고, 모르는 모양이면 멈춰요
create or replace function pg_temp.sn_patch(f text, a text, b text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(f::regprocedure);
begin
  if position(b in d) > 0 then
    if position(a in replace(d, b, '')) > 0 then raise exception '% 에 고친 줄과 안 고친 줄이 함께 있어요: %', f, a; end if;
    return;
  end if;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '% 의 정의가 기대와 달라서 고치지 않았어요: %', f, a; end if;
  execute replace(d, a, b);
end $patch$;
drop trigger if exists staff_pin_seat on public.staff;
select pg_temp.sn_patch($q$public.staff_signin(text,text)$q$, $q$where staff.name = p_name and staff.pin is not null for update$q$, $q$where staff.name = p_name for update$q$);
select pg_temp.sn_patch($q$public.mateyou_link(text,text,text)$q$, $q$where staff.name = btrim(coalesce(p_name, '')) and staff.pin is not null for update$q$, $q$where staff.name = btrim(coalesce(p_name, '')) for update$q$);
select pg_temp.sn_patch($q$public.admin_add_staff(bigint,text,text,text,boolean,bigint)$q$, $q$from staff s where normalize(s.name, NFC) = normalize(btrim(p_name), NFC) and not _gone(s)) then$q$, $q$from staff where name = btrim(p_name)) then$q$);
select pg_temp.sn_patch($q$public.admin_add_staff(bigint,text,text,text,boolean,bigint)$q$, $q$values (normalize(btrim(p_name), NFC), np,$q$, $q$values (btrim(p_name), np,$q$);
select pg_temp.sn_patch($q$public.admin_rename_staff(bigint,text,bigint,text)$q$, $q$where normalize(name, NFC) = normalize(trim(p_name), NFC) and id <> p_target_id$q$, $q$where name = trim(p_name) and id <> p_target_id$q$);
select pg_temp.sn_patch($q$public.admin_rename_staff(bigint,text,bigint,text)$q$, $q$'n', normalize(trim(p_name), NFC)$q$, $q$'n', trim(p_name)$q$);
select pg_temp.sn_patch($q$public.admin_rename_staff(bigint,text,bigint,text)$q$, $q$set name = normalize(trim(p_name), NFC) where$q$, $q$set name = trim(p_name) where$q$);
-- admin_set_default_pin 은 고친 채로 두되, 없어질 함수(_gone)만 풀어 써요
do $do$ declare d text := pg_get_functiondef('public.admin_set_default_pin(bigint,text,text)'::regprocedure); y text := case when to_regprocedure('public._left(staff)') is null then 'false' end; begin
  execute replace(replace(d, '_gone(staff)', coalesce(y, '_left(staff)')), '_gone(o)', coalesce(y, '_left(o)'));
end $do$;
drop function if exists public._staff_pin_seat(), public.mateyou_join_same(text, text, boolean), public.admin_rename_same(bigint, text, bigint, text, boolean), public.same_names(), public.admin_merge_staff(bigint, text, bigint, bigint), public._gone(staff);
drop index if exists public.staff_name_pin_key;
notify pgrst, 'reload schema';
commit;
