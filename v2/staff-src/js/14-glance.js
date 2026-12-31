// 한눈에 보기: 날짜는 행, 매장(야간이 있으면 주간 · 야간)은 열인 표 한 장. 부족한 칸은 빨간 「부족 N」 표시로만 보여 주고(배경은 흰색 그대로) 이미지로 저장해요.
// 부족 = 사람 없이 올려 둔 빈 자리(shifts) + 부족 표시(day_short) + 야간 '부족' 자리. 요일별 기본 인원이 있는 매장은 모자란 수도 A.store.day 가 빈 자리로 넣어 줘요.
// 읽기만 해요 (A.store.day). 저장 이미지는 기간 전체를 캔버스 한 장으로 그려서 A.capture.deliver 로 보내요.
{
  const A = window.App;
  const esc = A.esc;
  const RANGES = [['7', '1주'], ['14', '2주'], ['eom', '월말까지']];
  let rng = '14';
  // 열: [매장, 'day'|'night', 머리 글자]. 야간 열은 야간이 있는 매장과, 이 기간에 야간이 잡힌 매장에
  const colsOf = dss => A.FLOORS.flatMap(([w]) => A.hasNight(w) || dss.some(ds => A.store.day(ds, w).night)
    ? [[w, 'day', `${w} 주간`], [w, 'night', `${w} 야간`]] : [[w, 'day', w]]);
  const addDays = (ds, n) => { const d = A.parse(ds); d.setDate(d.getDate() + n); return A.ymd(d); };
  const monthEnd = ds => { const d = A.parse(ds); return A.ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
  const rangeOf = ds => ({ from: ds, to: rng === 'eom' ? monthEnd(ds) : addDays(ds, +rng - 1) });
  const md = ds => { const d = A.parse(ds); return `${d.getMonth() + 1}/${d.getDate()}`; };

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
    const days = [], dss = [];
    for (let ds = from; ds <= to; ds = addDays(ds, 1)) dss.push(ds);
    const cols = colsOf(dss);
    let hidden = 0, total = 0;
    for (let ds = from; ds <= to; ds = addDays(ds, 1)) {
      total++;
      const cells = cols.map(([wp, kind]) => cellOf(ds, wp, kind, admin));
      if (cells.every(c => c && c.hide)) { hidden++; continue; }
      if (cells.every(c => !c || c.hide)) continue;      // 전 매장 쉬는 날은 줄이 없어요
      days.push({ ds, dow: A.parse(ds).getDay(), cells });
    }
    let cellN = 0, slotN = 0;
    days.forEach(d => d.cells.forEach(c => { if (isShort(c)) { cellN++; slotN += c.empty; } }));
    return { from, to, cols, days, cellN, slotN, locked: total > 0 && hidden === total };
  }

  // 저장 이미지는 단톡방에 올리는 그림이라 관리자가 만들어도 가린 매장은 빼요.
  // 팀이 있으면 지금 보는 팀 매장뿐이고 그 팀 직원은 가린 매장도 보니 넣되, 그림에 「공개 전」을 적고 저장 전에 물어요
  function publicOnly(m) {
    const keep = m.cols.map(c => A.teamsLive || !A.isHidden(c[0])), pick = l => l.filter((_, i) => keep[i]);
    return { ...m, cols: pick(m.cols), days: m.days.map(d => ({ ...d, cells: pick(d.cells) })).filter(d => d.cells.some(c => c && !c.hide)) };
  }

  const early = m => A.teamsLive && m.cols.some(c => A.isHidden(c[0]));

  // ── 화면 ──
  const dowCls = d => d === 0 ? ' sun' : d === 6 ? ' sat' : '';
  function cellHtml(c, label) {
    if (!c) return '<div class="gl-c off" aria-label="휴무"><span>-</span></div>';
    if (c.hide) return '<div class="gl-c off"><span>-</span></div>';
    const sh = isShort(c);
    const badge = sh ? `<b class="gl-bd">부족${c.empty ? ' ' + c.empty : ''}</b>` : '';
    const apps = c.apps ? `<i class="gl-ap">신청 ${c.apps}</i>` : '';
    const list = (arr, cls, lead) => arr.length ? `<span class="${cls}">${lead ? `<i class="gl-lead">${lead}</i>` : ''}${arr.map((x, i) => `<span class="gl-p">${esc(x)}${i < arr.length - 1 ? ' ·' : ''}</span>`).join(' ')}</span>` : '';
    const ev = c.ev ? `<span class="gl-ev">${esc(c.ev)}</span>` : '';
    const lab = `${esc(label)} ${c.n}명${c.ev ? ` ${esc(c.ev)}` : ''}${c.guests.length ? ` 게스트 ${c.guests.length}` : ''}${sh ? ` 부족${c.empty ? ' ' + c.empty : ''}` : ''}`;
    return `<div class="gl-c${sh ? ' short' : ''}" aria-label="${lab}"><span class="gl-top"><span class="gl-n">${c.n}명</span>${badge}</span>${ev}${apps}${list(c.names, 'gl-nm')}${list(c.guests, 'gl-nm gl-gs', '게스트')}</div>`;
  }
  function tableHtml(m) {
    const head = m.cols.map(([wp, , lab]) => `<div class="gl-h"><img src="${A.logo(wp)}" alt=""><b>${esc(lab)}</b>${A.hidTag(wp)}</div>`).join('');
    const rows = m.days.map(d => `<div class="gl-r" role="button" tabindex="0" data-goday="${d.ds}" aria-label="${A.fmt(d.ds)} 일별로 보기"><span class="gl-d"><b>${md(d.ds)}</b><span class="${dowCls(d.dow).trim()}">${A.DAYS[d.dow]}</span></span>${d.cells.map((c, i) => cellHtml(c, `${md(d.ds)} ${m.cols[i][2]}`)).join('')}</div>`).join('');
    return `<div class="gl${m.cols.length > 4 ? ' many' : ''}" style="--n:${m.cols.length}"><div class="gl-row gl-head"><span></span>${head}</div>${rows}</div>`;
  }
  const X_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const barHtml = big => `<div class="gl-bar">${big ? `<button class="gl-x" data-glx aria-label="닫기">${X_SVG}</button>` : ''}<div class="seg gl-rng" role="group" aria-label="기간">${RANGES.map(([k, l]) => `<button data-rng="${k}" class="${rng === k ? 'on' : ''}" aria-pressed="${rng === k}">${l}</button>`).join('')}</div>${big ? '' : '<button class="btn sm gl-big" data-glfull>크게 보기</button>'}<button class="btn sm gl-save" data-save>이미지로 저장</button></div>`;
  // 막대 · 표의 버튼 연결 (일반 화면과 크게 보기가 같이 써요)
  function bind(root, m, { onRange, onDay }) {
    root.querySelectorAll('[data-rng]').forEach(b => b.onclick = () => { if (rng === b.dataset.rng) return; rng = b.dataset.rng; onRange(); });
    root.querySelectorAll('[data-goday]').forEach(b => { b.onclick = () => onDay(b.dataset.goday); b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } }; });
    const save = root.querySelector('[data-save]');
    save.disabled = !publicOnly(m).days.length;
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
    if (!m) { listEl.innerHTML = A.emptyBox('cal', '불러오지 못했어요', '당겨서 새로고침해 주세요'); return; }
    if (m.locked) { listEl.innerHTML = A.lockedMonth(); return; }
    listEl.innerHTML = barHtml(false) + (m.days.length ? tableHtml(m) : A.emptyBox('cal', '잡힌 일정이 없어요', `${md(from)} – ${md(to)}`));
    bind(listEl, m, { onRange: () => { A.state.dir = 0; A.render(); }, onDay: d => A.goDay(d, '전체') });
    const big = listEl.querySelector('[data-glfull]');
    big.disabled = !m.days.length;
    big.onclick = () => openFull({ ds, admin });
  }

  // ── 이미지: 기간 전체를 한 장으로 (1080 폭, 흰 배경) ──
  // 날짜마다 제목, 그 아래 매장마다 한 줄(매장 · 인원 · 데이 · 이름). 쉬는 매장은 「쉬어요」 한 줄로 모아요.
  // 길이에 따라 배율을 정해요: 1주는 2배, 더 길면 캔버스 면적이 MAX_AREA 안에 들게 줄여요.
  const GUEST = '#5b27b8', RED = '#d81b1b', INK = '#111', NAME = '#222', GREY = '#777', RULE = '#e2e2e2', OFF = '#9a9a9a';
  const W = 1080, PAD = 48, MAX_AREA = 16000000;   // iOS Safari 는 캔버스가 약 1670만 픽셀을 넘으면 못 그려요
  const scaleFor = H => Math.min(2, Math.sqrt(MAX_AREA / (W * H)));
  const NPX = 38, NLH = 52, LAB_W = 216, MPX = 28, TITLE_H = 124, FOOT_H = 70;
  const FONT = '"Apple SD Gothic Neo","Pretendard","Malgun Gothic","Noto Sans KR",sans-serif';
  const font = (w, px) => `${w} ${px}px ${FONT}`;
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
  const bodyX = PAD + LAB_W, bodyW = W - PAD - bodyX;
  // 날짜 하나의 배치와 높이 (그리기 전에 재요)
  function dayBlock(ctx, d, cols) {
    ctx.font = font(800, MPX); const mw = ctx.measureText('부족 99').width + MPX * 0.8 + 16;
    ctx.font = font(600, Math.round(NPX * 0.78)); const gw = ctx.measureText('게스트').width + NPX * 0.45;
    ctx.font = font(500, NPX);
    const lines = [], off = [];
    d.cells.forEach((c, i) => {
      if (!c || c.hide) { off.push(cols[i][2]); return; }
      const sh = isShort(c), maxW = bodyW - (sh ? mw : 0);
      const nm = c.names.length ? wrapNames(ctx, c.names, maxW) : [];
      const gs = c.guests.length ? wrapNames(ctx, c.guests, maxW - gw) : [];
      lines.push({ i, c, sh, nm, gs, gw, h: 16 + 44 + Math.max(1, nm.length + gs.length) * NLH + 14 });
    });
    return { d, cols, lines, off, h: 78 + lines.reduce((a, l) => a + l.h, 0) + (off.length ? 56 : 0) + 10 };
  }
  function drawPage(blocks, label) {
    const H = TITLE_H + blocks.reduce((a, b) => a + b.h, 0) + FOOT_H;
    const scale = scaleFor(H);
    const cv = document.createElement('canvas'); cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
    const ctx = cv.getContext('2d'); ctx.scale(cv.width / W, cv.height / H);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.fillStyle = INK; ctx.font = font(800, 50); ctx.fillText(label, PAD, 90);
    let y = TITLE_H;
    blocks.forEach(({ d, cols, lines, off, h }) => {
      ctx.fillStyle = INK; ctx.fillRect(PAD, y, W - PAD * 2, 3);
      ctx.font = font(800, 42); ctx.fillText(md(d.ds), PAD, y + 56);
      const dw = ctx.measureText(md(d.ds)).width;
      ctx.fillStyle = d.dow === 6 ? '#1f5fbf' : d.dow === 0 ? '#c4381d' : '#555'; ctx.font = font(800, 36); ctx.fillText(A.DAYS[d.dow], PAD + dw + 14, y + 56);
      let ly = y + 78;
      lines.forEach(({ i, c, sh, nm, gs, gw, h: lh }, k) => {
        if (k) { ctx.fillStyle = RULE; ctx.fillRect(PAD, ly, W - PAD * 2, 1.5); }
        ctx.fillStyle = INK; ctx.font = font(800, 32); ctx.fillText(cols[i][2], PAD + 12, ly + 48);
        if (A.teamsLive && A.isHidden(cols[i][0])) { ctx.fillStyle = RED; ctx.font = font(700, 26); ctx.fillText('공개 전', PAD + 12, ly + 84); }
        // 첫 줄: 인원(작은 회색) · 데이 이름 · 신청
        let ex = bodyX;
        ctx.fillStyle = GREY; ctx.font = font(500, 30); ctx.fillText(`${c.n}명`, ex, ly + 48); ex += ctx.measureText(`${c.n}명`).width + 20;
        if (c.ev) { ctx.fillStyle = INK; ctx.font = font(800, 32); ctx.fillText(c.ev, ex, ly + 48); ex += ctx.measureText(c.ev).width + 18; }
        if (c.apps) { ctx.fillStyle = RED; ctx.font = font(700, 28); ctx.fillText(`신청 ${c.apps}`, ex, ly + 47); }
        // 이름, 그 아래 게스트(보라 글자)
        const ny = ly + 60, base = k2 => ny + NLH * k2 + NPX * 0.98;
        ctx.fillStyle = NAME; ctx.font = font(500, NPX);
        nm.forEach((ln, k2) => ctx.fillText(ln, bodyX, base(k2)));
        if (gs.length) {
          ctx.fillStyle = GUEST; ctx.font = font(600, Math.round(NPX * 0.78)); ctx.fillText('게스트', bodyX, base(nm.length));
          ctx.font = font(500, NPX); gs.forEach((ln, k2) => ctx.fillText(ln, bodyX + gw, base(nm.length + k2)));
        }
        // 빨간 「부족 N」
        if (sh) {
          const t = '부족' + (c.empty ? ' ' + c.empty : ''); ctx.font = font(800, MPX);
          const bw = ctx.measureText(t).width + MPX * 0.8, bh = MPX * 1.45, bx = W - PAD - 10 - bw;
          ctx.fillStyle = RED; rr(ctx, bx, ly + 16, bw, bh, MPX * 0.24); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.fillText(t, bx + MPX * 0.4, ly + 16 + bh * 0.5 + MPX * 0.36);
        }
        ly += lh;
      });
      if (off.length) { ctx.fillStyle = OFF; ctx.font = font(500, 28); ctx.fillText(`휴무  ${off.join(' · ')}`, PAD + 12, ly + 38); }
      y += h;
    });
    ctx.fillStyle = GREY; ctx.font = font(500, 26); ctx.fillText(`${md(A.today())} 기준`, PAD, y + 44);
    return cv;
  }
  // 이미지 한 장: 기간의 모든 날짜를 아래로 이어 붙여요
  function drawImage(all) {
    const m = publicOnly(all);
    const probe = document.createElement('canvas').getContext('2d');
    const blocks = m.days.map(d => dayBlock(probe, d, m.cols));
    const from = m.days[0].ds, to = m.days[m.days.length - 1].ds;
    return drawPage(blocks, `${from === to ? md(from) : `${md(from)}~${md(to)}`} 스케줄`);
  }
  async function saveImage(m) {
    if (early(m) && !await A.confirm({ title: '공개 전 매장이 들어가요. 저장할까요?', ok: '저장' })) return;
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const cv = drawImage(m);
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
