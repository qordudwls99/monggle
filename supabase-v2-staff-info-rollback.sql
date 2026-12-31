-- supabase-v2-staff-info.sql 되돌리기. 새로 만든 함수 하나만 지워요. 화면이 그대로여도 가입일 · 마지막 로그인 · 파트너+ 해제가 안 보일 뿐이에요
begin;
set local lock_timeout = '5s';
drop function if exists public.admin_staff_info(bigint, text);
notify pgrst, 'reload schema';
commit;
