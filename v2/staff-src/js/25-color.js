// 매장 색 고르기 (31-admin.js 의 매장 고치기 창): 로고에서 뽑은 색, 자주 쓰는 색, 직접 고르기(색 판 · 색상 줄 · 색 코드), 미리 보기.
// 글자색 · 옅은 바탕은 A.palette 가 만들어요. 여기서는 어떤 색이든 고를 수 있어요
{
  const A = window.App;
  const COLORS = [['#17151a', '검정'], ['#c8323c', '빨강'], ['#e8588f', '분홍'], ['#ffc2d6', '연분홍'], ['#f08a3c', '주황'], ['#f7d038', '노랑'], ['#3f9d5a', '초록'], ['#1f7a80', '청록'], ['#3d6fd0', '파랑'], ['#6b5b95', '보라'], ['#7a4b3a', '밤색']];
  const hex2 = v => Math.round(v).toString(16).padStart(2, '0');
  const rgbOf = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const toHsv = c => { const [r, g, b] = rgbOf(c).map(v => v / 255), M = Math.max(r, g, b), d = M - Math.min(r, g, b);
    const h = !d ? 0 : M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s: M ? d / M : 0, v: M }; };
  const toHex = ({ h, s, v }) => '#' + [5, 3, 1].map(n => { const k = (n + h / 60) % 6; return hex2(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); }).join('');
  // 붙여 넣은 색 코드: #abc · abc · #aabbcc · aabbcc · rgb(1, 2, 3)
  const parse = t => {
    t = String(t).trim().toLowerCase();
    let m = t.match(/^#?([0-9a-f]{6})$/); if (m) return '#' + m[1];
    m = t.match(/^#?([0-9a-f])([0-9a-f])([0-9a-f])$/); if (m) return '#' + m.slice(1).map(x => x + x).join('');
    m = t.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/); return m && m.slice(1).every(x => x < 256) ? '#' + m.slice(1).map(x => hex2(+x)).join('') : null;
  };
  // 로고에서 색 네 개까지: 비슷한 색끼리 묶어 많이 쓰인 순서. 선명한 색을 앞세우고 흰색에 가까운 바탕은 빼요
  const fromLogo = url => new Promise(ok => {
    const i = new Image(); i.crossOrigin = 'anonymous'; i.onerror = () => ok([]);
    i.onload = () => {
      try {
        const N = 72, c = document.createElement('canvas'); c.width = c.height = N;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0, N, N);
        const d = g.getImageData(0, 0, N, N).data, box = new Map();
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const p = (y * N + x) * 4; if (d[p + 3] < 200 || Math.hypot(x - N / 2, y - N / 2) > N / 2 - 1) continue;
          const k = d[p] >> 4 << 8 | d[p + 1] >> 4 << 4 | d[p + 2] >> 4, b = box.get(k) || [0, 0, 0, 0];
          b[0] += d[p]; b[1] += d[p + 1]; b[2] += d[p + 2]; b[3]++; box.set(k, b);
        }
        const list = [...box.values()].map(b => { const h = '#' + b.slice(0, 3).map(v => hex2(v / b[3])).join(''), { s, v } = toHsv(h); return { h, n: b[3], w: b[3] * (.35 + s * v), pale: s < .12 && v > .86 }; })
          .filter(x => !x.pale).sort((a, b) => b.w - a.w);
        const far = (a, b) => { const x = rgbOf(a), y = rgbOf(b); return Math.hypot(...x.map((v, j) => v - y[j])) > 70; };
        const out = [];
        for (const x of list) { if (out.length === 4 || x.n < N * N * .006) continue; if (out.every(o => far(o, x.h))) out.push(x.h); }
        ok(out);
      } catch (e) { ok([]); }
    };
    i.src = url;
  });
  const sw = (c, n) => `<button type="button" data-c="${c}" aria-label="${n} ${c}" style="--c:${c};--on:${A.palette(c).on}">${A.ICON.check}</button>`;
  const html = () => `<div class="fld-l" data-cp>색
      <div class="ad-cols" role="group" aria-label="로고 색" data-cpl hidden></div>
      <div class="ad-cols" role="group" aria-label="색">${COLORS.map(([c, n]) => sw(c, n)).join('')}<button type="button" class="cp-any" data-any aria-expanded="false" aria-label="직접 고르기">${A.ICON.plus}</button></div>
      <button type="button" class="btn sm hit cp-open" data-any2>직접 고르기</button>
      <div class="cp-pv" aria-hidden="true"></div>
      <div class="cp-box" data-nopull hidden>
        <div class="cp-sv" tabindex="0" role="slider" aria-label="진하기와 밝기" aria-valuemin="0" aria-valuemax="100"><i></i></div>
        <input type="range" class="cp-hue" min="0" max="359" step="1" aria-label="색상">
        <input class="fld" data-hex maxlength="24" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="색 코드" placeholder="#e8588f">
      </div></div>`;
  function preview(name, logo, c) {
    const cell = t => `<span class="wt-c">${t}</span>`;
    const one = (dark, t) => { const p = A.palette(c, dark), e = A.esc(name);
      return `<div class="cp-one${dark ? ' dark' : ''}" style="${A.paletteVars(p)};--c:${p.cl};--cs:${p.soft};--ci:${p.ci}"><div class="cp-top"><span class="chip on"><img src="${logo}" alt=""><b>${e}</b></span><span class="gbadge">게스트</span></div>
        <div class="wt-band"><div class="wt-label">${e}</div><div class="cp-cells">${cell('<span class="ev">이벤트</span><span class="n">하나</span>')}${cell('<span class="n">보리</span><span class="n">나래</span>')}${cell('<span class="no">휴무</span>')}</div></div><small>${t}</small></div>`; };
    return one(false, '밝은 화면') + one(true, '어두운 화면');
  }
  // 창 안에 붙이기. { name, color, logo() → 지금 보이는 로고, own() → 색을 뽑을 로고 주소나 '', onChange(색) } → { logoChanged }
  function bind(el, { name, color, logo, own, onChange }) {
    const root = el.querySelector('[data-cp]'), q = s => root.querySelector(s), box = q('.cp-box'), svEl = q('.cp-sv'), hue = q('.cp-hue'), hexEl = q('[data-hex]'), any = q('[data-any]');
    let hsv = toHsv(color), seq = 0;
    const paint = () => {
      const list = [...root.querySelectorAll('[data-c]')], hit = list.find(b => b.dataset.c === color);
      list.forEach(b => b.setAttribute('aria-pressed', String(b === hit)));
      any.setAttribute('aria-pressed', String(!hit)); any.innerHTML = hit ? A.ICON.plus : A.ICON.check;
      any.style.cssText = hit ? '' : `--c:${color};--on:${A.palette(color).on};background:${color}`;
      svEl.style.setProperty('--h', hsv.h.toFixed(0)); svEl.firstElementChild.style.cssText = `left:${hsv.s * 100}%;top:${(1 - hsv.v) * 100}%;background:${color}`;
      svEl.setAttribute('aria-valuenow', String(Math.round(hsv.v * 100))); svEl.setAttribute('aria-valuetext', color);
      hue.value = String(Math.round(hsv.h) % 360);
      if (document.activeElement !== hexEl) hexEl.value = color;
      q('.cp-pv').innerHTML = preview(name, logo(), color);
    };
    const set = (c, keep) => { color = c; if (!keep) { const n = toHsv(c); hsv = n.s ? n : { ...n, h: hsv.h }; } onChange(c); paint(); };
    const toggle = on => { box.hidden = !on; any.setAttribute('aria-expanded', String(on)); q('[data-any2]').hidden = on; if (on) box.scrollIntoView({ block: 'nearest' }); };
    root.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) set(b.dataset.c); else if (e.target.closest('[data-any],[data-any2]')) toggle(box.hidden); });
    const at = e => { const r = svEl.getBoundingClientRect(); hsv = { h: hsv.h, s: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), v: 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; set(toHex(hsv), true); };
    let drag = null;
    svEl.addEventListener('pointerdown', e => { drag = e.pointerId; try { svEl.setPointerCapture(drag); } catch (_) {} hexEl.blur(); at(e); e.preventDefault(); svEl.focus({ preventScroll: true }); });
    svEl.addEventListener('pointermove', e => { if (drag === e.pointerId) at(e); });
    ['pointerup', 'pointercancel'].forEach(k => svEl.addEventListener(k, () => { drag = null; }));
    svEl.addEventListener('keydown', e => { const m = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, .02], ArrowDown: [0, -.02] }[e.key]; if (!m) return; e.preventDefault();
      hsv = { h: hsv.h, s: Math.min(1, Math.max(0, hsv.s + m[0])), v: Math.min(1, Math.max(0, hsv.v + m[1])) }; set(toHex(hsv), true); });
    // 검정 · 흰색에서 색상 줄을 밀어도 색이 나오게 진하기를 조금 올려요
    hue.oninput = () => { hsv = { h: +hue.value, s: Math.max(hsv.s, .35), v: Math.max(hsv.v, .4) }; set(toHex(hsv), true); };
    hexEl.oninput = () => { const c = parse(hexEl.value); hexEl.setAttribute('aria-invalid', String(!c)); if (c) set(c); };
    hexEl.onblur = () => { hexEl.removeAttribute('aria-invalid'); hexEl.value = color; };
    async function logoChanged() {
      const me = ++seq, url = own(), row = q('[data-cpl]'), list = url ? await fromLogo(url) : [];
      if (me !== seq || !root.isConnected) return;
      row.hidden = !list.length; row.innerHTML = list.map(c => sw(c, '로고 색')).join(''); paint();
    }
    paint(); logoChanged();
    return { logoChanged, paint };
  }
  A.colorPick = { html, bind, fromLogo };
}
