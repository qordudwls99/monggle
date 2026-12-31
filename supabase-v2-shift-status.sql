-- v2 근무 고치기: 대타를 구하는 근무의 시간을 적어도 「대타 구하는 중」이 풀리지 않게 (2026-12-31)
-- admin_update_shift 가 사람이 그대로여도 상태를 「확정」으로 바꿔서, 대타 글은 열려 있는데 근무표에서는 표시가 사라졌어요. 사람이 바뀔 때만 확정으로 해요
-- 정의는 지금 운영과 같고 그 한 줄만 달라요. 화면과 순서가 상관없어요. 여러 번 돌려도 같아요. 되돌리기: supabase-v2-shift-status-rollback.sql
begin;
set local lock_timeout = '5s';
CREATE OR REPLACE FUNCTION public.admin_update_shift(p_admin_id bigint, p_pin text, p_shift_id bigint, p_start text, p_end text, p_assignee bigint DEFAULT NULL::bigint, p_guest text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v staff; o shifts;
begin
  v := _need_admin(p_admin_id, p_pin);
  if not exists (select 1 from shifts x where x.id = p_shift_id and _can_store(v, x.workplace)) then return; end if;
  if p_assignee is not null and not exists (select 1 from shifts x where x.id = p_shift_id and (x.staff_id = p_assignee or _works_at(p_assignee, x.workplace))) then raise exception '직원을 찾을 수 없습니다'; end if;
  select * into o from shifts where id = p_shift_id for update;
  update shifts set start_time = p_start, end_time = p_end,
    staff_id = p_assignee, guest_name = nullif(trim(p_guest),''), status = case when staff_id is not null and staff_id = p_assignee then status else 'confirmed' end   -- 사람이 그대로면 대타 구하는 중도 그대로
    where id = p_shift_id;
  perform _log_wp(v, o.workplace, 'shift_edit', jsonb_build_object('d', o.work_date, 'wp', o.workplace, 'from', coalesce((select name from staff where id = o.staff_id), o.guest_name), 's', p_assignee, 'n', nullif(trim(p_guest), '')));
end; $function$;
commit;
