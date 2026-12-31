// 새 판이 나오면 열어 둔 화면을 스스로 새로고침해요 (2026-12-31). 홈 화면 앱은 며칠씩 열려 있어서 옛 화면이 새 DB 를 읽게 돼요.
// 새 판 = staff.html 의 ETag 가 처음 연 때와 다르거나, 팀이 없던 DB 에 팀이 생김. 확인은 화면으로 돌아왔을 때와 3분마다.
// 적던 것을 잃지 않게: 창이 떠 있거나, 제출을 고르는 중이거나, 사진을 고르는 중이거나, 글자를 넣는 중이거나, 방금(20초) 만졌으면 다음 번에 해요
{
  const A = window.App;
  const PAGE = '/v2/staff.html', EVERY = 180e3, IDLE = 20e3;
  let first = null, touched = 0, due = false, asked = 0, busy = false, held = 0;
  const tag = async () => { try { const r = await fetch(PAGE, { method: 'HEAD', cache: 'no-store' }); return r.ok ? r.headers.get('etag') : null; } catch (e) { return null; } };
  const teamsCame = async () => { if (A.teamsLive || !A.storesLive) return false; try { const { error } = await A.supa.from('team_view').select('id').limit(1); return !error; } catch (e) { return false; } };
  const typing = () => { const e = document.activeElement; return !!e && /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !!e.value; };
  const free = back => !document.querySelector('.sheet-h, .coach, #sbGo') && !typing() && Date.now() > held && (back || Date.now() - touched > IDLE);
  async function check(back) {
    if (busy || document.visibilityState !== 'visible') return;
    if (!due) {
      if (Date.now() - asked < 5e3) return;
      busy = true; asked = Date.now();
      const [now, came] = await Promise.all([tag(), teamsCame()]); busy = false;
      due = came || !!(first && now && now !== first);
    }
    if (due && free(back) && document.visibilityState === 'visible') location.reload();
  }
  tag().then(t => { first = t; });
  ['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(k => window.addEventListener(k, () => { touched = Date.now(); }, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => check(true));
  setInterval(() => check(false), EVERY);
  A.fresh = { check, hold: () => { held = Date.now() + 180e3; } };   // hold: 사진을 고르는 창처럼 화면이 잠깐 가려지는 동안
}
