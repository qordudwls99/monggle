-- 같은 이름을 새로 받는 것만 멈춰요. 이미 같은 이름인 사람들은 그대로 로그인돼요 (PIN 은 한 명, 나머지는 메이트유)
-- 같은 이름이 이미 있으면 예전 제약을 다시 걸 수 없어서, 되돌리기 대신 이것을 넣어요. 다시 받으려면 supabase-v2-same-name.sql 을 넣어요. 화면은 그대로 둬도 돼요
begin;
set local lock_timeout = '5s';
-- mateyou_join 의 지금 정의에서 만들어요. 같은 이름을 거절하는 줄만 다르고, 물어봐야 하는지(same)를 하나 더 줘요
do $do$
declare d text := pg_get_functiondef('public.mateyou_join(text,text)'::regprocedure); r record;
begin
  for r in select * from (values
    (1, 'public.mateyou_join(p_link text, p_name text)', 'public.mateyou_join_same(p_link text, p_name text, p_same boolean DEFAULT false)'),
    (1, 'token text, err text)', 'token text, err text, same boolean)'),
    (1, 'if exists (select 1 from staff x where x.name = nm) then', 'if exists (select 1 from staff x where normalize(x.name, NFC) = nm) then'),
    (0, '::text;', '::text, false;'),
    (1, $q$'쓸 수 없는 닉네임이에요.'::text, false;$q$, $q$'쓸 수 없는 닉네임이에요.'::text, false;$q$),
    (1, $q$case when cn = 'staff_name_key' then '쓸 수 없는 닉네임이에요.' else '이 메이트유 계정은 이미 가입돼 있어요. 다시 로그인해 주세요.' end;$q$, $q$'이 메이트유 계정은 이미 가입돼 있어요. 다시 로그인해 주세요.'::text, false;$q$)) v(n, a, b) loop
    if (r.n = 1 and length(d) - length(replace(d, r.a, '')) <> length(r.a)) or position(r.a in d) = 0 then raise exception 'mateyou_join 의 정의가 기대와 달라서 만들지 않았어요: %', r.a; end if;
    d := replace(d, r.a, r.b);
  end loop;
  execute d;
end $do$;

create or replace function public.admin_rename_same(p_admin_id bigint, p_pin text, p_target_id bigint, p_name text, p_same boolean default false)
returns boolean
language plpgsql security definer set search_path to 'public' as $function$
begin
  perform admin_rename_staff(p_admin_id, p_pin, p_target_id, p_name);   -- 같은 이름은 거절
  return true;
end; $function$;
notify pgrst, 'reload schema';
commit;
