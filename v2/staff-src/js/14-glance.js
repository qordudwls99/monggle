// 한눈에 보기: 날짜는 행, 데빌 주간 · 데빌 야간 · 메이드 · 마츠리는 열인 표 한 장. 부족한 칸을 빨갛게 보여 주고 이미지로 저장해요.
// 부족 = 사람 없이 올려 둔 빈 자리(shifts) + 부족 표시(day_short) + 야간 '부족' 자리. 필요 인원 기준은 DB 에 없어서 따로 추정하지 않아요.
// 읽기만 해요 (A.store.day). 이미지는 캔버스로 직접 그려서 A.capture.deliver 로 저장해요.
{
  const A = window.App;
  const esc = A.esc;
  const RANGES = [['7', '1주'], ['14', '2주'], ['eom', '월말까지']];
  let rng = '14';
  const COLS = [['데빌', 'day', '데빌 주간', '3층'], ['데빌', 'night', '데빌 야간', '3층'], ['메이드', 'day', '메이드', '2층'], ['마츠리', 'day', '마츠리', '1층']];
  const addDays = (ds, n) => { const d = A.parse(ds); d.setDate(d.getDate() + n); return A.ymd(d); };
  const monthEnd = ds => { const d = A.parse(ds); return A.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
  const rangeOf = ds => ({ from: ds, to: rng === 'eom' ? monthEnd(ds) : addDays(ds, +rng - 1) });
  const md = ds => { const d = A.parse(ds); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const codeOf = wp => A.FLOORS.find(f => f[0] === wp)[2];

  // 칸 하나: null = 쉬는 칸, {hide} = 공개 전, 그 밖에는 {n, names, empty, flag, apps}
  function cellOf(ds, wp, kind, admin) {
    if (A.store.isDraft(ds) && !admin) return { hide: true };
    const info = A.store.day(ds, wp);
    if (info.closed) return null;
    if (kind === 'night') {
      if (!info.night) return null;
      const ms = info.night.members, who = ms.filter(m => !m.short);
      return { n: who.length, names: who.filter(m => !m.gname).map(m => m.name), guests: who.filter(m => m.gname).map(m => m.name), ev: info.event || null, empty: ms.filter(m => m.short).length, flag: false, apps: 0 };
    }
    if (!info.shifts.length && !info.slots.length && !info.short) return null;
    return { n: info.shifts.length, names: info.shifts.filter(s => !s.gname).map(s => s.name), guests: info.shifts.filter(s => s.gname).map(s => s.name), ev: info.event || null, empty: info.slots.length, flag: !!info.short, apps: info.slots.reduce((a, s) => a + (s.applicants || []).length, 0) };
  }
  const isShort = c => !!(c && !c.hide && (c.empty || c.flag));

  async function model(from, to, admin) {
    if (!(await A.store.ensure(from, to))) return null;
    const days = [];
    let hidden = 0, total = 0;
    for (let ds = from; ds <= to; ds = addDays(ds, 1)) {
      total++;
      const cells = COLS.map(([wp, kind]) => cellOf(ds, wp, kind, admin));
      if (cells.every(c => c && c.hide)) { hidden++; continue; }
      if (cells.every(c => !c || c.hide)) continue;      // 전 매장 쉬는 날은 줄이 없어요
      days.push({ ds, dow: A.parse(ds).getDay(), cells });
    }
    let cellN = 0, slotN = 0;
    days.forEach(d => d.cells.forEach(c => { if (isShort(c)) { cellN++; slotN += c.empty; } }));
    return { from, to, days, cellN, slotN, locked: total > 0 && hidden === total };
  }

  // ── 화면 ──
  const dowCls = d => d === 0 ? ' sun' : d === 6 ? ' sat' : '';
  function cellHtml(c, label) {
    if (!c) return '<div class="gl-c off" aria-label="쉬어요"><span>-</span></div>';
    if (c.hide) return '<div class="gl-c off"><span>-</span></div>';
    const sh = isShort(c);
    const badge = sh ? `<b class="gl-bd">부족${c.empty ? ' ' + c.empty : ''}</b>` : '';
    const apps = c.apps ? `<i class="gl-ap">신청 ${c.apps}</i>` : '';
    const list = (arr, cls, lead) => arr.length ? `<span class="${cls}">${lead ? `<i class="gl-lead">${lead}</i>` : ''}${arr.map((x, i) => `<span class="gl-p">${esc(x)}${i < arr.length - 1 ? ' ·' : ''}</span>`).join(' ')}</span>` : '';
    const ev = c.ev ? `<span class="gl-ev">${esc(c.ev)}</span>` : '';
    const lab = `${esc(label)} ${c.n}명${c.ev ? ` ${esc(c.ev)}` : ''}${c.guests.length ? ` 게스트 ${c.guests.length}` : ''}${sh ? ` 부족${c.empty ? ' ' + c.empty : ''}` : ''}`;
    return `<div class="gl-c${sh ? ' short' : ''}" aria-label="${lab}"><span class="gl-top"><span class="gl-n">${c.n}</span>${badge}</span>${ev}${apps}${list(c.names, 'gl-nm')}${list(c.guests, 'gl-nm gl-gs', '게스트')}</div>`;
  }
  function tableHtml(m) {
    const head = COLS.map(([wp, , lab]) => `<div class="gl-h"><img src="${A.logo(wp)}" alt=""><b>${lab}</b></div>`).join('');
    const rows = m.days.map(d => `<div class="gl-r" role="button" tabindex="0" data-goday="${d.ds}" aria-label="${A.fmt(d.ds)} 일별로 보기"><span class="gl-d"><b>${md(d.ds)}</b><span class="${dowCls(d.dow).trim()}">${A.DAYS[d.dow]}</span></span>${d.cells.map((c, i) => cellHtml(c, `${md(d.ds)} ${COLS[i][2]}`)).join('')}</div>`).join('');
    return `<div class="gl"><div class="gl-row gl-head"><span></span>${head}</div>${rows}</div>`;
  }
  const X_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const barHtml = big => `<div class="gl-bar">${big ? `<button class="gl-x" data-glx aria-label="닫기">${X_SVG}</button>` : ''}<div class="seg gl-rng" role="group" aria-label="기간">${RANGES.map(([k, l]) => `<button data-rng="${k}" class="${rng === k ? 'on' : ''}" aria-pressed="${rng === k}">${l}</button>`).join('')}</div>${big ? '' : '<button class="btn sm gl-big" data-glfull>크게 보기</button>'}<button class="btn sm gl-save" data-save>이미지로 저장</button></div>`;
  // 막대 · 표의 버튼 연결 (일반 화면과 크게 보기가 같이 써요)
  function bind(root, m, { onRange, onDay }) {
    root.querySelectorAll('[data-rng]').forEach(b => b.onclick = () => { if (rng === b.dataset.rng) return; rng = b.dataset.rng; onRange(); });
    root.querySelectorAll('[data-goday]').forEach(b => { b.onclick = () => onDay(b.dataset.goday); b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } }; });
    const save = root.querySelector('[data-save]');
    save.disabled = !m.days.length;
    save.onclick = async () => {
      save.disabled = true;
      try { await saveImage(m); } catch (e) { console.warn('glance image failed', e); A.toast('이미지를 만들지 못했어요', true); }
      save.disabled = false;
    };
  }

  // ── 크게 보기: 머리줄·탭·아래 메뉴를 가리고 화면 전체에 같은 표를 보여요. 확대(핀치)·가로 회전 가능 ──
  const VP_BIG = 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=5, user-scalable=yes, viewport-fit=cover';
  let fsEl = null, fsKeep = null, fsVp = null;
  function closeFull(refresh) {
    if (!fsEl) return;
    fsEl.remove(); fsEl = null;
    document.removeEventListener('keydown', fsKey, true);
    if (fsVp) { fsVp.setAttribute('content', fsKeep); fsVp = null; }
    if (refresh) A.render({ keep: true });
  }
  function fsKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeFull(true); } }
  async function paintFull(ctx) {
    const { from, to } = rangeOf(ctx.ds);
    const m = await model(from, to, ctx.admin);
    if (!fsEl) return;
    if (!m || m.locked) { closeFull(true); return; }
    const sc = fsEl.querySelector('.gl-fs-sc'), top = sc ? sc.scrollTop : 0;
    fsEl.innerHTML = `${barHtml(true)}<div class="gl-fs-sc" data-nopull>${m.days.length ? tableHtml(m) : A.emptyBox('cal', '잡힌 일정이 없어요', `${md(from)} – ${md(to)}`)}</div>`;
    fsEl.querySelector('.gl-fs-sc').scrollTop = top;
    fsEl.querySelector('[data-glx]').onclick = () => closeFull(true);
    bind(fsEl, m, { onRange: () => paintFull(ctx), onDay: d => { closeFull(false); A.goDay(d, '전체'); } });
  }
  function openFull(ctx) {
    if (fsEl) return;
    fsEl = document.createElement('div');
    fsEl.className = 'gl-fs'; fsEl.setAttribute('role', 'dialog'); fsEl.setAttribute('aria-label', '스케줄 한눈에 크게 보기');
    document.body.appendChild(fsEl);
    fsVp = document.querySelector('meta[name=viewport]');
    if (fsVp) { fsKeep = fsVp.getAttribute('content'); fsVp.setAttribute('content', VP_BIG); }
    document.addEventListener('keydown', fsKey, true);
    paintFull(ctx).then(() => { const x = fsEl && fsEl.querySelector('[data-glx]'); if (x) x.focus(); });
  }

  async function render(listEl, { ds, admin }) {
    const { from, to } = rangeOf(ds);
    const m = await model(from, to, admin);
    if (!m) { listEl.innerHTML = A.emptyBox('cal', '불러오지 못했어요', '잠시 뒤 다시 열어 주세요'); return; }
    if (m.locked) { listEl.innerHTML = A.lockedMonth(); return; }
    listEl.innerHTML = barHtml(false) + (m.days.length ? tableHtml(m) : A.emptyBox('cal', '잡힌 일정이 없어요', `${md(from)} – ${md(to)}`));
    bind(listEl, m, { onRange: () => { A.state.dir = 0; A.render(); }, onDay: d => A.goDay(d, '전체') });
    const big = listEl.querySelector('[data-glfull]');
    big.disabled = !m.days.length;
    big.onclick = () => openFull({ ds, admin });
  }

  // ── 이미지 (1080 폭, 두 배 크게, 흰 배경) ──
  const GUEST = '#6a35c8';
  const W = 1080, PAD = 22, DATE_W = 100, COL_W = 234, SCALE = 2;
  const FONT = '"Apple SD Gothic Neo","Pretendard","Malgun Gothic","Noto Sans KR",sans-serif';
  const font = (w, px) => `${w} ${px}px ${FONT}`;
  const loadImg = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  // 이름 줄바꿈: 이름 하나는 쪼개지 않고, 구분점은 앞 이름 뒤에 붙여요
  function wrapNames(ctx, names, maxW) {
    const lines = []; let cur = '';
    names.forEach((n, i) => {
      const t = n + (i < names.length - 1 ? ' ·' : '');
      const next = cur ? cur + ' ' + t : t;
      if (cur && ctx.measureText(next).width > maxW) { lines.push(cur); cur = t; } else cur = next;
    });
    if (cur) lines.push(cur);
    return lines;
  }
  function wrapText(ctx, text, maxW) {
    const lines = []; let cur = '';
    for (const ch of text) { if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; } else cur += ch; }
    if (cur) lines.push(cur);
    return lines;
  }

  async function drawImage(m) {
    const logos = await Promise.all(COLS.map(([wp]) => loadImg(`/v2/assets/logo-${codeOf(wp)}-mark.png`)));
    const probe = document.createElement('canvas').getContext('2d');
    const NAME_PX = 21, NAME_LH = 28, nameMaxW = COL_W - 16, GTAG_W = 66;
    probe.font = font(500, NAME_PX);
    const rows = m.days.map(d => {
      const lines = d.cells.map(c => (c && !c.hide && c.names.length) ? wrapNames(probe, c.names, nameMaxW) : []);
      const glines = d.cells.map(c => (c && !c.hide && c.guests.length) ? wrapNames(probe, c.guests, nameMaxW - GTAG_W) : []);
      const h = Math.max(78, 8 + 46 + (d.cells.some(c => c && c.ev) ? 28 : 0) + (d.cells.some(c => c && c.apps) ? 24 : 0) + 6 + Math.max(...lines.map((l, i) => l.length + glines[i].length)) * NAME_LH + 10);
      return { d, lines, glines, h };
    });
    const foot = `부족 = 모에테이블에 사람 없이 올려 둔 빈 자리, 부족 표시, 데빌 야간 '부족' 자리. 필요 인원 기준은 모에테이블에 없어요. 숫자는 들어간 사람 수 · ${md(A.today())} 기준`;
    probe.font = font(500, 21);
    const footLines = wrapText(probe, foot, W - PAD * 2);
    const TITLE_H = 28 + 44 + 14, SUM_H = 6, HEAD_H = 90, FOOT_H = 16 + footLines.length * 31 + 26;
    const H = TITLE_H + SUM_H + HEAD_H + rows.reduce((a, r) => a + r.h, 0) + FOOT_H;
    const cv = document.createElement('canvas'); cv.width = W * SCALE; cv.height = H * SCALE;
    const ctx = cv.getContext('2d'); ctx.scale(SCALE, SCALE);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic';
    const colX = i => PAD + DATE_W + i * COL_W;
    // 제목 · 요약
    ctx.fillStyle = '#111'; ctx.font = font(800, 44);
    ctx.fillText(`${md(m.from)}~${md(m.to)} 스케줄 한눈에`, PAD, 28 + 40);
    let y = TITLE_H + SUM_H;
    // 열 머리
    COLS.forEach(([wp, , lab], i) => {
      const cx = colX(i) + COL_W / 2, img = logos[i];
      if (img) { const h = 40, w = h * img.width / img.height; ctx.drawImage(img, cx - w / 2, y + 2, w, h); }
      ctx.textAlign = 'center'; ctx.fillStyle = '#111'; ctx.font = font(800, 26); ctx.fillText(lab, cx, y + 70);
    });
    ctx.textAlign = 'left';
    y += HEAD_H;
    ctx.fillStyle = '#111'; ctx.fillRect(PAD, y - 3, W - PAD * 2, 3);
    // 줄
    rows.forEach(({ d, lines, glines, h }) => {
      ctx.fillStyle = '#d9d9d9'; ctx.fillRect(PAD, y + h - 1.5, W - PAD * 2, 1.5);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#111'; ctx.font = font(800, 34); ctx.fillText(md(d.ds), PAD + DATE_W / 2, y + 42);
      ctx.fillStyle = d.dow === 6 ? '#1f5fbf' : d.dow === 0 ? '#c4381d' : '#555'; ctx.font = font(700, 24); ctx.fillText(A.DAYS[d.dow], PAD + DATE_W / 2, y + 68);
      ctx.textAlign = 'left';
      d.cells.forEach((c, i) => {
        const x = colX(i);
        if (i) { ctx.fillStyle = '#e4e4e4'; ctx.fillRect(x, y, 1.5, h - 1.5); }
        if (!c || c.hide) { ctx.fillStyle = '#fafafa'; ctx.fillRect(x + 1.5, y, COL_W - 1.5, h - 1.5); ctx.fillStyle = '#c2c2c2'; ctx.font = font(500, 28); ctx.textAlign = 'center'; ctx.fillText('-', x + COL_W / 2, y + h / 2 + 8); ctx.textAlign = 'left'; return; }
        const sh = isShort(c);
        if (sh) { ctx.fillStyle = '#fde4e4'; ctx.fillRect(x + 1.5, y, COL_W - 1.5, h - 1.5); }
        let ty = y + 8;
        ctx.fillStyle = '#111'; ctx.font = font(800, 46); ctx.fillText(String(c.n), x + 8, ty + 40);
        const nw = ctx.measureText(String(c.n)).width;
        ctx.fillStyle = '#555'; ctx.font = font(600, 22); ctx.fillText('명', x + 8 + nw + 3, ty + 40);
        if (sh) {
          const t = '부족' + (c.empty ? ' ' + c.empty : ''); ctx.font = font(800, 25);
          const bw = ctx.measureText(t).width + 20;
          ctx.fillStyle = '#d81b1b'; rr(ctx, x + COL_W - 8 - bw, ty + 8, bw, 36, 6); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.fillText(t, x + COL_W - 8 - bw + 10, ty + 34);
        }
        ty += 46;
        if (c.ev) { ctx.fillStyle = '#111'; ctx.font = font(700, 22); ctx.fillText(c.ev, x + 8, ty + 18); ty += 28; }
        if (c.apps) { ctx.fillStyle = '#d81b1b'; ctx.font = font(700, 20); ctx.fillText(`신청 ${c.apps}`, x + 8, ty + 18); ty += 24; }
        ctx.fillStyle = '#555'; ctx.font = font(500, NAME_PX);
        lines[i].forEach((ln, k) => ctx.fillText(ln, x + 8, ty + 6 + NAME_LH * (k + 1) - 8));
        if (glines[i].length) {
          const gy = ty + 6 + NAME_LH * lines[i].length;
          ctx.strokeStyle = GUEST; ctx.fillStyle = GUEST; ctx.lineWidth = 1.5; rr(ctx, x + 8, gy + 4, GTAG_W - 8, 22, 4); ctx.stroke();
          ctx.font = font(700, 16); ctx.fillText('게스트', x + 8 + 5, gy + 21);
          ctx.font = font(500, NAME_PX);
          glines[i].forEach((ln, k) => ctx.fillText(ln, x + 8 + GTAG_W, gy + NAME_LH * (k + 1) - 8));
          ctx.fillStyle = '#555';
        }
      });
      y += h;
    });
    ctx.fillStyle = '#555'; ctx.font = font(500, 21);
    footLines.forEach((ln, k) => ctx.fillText(ln, PAD, y + 16 + 22 + k * 31));
    return cv;
  }
  async function saveImage(m) {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const cv = await drawImage(m);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
    if (!blob) throw new Error('toBlob');
    await A.capture.deliver(blob, `스케줄-한눈에-${m.from}-${m.to}.png`);
  }

  A.view('glance', {
    title: d => { const r = rangeOf(A.ymd(d)); return `${md(r.from)} – ${md(r.to)}`; },
    isNow: d => A.ymd(d) === A.today(),
    now: ['오늘부터', '오늘로'],
    step: (d, dir) => {
      if (rng !== 'eom') return A.parse(addDays(A.ymd(d), dir * +rng));
      return dir < 0 && d.getDate() > 1 ? new Date(d.getFullYear(), d.getMonth(), 1) : new Date(d.getFullYear(), d.getMonth() + dir, 1);
    },
    chips: false,
    render,
  });
  A.glance = { model, rangeOf, drawImage };
}
