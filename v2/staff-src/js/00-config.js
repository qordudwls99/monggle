import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
// 설정: 운영 staff.html 과 같은 Supabase 공개 값 (anon key 는 이미 공개돼 있어요)
{
  const CONFIG = {
    SUPABASE_URL:      'https://izpotztbvjazfvcntqyh.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_ToHVeUEnJVmlHCcu_-QcnQ_ofP55Q_N',
  };
  const VAPID_PUBLIC = 'BIGMR24JXMJI0jjsqGLmUfR-IT2ry-BBHf3KoNqijazAHB91X2Gw1Lm_P3Ou7Jd0R1XQgzrZjNmdjQ1vrY7Zwrs';

  const A = window.App = window.App || {};
  A.CONFIG = CONFIG;
  A.VAPID_PUBLIC = VAPID_PUBLIC;
  A.MATEYOU_ON = true;    // 메이트유로 로그인 버튼
  A.MATEYOU_APP = true;   // 휴대폰에서 메이트유 앱(mateyou://)으로 열기. 앱 업데이트(EAS Update)가 나간 걸 사장님이 확인 (2026-11-09)
  // 로그인한 사람이 뷰를 읽을 때 세션 토큰을 머리글에 실어요. 서버가 누구인지 보고 줄 것을 정해요 (supabase-v2-stores.sql).
  // 토큰이 죽었거나 틀리면 손님으로 읽혀요 (오류 없음). rpc 는 staff_directory(내 팀 이름표) · same_names(같은 이름 구분) · staff_photos(사진)만, 엣지 함수에는 붙이지 않아요
  const REST = CONFIG.SUPABASE_URL + '/rest/v1/';
  const fetchAs = (input, init = {}) => {
    const s = A.session, url = String((input && input.url) || input);
    if (s && String(s.pin || '').startsWith('tk_') && url.startsWith(REST) && (!url.startsWith(REST + 'rpc/') || url.startsWith(REST + 'rpc/staff_directory') || url.startsWith(REST + 'rpc/same_names') || url.startsWith(REST + 'rpc/staff_photos'))) {
      const headers = new Headers(init.headers || (input && input.headers));
      headers.set('x-moe-token', s.pin);
      init = { ...init, headers };
    }
    return fetch(input, init);
  };
  A.supa = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { global: { fetch: fetchAs } });
}
