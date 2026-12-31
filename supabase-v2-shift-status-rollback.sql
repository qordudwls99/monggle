-- supabase-v2-shift-status.sql 되돌리기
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
    staff_id = p_assignee, guest_name = nullif(trim(p_guest),''), status = 'confirmed'
    where id = p_shift_id;
  perform _log_wp(v, o.workplace, 'shift_edit', jsonb_build_object('d', o.work_date, 'wp', o.workplace, 'from', coalesce((select name from staff where id = o.staff_id), o.guest_name), 's', p_assignee, 'n', nullif(trim(p_guest), '')));
end; $function$;
commit;
