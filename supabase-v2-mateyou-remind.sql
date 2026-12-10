-- ============================================================
--  메이트유 연결 알림 (2026-12-10, item 74) — 적용 전 사장님 확인 필요. 아직 적용하지 않았어요.
--  관리 > 메이트유 연결 > '미연결 N명에게 알림 보내기' 가 부르는 RPC 하나 (새 표 · 새 칸 없음).
--  선행: supabase-v2.sql (staff_notifications, _verify, _add_notifications), supabase-v2-mateyou.sql (_mateyou_pin_tag)
--  푸시: supabase-functions/notify 에 event 'remind_mateyou_link' 가 더해졌어요 (같이 배포해야 푸시가 가요. 안 하면 앱 안 알림만)
-- ============================================================
--  받는 사람: 메이트유 연결이 없거나(PIN 이 바뀌어 무효 포함) PIN 이 있는 직원, 부른 관리자 본인 제외.
--  같은 사람에게 12시간 안에 이미 보냈으면 건너뛰어요 (버튼을 두 번 눌러도 한 번만).
--  돌려주는 값: 알림을 만든 사람 수. 게스트(이름만 적은 근무)는 staff 표에 없어서 대상이 아니에요.
create or replace function public.admin_remind_mateyou_link(p_admin_id bigint, p_pin text)
returns integer language plpgsql security definer set search_path = public as $$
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
end; $$;
grant execute on function public.admin_remind_mateyou_link(bigint, text) to anon, authenticated;

-- 되돌리기: drop function if exists public.admin_remind_mateyou_link(bigint, text);
