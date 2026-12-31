// 출근표 이미지 (누구나: 관리자 메뉴 · 월간 보기): 배경 그림 위에 실제 일정을 캔버스로 그려 PNG 로 저장해요.
// 관리자가 아니면 공개 전 달이 걸린 범위는 잠가요.
// 배경 그림이 있는 세 매장: 범위는 2주(매장별) · 1주(3개 층) · 1일(3개 층, 쉬는 층은 휴무), 크기는 스토리 1080×1920 · 게시글 1080×1350 비율로 두 배 크게 저장해요.
// 그림이 없는 매장은 매장 색 바탕에 표를 직접 그려요 (2주 · 1주 · 1일 모두 그 매장만).
// 가린 매장은 관리자에게도 고르는 칸에 없어요. 밖에 올리는 그림이라서요.
// 배경은 assets/export-*.jpg, 칸과 패널 자리는 LAYOUT 표 (1080 기준 px) 에 있어요.
{
  const A = window.App;
  const FONT_CSS = ['https://fonts.googleapis.com/css2?family=Gowun+Batang:wght@700&display=swap', 'https://hangeul.pstatic.net/hangeul_static/css/maru-buri.css'];
  // 글꼴 [이름, 굵기]. 제목은 제목판, 내용은 층 이름 · 날짜 · 이름 · 이벤트 · 휴무
  const FONT = { title: ['Gowun Batang', 700], body: ['MaruBuriBold', 400] };
  let F = FONT;
  const fontOf = ([name, weight], px) => `${weight} ${Math.round(px)}px "${name}","Apple SD Gothic Neo","Malgun Gothic",sans-serif`;
  const SIZE = { story: [1080, 1920], post: [1080, 1350] }, SCALE = 2;
  const LIGHT = '#f4f4f6', DARK = '#2a1418';
  const TH = {
    '데빌': { ink: LIGHT, sub: '#c4c7cf', ac: '#d4202f', ev: '#ff6f7a', off: '폐업', head: [38, 33, 31] },
    '메이드': { ink: '#231318', sub: '#7d5563', ac: '#e0407f', ev: '#e0407f', off: '휴무', head: [217, 64, 121] },
    '마츠리': { ink: '#33140f', sub: '#8a4a3c', ac: '#d3261b', ev: '#d3261b', off: '휴무', head: [224, 69, 46] },
  };
  const DARK_INK = '#231f20', PANEL_INK = '#231318', PANEL_LINE = '#e3b7c3';
  // 1주 · 1일 그림은 세 층 모두 연한 메이드 톤이라 글자를 진하게 써요
  const pale = wp => (TH[wp] ? { ...TH[wp], ink: PANEL_INK, sub: TH['메이드'].sub, ev: TH[wp].ac } : thOf(wp));
  // 그림이 없는 매장: DB 의 매장 색으로
  const thOf = wp => TH[wp] || { ink: '#231f20', sub: '#6f6a70', ac: A.THEMES[wp].ci, ev: A.THEMES[wp].ci, off: '휴무' };

  // title: [x, y, w, h, 글자색] · x/y: 칸 경계 (2주) · week: 매장별 [칸 경계, 칸 위, 칸 아래, 요일 줄 위] (1주) · panels: 층 순서대로 [x, y, w, h] (1일) · labels: 층 이름판 [x, y, w, h]
  const LAYOUT = {
    'story-2w-devil': { title: [264, 257, 552, 98, LIGHT], x: [62, 182, 300, 419, 539, 658, 777, 897, 1019], y: [466, 1021, 1565], fs: 33 },
    'story-2w-maid': { title: [294, 265, 492, 109, DARK], x: [60, 195, 335, 471, 609, 748, 887, 1020], y: [480, 1022, 1582], fs: 36 },
    'story-2w-matsuri': { title: [275, 268, 534, 108, DARK], x: [63, 198, 335, 472, 608, 745, 882, 1019], y: [464, 1009, 1557], fs: 36 },
    'post-2w-devil': { title: [282, 145, 514, 75, LIGHT], x: [67, 183, 302, 419, 539, 656, 777, 894, 1012], y: [300, 709, 1119], fs: 33 },
    'post-2w-maid': { title: [322, 72, 458, 76, DARK], x: [54, 193, 333, 471, 606, 745, 881, 1021], y: [245, 714, 1169], fs: 36 },
    'post-2w-matsuri': { title: [274, 67, 534, 86, DARK], x: [51, 191, 331, 471, 608, 748, 888, 1027], y: [234, 709, 1179], fs: 36 },
    'story-1w': { title: [272, 165, 541, 71, DARK], labels: [[411, 263, 258, 37], [411, 704, 258, 37], [410, 1186, 261, 40]], week: [[[50, 174, 297, 419, 542, 662, 783, 906, 1029], 380, 684, 320], [[50, 192, 332, 470, 609, 748, 887, 1028], 824, 1167, 762], [[50, 192, 332, 470, 609, 748, 887, 1028], 1309, 1651, 1247]], fs: 28 },
    'post-1w': { title: [315, 100, 449, 58, DARK], labels: [[428, 179, 221, 25], [428, 532, 221, 28], [428, 880, 221, 29]], week: [[[49, 173, 296, 418, 539, 660, 783, 904, 1029], 275, 502, 221], [[49, 191, 331, 471, 609, 749, 888, 1029], 636, 848, 581], [[49, 190, 331, 471, 609, 749, 888, 1029], 982, 1192, 928]], fs: 26 },
    'story-1d': { title: [279, 199, 520, 79, DARK], labels: [[428, 310, 223, 40], [428, 748, 223, 44], [428, 1200, 223, 42]], panels: [[98, 378, 885, 332], [98, 819, 885, 346], [98, 1269, 885, 346]], fs: 58 },
    'post-1d': { title: [313, 121, 455, 59, DARK], labels: [[430, 202, 219, 28], [430, 532, 219, 30], [430, 863, 219, 28]], panels: [[75, 252, 930, 256], [75, 584, 930, 256], [75, 913, 930, 249]], fs: 50 },
  };

  const WPS = () => A.openStores();
  const ART = ['devil', 'maid', 'matsuri'];             // LAYOUT 의 week · panels · labels 순서
  const arts = () => WPS().filter(wp => TH[wp]).map(wp => ({ wp, p: ART.indexOf(codeOf(wp)) }));
  const plains = () => WPS().filter(wp => !TH[wp]);
  const codeOf = wp => A.FLOORS.find(f => f[0] === wp)[2];
  const addDays = (ds, n) => { const d = A.parse(ds); d.setDate(d.getDate() + n); return A.ymd(d); };
  const span = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));
  const monthOf = ds => A.parse(ds).getMonth() + 1;
  const weekNo = ds => Math.floor((A.parse(ds).getDate() - 1) / 7) + 1;
  const isOpen = d => !d.closed && (d.shifts.length > 0 || d.slots.length > 0 || !!d.night);
  const nightOf = d => (d.night ? d.night.members.filter(m => !m.short) : []);
  // 아직 일정을 안 넣은 달은 쉬는 날이 아니라서 휴무 대신 비워 둬요
  const hasMonth = (ds, wp) => {
    const near = TH[wp] ? arts().map(a => a.wp) : [wp];
    const d = A.parse(ds), first = A.ymd(new Date(d.getFullYear(), d.getMonth(), 1)), n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return span(first, n).some(x => near.some(w => { const i = A.store.day(x, w); return (i.closed && !i.rest) || isOpen(i); }));
  };

  // 요일표를 쓰는 매장은 닫은 날만 휴무. 여는 날에 근무가 없으면 비워 둬요
  const isOff = (d, ds, wp) => A.weekStores && A.weekStores.has(wp) ? d.closed : hasMonth(ds, wp);

  const rangeOf = o => {
    if (o.scope === '1d') return [o.ds, o.ds];
    const from = A.ymd(A.sundayOf(A.parse(o.ds)));
    return [from, addDays(from, o.scope === '2w' ? 13 : 6)];
  };
  // 그림이 없는 매장의 자리표. 칸 경계는 야간이 있는 주면 8칸
  function plainLayout(o) {
    const story = o.fmt === 'story', [from, to] = rangeOf(o), days = span(from, Math.round((A.parse(to) - A.parse(from)) / 864e5) + 1);
    const top = story ? 400 : 262, bot = story ? 1640 : 1150, title = story ? [90, 150, 900, 110, DARK_INK] : [90, 56, 900, 96, DARK_INK];
    if (o.scope === '1d') return { title, panels: [[75, top - 30, 930, bot - top + 30]], fs: story ? 92 : 78, plain: true };
    const n = days.some(ds => nightOf(A.store.day(ds, o.wp)).length) ? 8 : 7, x = Array.from({ length: n + 1 }, (_, i) => 54 + (972 / n) * i);
    return { title, x, y: o.scope === '2w' ? [top, (top + bot) / 2, bot] : [top, bot], fs: o.scope === '2w' ? 36 : 40, plain: true };
  }
  function drawPlain(c, L, o, W, H) {
    const t = A.THEMES[o.wp];
    c.fillStyle = t.cs; c.fillRect(0, 0, W, H);
    c.fillStyle = t.c; c.fillRect(0, 0, W, 18); c.fillRect(0, H - 18, W, 18);
    const [, ty, , th] = L.title;
    c.font = fontOf(F.body, 34); c.fillStyle = t.ci; c.fillText(o.wp, W / 2, ty + th + 26);
    if (!L.x) { const [x, y, w, h] = L.panels[0]; c.fillStyle = '#fff'; roundRect(c, x, y, w, h, 18); c.fill(); return; }
    const x0 = L.x[0], x1 = L.x[L.x.length - 1], y0 = L.y[0], y1 = L.y[L.y.length - 1];
    c.fillStyle = '#fff'; c.fillRect(x0, y0, x1 - x0, y1 - y0);
    c.fillStyle = t.c; c.fillRect(x0, y0 - 52, x1 - x0, 52);
    c.fillStyle = t.on; c.font = fontOf(F.body, 27);
    L.x.slice(0, -1).forEach((x, i) => c.fillText(i < 7 ? A.DAYS[i] : '야간', (x + L.x[i + 1]) / 2, y0 - 25));
    c.fillStyle = t.cl; c.globalAlpha = .28;
    L.x.forEach(x => c.fillRect(x - .75, y0, 1.5, y1 - y0)); L.y.forEach(y => c.fillRect(x0, y - .75, x1 - x0, 1.5));
    c.globalAlpha = 1;
  }
  const keyOf = o => {
    if (o.scope === '2w') return `${o.fmt}-2w-${codeOf(o.wp)}`;
    return `${o.fmt}-${o.scope}`;
  };
  const titleOf = o => {
    const [from] = rangeOf(o), m = monthOf(from);
    if (o.scope === '1d') return `${m}월 ${A.parse(from).getDate()}일 출근표`;
    if (o.scope === '1w') return `${m}월 ${weekNo(from)}째 주`;
    const week = ds => `${monthOf(ds)}월 ${weekNo(ds)}주차`;
    return `${week(from)} - ${week(addDays(from, 7))}`;
  };

  // ── 글꼴 · 그림 ──
  let cssP = null;
  const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
  const fontsFor = async (text, fonts) => {
    cssP = cssP || Promise.all(FONT_CSS.map(href => new Promise(r => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = l.onerror = r; document.head.appendChild(l); })));
    const spec = [fonts.title, fonts.body].map(f => fontOf(f, 30));
    await withTimeout(cssP.then(() => Promise.all(spec.map(s => document.fonts.load(s, text)))).catch(() => {}), 6000);
  };
  const images = new Map();
  const imageOf = key => {
    if (!images.has(key)) images.set(key, new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { images.delete(key); no(new Error('배경을 불러오지 못했어요')); }; i.src = `/v2/assets/export-${key}.jpg`; }));
    return images.get(key);
  };
  // 로고는 못 불러와도 출근표는 그려요 (로고만 빠져요)
  const logoOf = code => {
    const k = 'logo-' + code;
    if (!images.has(k)) images.set(k, new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { images.delete(k); ok(null); }; i.src = `/v2/assets/logo-${code}-mark.png`; }));
    return images.get(k);
  };

  // 그림이 없거나 로고를 올린 매장의 로고 (DB 주소나 첫 글자). 밖의 그림은 crossOrigin 이라야 저장돼요. 안 되면 로고만 빠져요
  const plainLogo = wp => new Promise(ok => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = A.logo(wp); });

  // ── 칸 하나 = 줄 목록 ──
  const line = (kind, text) => ({ kind, text });
  const LINE_H = { date: 1.4, ev: 1, gl: .95, gn: 1.5 };
  const lineH = (l, fs, lh) => fs * (LINE_H[l.kind] || lh);
  const heightOf = (ls, fs, lh) => ls.reduce((n, l) => n + lineH(l, fs, lh), 12);
  const tallest = (cells, fs, lh) => Math.max(...cells.map(ls => heightOf(ls, fs, lh)));
  const fitSize = (cells, h, fs0, lh) => { let fs = fs0; while (fs > 16 && tallest(cells, fs, lh) > h) fs--; return fs; };
  // 글자는 16 밑으로 줄이지 않아요. 그래도 넘치면 줄 간격을 좁혀요
  const squeeze = (cells, h, fs, lh) => Math.min(1, (h - 12) / (tallest(cells, fs, lh) - 12));
  const people = list => {
    const g = list.filter(s => s.guest), st = list.filter(s => !s.guest);
    return [...(g.length ? [line('gl', '게스트')] : []), ...g.map(s => line('gn', (s.cell ?? s.name))), ...st.map(s => line('nm', (s.cell ?? s.name)))];
  };
  const dayLines = (ds, wp, dn) => {
    const d = A.store.day(ds, wp);
    return [line('date', dn), ...(d.event ? [line('ev', d.event)] : []), ...(isOpen(d) ? people(d.shifts) : isOff(d, ds, wp) ? [line('off', thOf(wp).off)] : [])];
  };
  // 夜 칸: 그 주의 야간을 날짜마다 이어서 (금 · 토 이틀이면 두 묶음, 2026-11-25).
  // 이 칸이 길어져도 다른 칸 글자는 그대로 두고, 夜 칸만 따로 줄 간격을 좁히고(0.8배까지) 그래도 넘치면 글자를 줄여요(12까지)
  const fitNight = (ls, h, fsMax, lh) => { let fs = fsMax; while (fs > 12 && (heightOf(ls, fs, lh) - 12) * .8 > h - 12) fs--; return [fs, Math.min(1, (h - 12) / (heightOf(ls, fs, lh) - 12))]; };
  // 야간이 있는 날마다 한 묶음: [{ d: 날짜, m: 멤버 }]
  const nightSets = (days, wp) => days.map(ds => ({ d: A.parse(ds).getDate(), m: nightOf(A.store.day(ds, wp)) })).filter(n => n.m.length);
  // 夜 칸 그리기. 하루면 `28 야간` 한 줄로, 이틀이면 칸을 위아래 반으로 갈라 날짜별로 (2026-11-26 사장님: 좌우로 가르면 글자가 너무 작아요).
  // 위아래로 가르면 칸 너비를 다 써서 글자가 커요. 이름이 많아 반 높이에 안 들어가 글자가 더 작아질 때만 좌우로 갈라요.
  // 사흘부터는 한 줄로 이어 붙여요
  function drawNight(c, x, y, w, h, sets, th, fs, lh, sq) {
    if (!sets.length) return;
    if (sets.length !== 2) {
      const ls = sets.flatMap(n => [line('date', `${n.d} 야간`), ...people(n.m)]), [nf, ns] = fitNight(ls, h, fs, lh);
      drawCell(c, x, y, w, ls, th, nf, lh, Math.min(sq, ns)); return;
    }
    const hh = h / 2, rows = sets.map(n => [line('date', `${n.d} 야간`), ...people(n.m)]);
    const rfits = rows.map(ls => fitNight(ls, hh, fs, lh)), rf = Math.min(...rfits.map(f => f[0]));
    const hw = w / 2, cols = sets.map(n => [line('date', n.d), ...people(n.m)]);
    const cf = Math.min(...cols.map(ls => fitNight(ls, h, Math.min(fs, Math.floor((hw - 6) / 3.05)), lh)[0]));
    if (rf >= cf) {
      const rs = Math.min(sq, ...rows.map(ls => Math.min(1, (hh - 12) / (heightOf(ls, rf, lh) - 12))));
      rows.forEach((ls, i) => drawCell(c, x, y + hh * i, w, ls, th, rf, lh, rs));
      c.save(); c.globalAlpha = .45; c.fillStyle = th.sub; c.fillRect(x + 8, y + hh - .75, w - 16, 1.5); c.restore();
      return;
    }
    const fits = cols.map(ls => fitNight(ls, h, Math.min(fs, Math.floor((hw - 6) / 3.05)), lh));
    const nf = Math.min(...fits.map(f => f[0])), ns = Math.min(sq, ...cols.map(ls => Math.min(1, (h - 12) / (heightOf(ls, nf, lh) - 12))));
    cols.forEach((ls, i) => drawCell(c, x + hw * i, y, hw, ls, th, nf, lh, ns));
    c.save(); c.globalAlpha = .45; c.fillStyle = th.sub; c.fillRect(x + hw - .75, y + 8, 1.5, h - 16); c.restore();
  }

  const roundRect = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  const pill = (c, cx, cy, text, maxW, fs, th, maxH = Infinity) => {
    const w = Math.min(c.measureText(text).width + fs * .5, maxW), h = Math.min(fs * 1.34, maxH);
    c.fillStyle = th.ac; roundRect(c, cx - w / 2, cy - h / 2, w, h, fs * .24); c.fill();
    c.fillStyle = '#fff'; c.fillText(text, cx, cy, w - fs * .3);
  };
  const STYLE = {
    date: (fs, th) => [fontOf(F.body, fs * 1.05), th.sub], ev: (fs, th) => [fontOf(F.body, fs * .72), th.ev],
    gl: (fs, th) => [fontOf(F.body, fs * .62), th.ev], off: (fs, th) => [fontOf(F.body, fs * .86), th.sub],
    nm: (fs, th) => [fontOf(F.body, fs), th.ink], gn: (fs, th) => [fontOf(F.body, fs), th.ink],
  };
  function drawCell(c, x, y, w, ls, th, fs, lh, sq = 1) {
    const cx = x + w / 2;
    let py = y + 8;
    ls.forEach(l => {
      const h = lineH(l, fs, lh) * sq, [font, color] = STYLE[l.kind](fs, th);
      c.font = font;
      // `10 야간` 처럼 긴 날짜는 칸 양옆에 여백이 남도록 줄여요
      if (l.kind === 'date') { const tw = c.measureText(l.text).width, room = w - 24; if (tw > room) c.font = fontOf(F.body, fs * 1.05 * room / tw); }
      if (l.kind === 'gn') pill(c, cx, py + h / 2, l.text, w - 8, fs, th, h - 1);
      else { c.fillStyle = color; c.fillText(String(l.text), cx, py + h / 2, w - 10); }
      py += h;
    });
  }

  // ── 1일: 이름을 가운뎃점으로 이어요 ──
  // 끝줄에 이름 하나만 남지 않게 줄 수는 그대로 두고 폭을 좁혀요
  function wrapNames(c, list, w, fs) {
    const gap = c.measureText(' · ').width, items = list.map(s => ({ s, iw: c.measureText((s.cell ?? s.name)).width + (s.guest ? fs * .6 : 0) }));
    const wrap = lim => {
      const rows = [[]];
      let used = 0;
      items.forEach(i => {
        if (rows[rows.length - 1].length && used + gap + i.iw > lim) { rows.push([]); used = 0; }
        used += (rows[rows.length - 1].length ? gap : 0) + i.iw;
        rows[rows.length - 1].push(i);
      });
      return rows;
    };
    let rows = wrap(w);
    for (let lim = w - fs; lim > 0; lim -= fs) { const r = wrap(lim); if (r.length > rows.length) break; rows = r; }
    return { rows, gap };
  }
  const widthOf = (row, gap) => row.reduce((n, i) => n + i.iw, 0) + (row.length - 1) * gap;
  function fitNames(c, list, w, h, fs0) {
    for (let fs = Math.floor(fs0); ; fs--) {
      c.font = fontOf(F.body, fs);
      const r = wrapNames(c, list, w, fs);
      if (fs <= 16 || (r.rows.length * fs * 1.6 <= h && r.rows.every(row => widthOf(row, r.gap) <= w))) return { ...r, fs };
    }
  }
  function nameDots(c, [x, y, w, h], list, th, fs0) {
    const { rows, gap, fs } = fitNames(c, list, w, h, fs0), lh = fs * 1.6, top = y + (h - rows.length * lh) / 2;
    c.font = fontOf(F.body, fs);
    rows.forEach((row, r) => {
      const cy = top + lh * (r + .5);
      let px = x + (w - widthOf(row, gap)) / 2;
      row.forEach(({ s, iw }, i) => {
        if (s.guest) pill(c, px + iw / 2, cy, (s.cell ?? s.name), iw + fs * .1, fs, th);
        else { c.fillStyle = PANEL_INK; c.fillText((s.cell ?? s.name), px + iw / 2, cy); }
        px += iw;
        if (i < row.length - 1) { c.fillStyle = th.ac; c.fillText('·', px + gap / 2, cy); px += gap; }
      });
    });
  }
  // 1일 패널 · 1주 칸 안 연분홍 종이를 흰색으로 바꿔요. 밝은 종이만 하얘지고 검은 틀과 그 가장자리는 그대로예요
  function whiten(c, [px, py, pw, ph]) {
    const x = Math.floor((px - 1) * SCALE), y = Math.floor((py - 1) * SCALE), w = Math.ceil((pw + 2) * SCALE), h = Math.ceil((ph + 2) * SCALE);
    const img = c.getImageData(x, y, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const t = Math.min(1, Math.max(0, (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11 - 140) / 65));
      if (t) for (let k = i; k < i + 3; k++) d[k] += (255 - d[k]) * t;
    }
    c.putImageData(img, x, y);
  }
  // 1주 요일 줄을 층 색으로: 칸 가운데는 종이→층 색, 글자→흰색. 가장자리는 종이만 층 색이 되고 검은 줄은 그대로예요
  function headTint(c, xs, top, bot, rgb) {
    const x0 = Math.round(xs[0] * SCALE), y0 = Math.round(top * SCALE), w = Math.round((xs[xs.length - 1] - xs[0]) * SCALE), h = Math.round((bot - top) * SCALE);
    const img = c.getImageData(x0, y0, w, h), d = img.data, pad = 5 * SCALE;
    const mid = Array.from({ length: w }, (_, x) => { const X = xs[0] + x / SCALE; return xs.some((a, i) => i < xs.length - 1 && X > a + 8 && X < xs[i + 1] - 8); });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
      if (mid[x] && y > pad && y < h - pad) { const t = Math.min(1, Math.max(0, (l - 80) / 120)); for (let k = 0; k < 3; k++) d[i + k] = rgb[k] * t + 255 * (1 - t); }
      else { const t = Math.min(1, l / 215); for (let k = 0; k < 3; k++) d[i + k] = rgb[k] * t; }
    }
    c.putImageData(img, x0, y0);
  }
  function drawPanel(c, p, wp, ds, fs0) {
    const th = pale(wp), d = A.store.day(ds, wp), night = nightOf(d);
    const [px, py, pw, ph] = p, inX = px + 34, inW = pw - 68, name = fs0 * .64;
    whiten(c, p);
    let top = py + 22, h = ph - 44;
    if (!isOpen(d)) { if (isOff(d, ds, wp)) { c.font = fontOf(F.body, fs0 * .8); c.fillStyle = th.sub; c.fillText(th.off, px + pw / 2, py + ph / 2); } return; }
    if (d.event) { c.font = fontOf(F.body, fs0 * .56); c.fillStyle = th.ev; c.fillText(d.event, px + pw / 2, top + fs0 * .4); top += fs0 * .8; h -= fs0 * .8; }
    if (!night.length) { nameDots(c, [inX, top, inW, h], d.shifts, th, name); return; }
    const colW = (inW - 44) / 2, labelH = fs0 * .86, listH = h - labelH;
    // 주간 · 야간 글자는 같은 크기로 맞춰요
    const fs = Math.min(...[d.shifts, night].map(l => fitNames(c, l, colW, listH, name * .78).fs));
    [['주간', d.shifts, inX], ['야간', night, inX + colW + 44]].forEach(([label, list, x]) => {
      c.font = fontOf(F.body, fs0 * .56); c.fillStyle = th.ac; c.fillText(label, x + colW / 2, top + labelH / 2);
      nameDots(c, [x, top + labelH, colW, listH], list, th, fs);
    });
    c.fillStyle = TH[wp] ? PANEL_LINE : A.THEMES[wp].cl + '47'; c.fillRect(px + pw / 2 - 1, top + 6, 2, h - 12);
  }

  function drawTwoWeeks(c, L, o, from) {
    const th = thOf(o.wp), hasNight = L.x.length === 9, weeks = L.y.slice(1).map((_, n) => span(addDays(from, n * 7), 7));
    const first = (ds, i, r) => { const d = A.parse(ds); return d.getDate() === 1 || (r === 0 && i === 0) ? `${d.getMonth() + 1}/${d.getDate()}` : d.getDate(); };
    const grid = weeks.map((days, r) => days.map((ds, i) => dayLines(ds, o.wp, first(ds, i, r))));
    const nights = hasNight ? weeks.map(days => nightSets(days, o.wp)) : [];
    const lh = 1.55, all = grid.flat(), h = Math.min(...L.y.slice(1).map((y, i) => y - L.y[i])), fs = fitSize(all, h, L.fs, lh), sq = squeeze(all, h, fs, lh);
    grid.forEach((row, r) => row.forEach((ls, i) => drawCell(c, L.x[i], L.y[r], L.x[i + 1] - L.x[i], ls, th, fs, lh, sq)));
    nights.forEach((sets, r) => drawNight(c, L.x[7], L.y[r], L.x[8] - L.x[7], h, sets, th, fs, lh, sq));
  }
  function drawWeek(c, L, from) {
    const days = span(from, 7), lh = 1.32;
    const floors = arts().map(({ wp, p }) => {
      const [x, y0, y1, hy] = L.week[p], cells = days.map(ds => dayLines(ds, wp, A.parse(ds).getDate()));
      whiten(c, [x[0], y0, x[x.length - 1] - x[0], y1 - y0]); headTint(c, x, hy, y0, TH[wp].head);
      return { wp, x, y0, h: y1 - y0, cells, night: x.length === 9 ? nightSets(days, wp) : [] };
    });
    // 세 층 글자 크기는 같게, 빽빽한 칸은 줄 간격을 좁혀서 맞춰요
    const fs = Math.min(...floors.map(f => fitSize(f.cells, f.h, L.fs, 1.12)));
    floors.forEach(({ wp, x, y0, h, cells, night }) => {
      const th = pale(wp), sq = squeeze(cells, h, fs, lh);
      cells.forEach((ls, i) => drawCell(c, x[i], y0, x[i + 1] - x[i], ls, th, fs, lh, sq));
      drawNight(c, x[7], y0, x[8] - x[7], h, night, th, fs, lh, sq);
    });
  }

  // 매장 로고 (2026-11-17 사장님): 표 아래 빈 자리 가운데에 투명 배경 로고(logo-*-mark.png, 원본 100px 를 고해상도로 다시 그린 것) 그대로. 2주는 그 층 로고, 1주 · 1일은 모에모에큥 메이드 로고.
  // 자리는 LAYOUT 의 logo: [가운데 x, 가운데 y, 상자 크기] 로 바꿀 수 있어요. 로고는 상자 안에 비율대로 들어가요
  const bottomOf = L => L.y ? L.y[L.y.length - 1] : L.week ? L.week[L.week.length - 1][2] : Math.max(...L.panels.map(p => p[1] + p[3]));
  function drawLogo(c, L, W, H, img, round) {
    const b = bottomOf(L), free = H - b;
    const [cx, cy, d] = L.logo || [W / 2, b + free * .47, Math.round(Math.max(120, Math.min(220, free * .78)))];
    const k = d / Math.max(img.width, img.height), w = img.width * k, h = img.height * k;
    c.save();
    if (round) { const r = d * (L.plain ? .34 : .5); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip(); c.drawImage(img, cx - r, cy - r, r * 2, r * 2); c.restore(); return; }
    c.shadowColor = 'rgba(40,10,20,.22)'; c.shadowBlur = 10; c.shadowOffsetY = 2;
    c.drawImage(img, cx - w / 2, cy - h / 2, w, h);
    c.restore();
  }

  // 옵션 { scope:'2w'|'1w'|'1d', fmt:'story'|'post', wp, ds, fonts? } → 캔버스. 일정은 미리 불러 둔 뒤 불러요
  async function render(o) {
    const plain = !TH[o.wp], key = plain ? '' : keyOf(o), L = plain ? plainLayout(o) : LAYOUT[key], [W, H] = SIZE[o.fmt], title = titleOf(o), [from, to] = rangeOf(o);
    const round = plain || (o.scope === '2w' && !!A.ownLogo(o.wp));   // 1주 · 1일은 세 매장이 같이 쓰는 그림이라 로고가 그대로예요
    const days = span(from, Math.round((A.parse(to) - A.parse(from)) / 864e5) + 1);
    const names = days.flatMap(ds => (plain ? [o.wp] : arts().map(a => a.wp)).flatMap(w => { const d = A.store.day(ds, w); return [...d.shifts.map(s => (s.cell ?? s.name)), ...nightOf(d).map(m => (m.cell ?? m.name)), d.event || '']; })).join('');
    const fonts = o.fonts || FONT;
    const [img, logo] = await Promise.all([plain ? null : imageOf(key), round ? plainLogo(o.wp) : logoOf(o.scope === '2w' ? codeOf(o.wp) : 'maid'), fontsFor(`${title}${names}${plain ? o.wp + '일월화수목금토' : ''}층데빌메이드마츠리휴무폐업게스트주간야간0123456789/·`, fonts)]);
    F = fonts;
    const cv = document.createElement('canvas'); cv.width = W * SCALE; cv.height = H * SCALE;
    const c = cv.getContext('2d');
    c.scale(SCALE, SCALE); c.imageSmoothingQuality = 'high';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    if (plain) drawPlain(c, L, o, W, H); else c.drawImage(img, 0, 0, W, H);
    const [tx, ty, tw, th, tc] = L.title;
    let tf = Math.min(54, Math.round(th * .62));
    do c.font = fontOf(F.title, tf); while (c.measureText(title).width > tw - 48 && --tf > 24);
    c.fillStyle = tc; c.fillText(title, tx + tw / 2, ty + th / 2, tw - 32);
    if (L.labels) {
      c.font = fontOf(F.body, L.labels[0][3] * .86);
      arts().forEach(({ wp, p }) => { const [x, y, w, h] = L.labels[p]; c.fillStyle = TH[wp].ac; c.fillText(A.floorName(wp), x + w / 2, y + h / 2, w - 12); });
    }
    if (o.scope === '2w' || (plain && L.x)) drawTwoWeeks(c, L, o, from);
    else if (o.scope === '1w') drawWeek(c, L, from);
    else if (plain) drawPanel(c, L.panels[0], o.wp, o.ds, L.fs);
    else arts().forEach(({ wp, p }) => drawPanel(c, L.panels[p], wp, o.ds, L.fs));
    if (logo) drawLogo(c, L, W, H, logo, round);
    return cv;
  }

  // 미리보기: 큰 캔버스를 한 번에 줄이면 거칠어서 반씩 줄여요
  const thumb = (cv, w) => {
    let cur = cv;
    while (cur.width / 2 >= w) {
      const n = document.createElement('canvas'); n.width = cur.width >> 1; n.height = cur.height >> 1;
      const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, n.width, n.height);
      cur = n;
    }
    return cur;
  };

  const FILE_SCOPE = { '2w': '2주', '1w': '1주', '1d': '1일' }, FILE_FMT = { story: '스토리', post: '게시글' };
  const fileName = o => { const [from] = rangeOf(o), d = A.parse(from); return `출근표_${FILE_SCOPE[o.scope]}${o.scope === '2w' || !TH[o.wp] ? `_${o.wp}` : ''}_${d.getMonth() + 1}월${d.getDate()}일_${FILE_FMT[o.fmt]}.png`; };

  // o: { wp, ds } 처음 보여 줄 매장과 날짜 (없으면 맨 위 층 · 오늘)
  function open(o = {}) {
    const st = { scope: '2w', fmt: 'story', wp: WPS().includes(o.wp) ? o.wp : WPS()[0], ds: o.ds || A.today() };
    let alive = true, busy = false, seq = 0, png = null;
    const seg = (k, items) => `<div class="seg" role="group" data-k="${k}">${items.map(([v, l]) => `<button data-v="${v}" class="${st[k] === v ? 'on' : ''}" aria-pressed="${st[k] === v}">${l}</button>`).join('')}</div>`;
    const stepOf = () => (st.scope === '1d' ? 1 : 7);
    const rangeLabel = () => { const [a, b] = rangeOf(st); return st.scope === '1d' ? A.fmt(a) : `${A.fmtShort(a)} – ${A.fmtShort(b)}`; };
    // 매장 고르기: 2주는 매장마다. 1주 · 1일은 세 매장이 한 장이고, 그림이 없는 매장은 따로
    const chips = () => {
      const each = st.scope === '2w' ? WPS() : plains().length ? [...(arts().length ? [arts()[0].wp] : []), ...plains()] : [];
      if (each.length < (st.scope === '2w' ? 1 : 2)) return '';
      const joined = w => st.scope !== '2w' && !!TH[w], on = w => w === st.wp || (joined(w) && !!TH[st.wp]);
      return `<div class="chips cp-chips${each.length > 3 ? ' many' : ''}" style="--n:${each.length}" role="group" aria-label="매장">${each.map(w => { const t = A.THEMES[joined(w) ? '전체' : w]; return `<button class="chip${on(w) ? ' on' : ''}" data-w="${A.esc(w)}" aria-pressed="${on(w)}" style="--c:${t.cl || t.c};--cs:${t.cs};--ci:${t.ci}">${joined(w) ? '' : `<img src="${A.logo(w)}" alt="">`}<span class="ct"><b>${joined(w) ? arts().map(a => A.esc(a.wp)).join(' · ') : A.esc(w)}</b></span></button>`; }).join('')}</div>`;
    };
    const controls = () => `${seg('scope', [['2w', '2주'], ['1w', '1주'], ['1d', '1일']])}${seg('fmt', [['story', '스토리'], ['post', '게시글']])}
      ${chips()}
      <div class="ex-date"><button class="ex-nav prev" data-step="-1" aria-label="이전">${A.ICON.chev}</button><b>${A.esc(rangeLabel())}</b><button class="ex-nav" data-step="1" aria-label="다음">${A.ICON.chev}</button></div>`;
    const draw = async () => {
      const el = s.el, ctl = el.querySelector('.ex-ctl'), box = el.querySelector('.ex-prev'), btn = el.querySelector('.sheet-a .primary'), me = ++seq;
      ctl.innerHTML = controls();
      ctl.querySelectorAll('[data-k] button').forEach(b => b.onclick = () => { st[b.parentElement.dataset.k] = b.dataset.v; draw(); });
      ctl.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { st.wp = b.dataset.w; draw(); });
      ctl.querySelectorAll('[data-step]').forEach(b => b.onclick = () => { st.ds = addDays(st.ds, b.dataset.step * stepOf()); draw(); });
      png = null; btn.disabled = true;
      box.innerHTML = '<div class="tl-load"><span class="spin"></span></div>';
      const [from, to] = rangeOf(st), ok = await A.store.ensure(from, to);
      if (!alive || me !== seq) return;
      if (!ok) { box.innerHTML = A.emptyBox('cal', '불러오지 못했어요', '시트를 닫고 다시 열어 주세요'); return; }
      if (!A.isAdmin() && [from, to].some(d => A.store.isDraft(d))) { box.innerHTML = A.lockedMonth(); return; }
      try {
        const cv = await render(st);
        if (!alive || me !== seq) return;
        // 공유는 누른 직후에 불러야 해서 PNG 는 미리 만들어 둬요
        png = new Promise(r => cv.toBlob(r, 'image/png'));
        // 보이는 크기는 폭과 화면 높이 58% 안에서 비율대로 직접 정해요 (엔진마다 auto 크기 계산이 달라서)
        const t = thumb(cv, box.clientWidth * (window.devicePixelRatio || 1)), k = Math.min(box.clientWidth / cv.width, window.innerHeight * .58 / cv.height);
        const w = Math.floor(cv.width * k); t.style.width = `${w}px`; t.style.height = `${Math.round(w * cv.height / cv.width)}px`;
        box.replaceChildren(t); btn.disabled = false;
      } catch (e) {
        if (alive && me === seq) box.innerHTML = A.emptyBox('cal', '이미지를 만들지 못했어요', (e && e.message) || '');
      }
    };
    const save = async (close, el) => {
      if (busy || !png) return;
      const btn = el.querySelector('.sheet-a .primary'), label = btn.textContent;
      busy = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = '만드는 중…';
      try {
        const blob = await png;
        if (!blob) throw new Error('이미지를 만들지 못했어요');
        await A.capture.deliver(blob, fileName(st));
      } catch (e) {
        A.toast('이미지를 저장하지 못했어요: ' + ((e && e.message) || e), true);
      } finally {
        busy = false; btn.removeAttribute('aria-busy'); btn.textContent = label;
      }
    };
    const s = A.sheet({
      title: '출근표 이미지',
      html: '<div class="ex-ctl"></div><div class="ex-prev"></div>',
      actions: [{ label: '이미지 저장하기', kind: 'primary', onClick: save }],
      onClose: () => { alive = false; },
    });
    draw();
    return s;
  }

  A.exportImg = { open, render };
}
