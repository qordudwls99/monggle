-- v2 매장 로고 올리기 (2026-12-31)
-- admin_update_store 의 p_patch 가 logo_url 도 받아요. 인자는 그대로라 옛 화면의 부름도 되고, logo_url 을 보내지 않으면 로고는 그대로예요.
-- 그림은 화면이 avatars 버킷에 올리고 여기에는 그 주소만 넣어요. 우리 버킷 주소가 아니면 받지 않아요. null 이면 지워요.
--
-- 먼저: supabase-v2-stores.sql. 순서: 이 파일 → 화면 (화면이 먼저 나가면 로고를 저장할 때 '저장하지 못했어요'가 떠요)
-- 적용: 한 트랜잭션이고 여러 번 돌려도 같아요.
-- 되돌리기: supabase-v2-stores.sql 의 admin_update_store 를 다시 만들어요. 올린 로고 주소는 표에 남아요.

begin;
set local lock_timeout = '5s';

-- p_patch 에 든 칸만 고쳐요 (floor, instagram, color, night, logo_url). 두 사람이 다른 칸을 고치면 둘 다 남아요
create or replace function public.admin_update_store(p_admin_id bigint, p_pin text, p_name text, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v staff; f text := nullif(btrim(p_patch->>'floor'), ''); ig text := nullif(btrim(p_patch->>'instagram'), ''); c text := lower(p_patch->>'color');
  lg text := nullif(btrim(p_patch->>'logo_url'), '');
begin
  v := _verify(p_admin_id, p_pin);
  if v.id is null or not v.is_admin then raise exception '관리자만 가능합니다'; end if;
  if char_length(f) > 6 then raise exception '층은 6자 이하로 적어 주세요'; end if;
  if char_length(ig) > 200 then raise exception '인스타그램 주소가 너무 길어요'; end if;
  if p_patch ? 'color' and (c is null or c !~ '^#[0-9a-f]{6}$') then raise exception '색을 골라 주세요'; end if;
  if lg !~ '^https://izpotztbvjazfvcntqyh\.supabase\.co/storage/v1/object/public/avatars/[0-9]+-[0-9]+\.jpg$' then
    raise exception '로고 주소가 올바르지 않아요'; end if;
  update stores set
      floor     = case when p_patch ? 'floor' then f else floor end,
      instagram = case when p_patch ? 'instagram' then ig else instagram end,
      color     = case when p_patch ? 'color' then c else color end,
      night     = case when p_patch ? 'night' then coalesce((p_patch->>'night')::boolean, false) else night end,
      logo_url  = case when p_patch ? 'logo_url' then lg else logo_url end,
      updated_at = now(), updated_by = v.id
    where name = p_name;
  if not found then raise exception '매장을 찾을 수 없습니다'; end if;
end; $function$;

revoke all on function public.admin_update_store(bigint, text, text, jsonb) from public;
grant execute on function public.admin_update_store(bigint, text, text, jsonb) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
