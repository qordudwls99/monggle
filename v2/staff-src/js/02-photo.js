// 프로필 사진: 늦거나 못 읽으면 첫 글자가 보이고, 뒤에 다시 불러와요 (사장님 2026-12-31 「애들 프사도 가끔 잘 안보임」)
// 예전에는 배경 그림이라 실패해도 알 수 없었고, 글자가 투명해서 빈 동그라미가 됐어요. 지금은 글자 위에 그림을 얹고, 다 받은 뒤에만 보여요
// 구글처럼 바깥에서 부르면 가끔 거절하는 곳이 있어서 어디서 왔는지는 보내지 않아요
// 손님 화면(v2/main.html)에도 같은 것이 들어가요. 고친 뒤 node v2/staff-src/build.mjs 를 돌리면 두 곳에 넣어요. 다른 파일을 쓰지 않아요
{
  const WAIT = [2000, 8000, 30000];                                             // 다시 부르는 간격. 세 번 해도 안 되면 화면으로 돌아오거나 연결이 돌아올 때
  const good = new Map(), bad = new Map();                                      // 주소 → 받은 주소 · {n 몇 번째, t 다음에 부를 때}
  const enc = u => String(u).replace(/["'()\\<>&\s]/g, c => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'));
  const all = u => [...document.querySelectorAll('img.pho')].filter(i => u == null || i.dataset.u === u);
  // 다시 부를 때는 꼬리를 붙여요. 아이폰은 끊긴 채 붙들고 있는 같은 주소를 다시 부르지 않고, 저장된 잘못된 답도 피해요
  const src = (u, more) => good.get(u) || (more ? `${u}${u.includes('?') ? '&' : '?'}r=${Date.now()}` : u);
  // letter 는 이미 다듬은 글자. 사진이 없으면 글자만. id 는 직원 번호 (put 이 찾아요)
  function html(cls, letter, url, attrs = '', id = null) {
    if (id != null) attrs += ` data-face="${Number(id)}"`;
    if (!url) return `<span class="${cls}"${attrs}>${letter}</span>`;
    const u = enc(url), b = bad.get(u), off = b && !b.t && b.n >= WAIT.length;   // off: 그만 부른 주소. 깨울 때까지 다시 그려도 부르지 않아요
    return `<span class="${cls} photo"${attrs}>${letter}<img class="pho${good.has(u) ? ' on' : ''}" data-u="${u}"${off ? '' : ` src="${src(u)}"`} alt="" draggable="false" referrerpolicy="no-referrer" decoding="${good.has(u) ? 'sync' : 'async'}"></span>`;
  }
  const again = u => { const s = src(u, true); all(u).forEach(i => { if (!i.classList.contains('on')) i.src = s; }); };
  document.addEventListener('load', e => {
    const i = e.target; if (!i.matches || !i.matches('img.pho')) return;
    const u = i.dataset.u, b = bad.get(u); if (b) { clearTimeout(b.t); bad.delete(u); }
    good.set(u, i.getAttribute('src')); i.classList.add('on'); i.parentNode.classList.add('in'); if (b) again(u);   // 같은 사람의 다른 자리도
  }, true);
  document.addEventListener('error', e => {
    const i = e.target; if (!i.matches || !i.matches('img.pho')) return;
    const u = i.dataset.u, b = bad.get(u) || { n: 0, t: 0 }; i.classList.remove('on'); i.parentNode.classList.remove('in'); good.delete(u); bad.set(u, b);
    if (!b.t && b.n < WAIT.length) b.t = setTimeout(() => { b.t = 0; b.n++; again(u); }, WAIT[b.n]);
  }, true);
  // 화면으로 돌아왔거나 연결이 돌아왔을 때: 못 읽은 것은 처음부터, 멈춰 있는 것도 다시 (휴대폰은 앱을 내리면 받던 것이 끊겨요)
  function wake() {
    bad.forEach(b => { clearTimeout(b.t); b.t = 0; b.n = 0; });
    const seen = new Set(); all().forEach(i => { if (!i.classList.contains('on') && !seen.has(i.dataset.u)) { seen.add(i.dataset.u); again(i.dataset.u); } });
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  window.addEventListener('online', wake); window.addEventListener('pageshow', e => { if (e.persisted) wake(); });
  // 사진이 바뀐 사람: 이미 그려 둔 자리까지 새 사진으로 (없어졌으면 글자로). 주소가 아니라 직원 번호로 찾아요. 기본 사진처럼 같은 주소를 쓰는 다른 사람이 함께 바뀌지 않게
  function put(id, url) {
    document.querySelectorAll(`[data-face="${Number(id)}"]`).forEach(e => {
      const was = e.querySelector('img.pho'), letter = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(''); if (url ? was && was.dataset.u === enc(url) : !was) return;
      const t = document.createElement('template'); t.innerHTML = html([...e.classList].filter(c => c !== 'photo' && c !== 'in').join(' '), '', url, '', id); t.content.firstChild.prepend(letter); e.replaceWith(t.content);
    });
  }
  window.MoePhoto = { html, put };
}
