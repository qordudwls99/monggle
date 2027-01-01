// 관리 화면 틀: 팀 고르기, 메뉴, 넓은 화면(왼쪽 메뉴 · 가운데 · 오른쪽 칸), 팀마다 할 일 셈하기, 되돌리기 알림.
// 화면은 41(할 일 · 모든 팀) 42(근무표) 43(직원 · 매장 · 기록). 창과 쓰기는 31-admin.js(A.adminActs) 와 10-day.js 것을 그대로 써요.
// 휴대폰은 한 칸, 넓은 화면(1024 이상)은 세 칸. 오른쪽 칸에 뜨는 것은 휴대폰에서 시트로 떠요 (D.panel)
{
  const A = window.App, I = A.ICON, esc = A.esc;
  const wideQ = window.matchMedia('(min-width:1024px)'), wide = () => wideQ.matches;
  Object.assign(I, {
    todo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 5h8"/><path d="M13 12h8"/><path d="M13 19h8"/><path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/></svg>',
    people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/></svg>',
    log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>',
    teams: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  });

  // ── 어디를 보는지 ── all = 모든 팀 (최종 관리자이고 팀이 둘 이상일 때만). 기기에 기억해요
  const D = A.adm = { page: 'todo', all: null, ym: null, pages: {} };
  const KEY = () => 'adm:' + (A.session ? A.session.id : '');
  const save = () => { try { localStorage.setItem(KEY(), JSON.stringify({ page: D.page, all: D.all })); } catch (e) { /* 이번만 */ } };
  let who = null;
  function restore() {
    if (who === KEY()) return; who = KEY(); D.page = 'todo'; D.all = null; D.ym = null;
    try { const s = JSON.parse(localStorage.getItem(who) || '{}'); if (s.page) D.page = s.page; if (typeof s.all === 'boolean') D.all = s.all; } catch (e) { /* 처음부터 */ }
  }
  const mine = () => A.teams().filter(t => t.can_edit);
  const canAll = () => A.isSuper() && A.teamsLive && mine().length > 1;
  const isAll = () => canAll() && D.all !== false;
  // 메뉴. 모든 팀에서는 팀과 직원만. 없는 것은 보이지 않아요
  const menu = () => isAll() ? [['teams', '팀', 'teams'], ['people', '직원', 'people'], ...(D.has.log ? [['log', '기록', 'log']] : [])]
    : [['todo', '할 일', 'todo'], ['sched', '근무표', 'grid'], ['people', '직원', 'people'], ['stores', '매장', 'closed'], ...(D.has.log ? [['log', '기록', 'log']] : [])];
  D.has = { log: false, until: false, notice: false, addTeam: false };                 // 새 서버 함수가 있는지 (probe)
  const cur = () => { const m = menu(); return (m.find(x => x[0] === D.page) || m[0])[0]; };
  function go(page, o = {}) {
    unsay(); const team0 = A.teamId(), ym0 = D.ym;
    if ('team' in o) { D.all = o.team === null; if (o.team) A.useTeam(Number(o.team)); D.sel = null; }
    if (o.ym) { D.ym = o.ym; D.ymTeam = A.teamId(); }
    if (o.sel !== undefined) D.sel = o.sel;
    if (page && page !== D.page) { D.page = page; if (o.sel === undefined) D.sel = null; }
    if (!D.sel && pane && !pane.sheet) pane = null;
    save();
    // 다른 팀이나 달이 뜰 때까지 앞 화면은 누를 수 없어요. 새 화면이 그려지면 통째로 바뀌어요
    if (A.teamId() !== team0 || D.ym !== ym0) document.querySelectorAll('#screen .ad-main, #screen .ad-side').forEach(x => x.classList.add('ad-wait'));
    if (A.state.tab !== 'admin') return A.go('admin');
    return A.render();
  }

  // 위 이름: 팀이 여럿인 사람만 눌러서 바꿔요. 팀이 하나면 다른 팀이 있다는 말이 어디에도 없어요
  const scopeName = () => isAll() ? '모든 팀' : (A.teamRow() || {}).name || '관리';
  D.brand = () => { restore(); return mine().length > 1 ? `<button class="brand ad-scope" data-scope aria-haspopup="dialog">${esc(scopeName())}${I.down}</button>` : '<span class="brand">관리</span>'; };
  D.bindBrand = root => { const b = root.querySelector('[data-scope]'); if (b) b.onclick = openScope; };
  function openScope() {
    const row = (id, name, on) => `<button class="lrow ad-pickt${on ? ' on' : ''}" data-t="${id}"${on ? ' aria-current="true"' : ''}><span class="lm"><span class="lt">${esc(name)}</span></span>${on ? I.check : ''}</button>`;
    A.sheet({ title: '팀', html: `<div>${canAll() ? row('', '모든 팀', isAll()) : ''}${mine().map(t => row(t.id, t.name, !isAll() && t.id === A.teamId())).join('')}</div>`,
      onOpen: (el, close) => el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { close(); go(null, { team: b.dataset.t ? +b.dataset.t : null }); }) });
  }

  // ── 되돌리기가 있는 알림 ──
  let barT, barEl;
  function unsay() { if (barEl) barEl.remove(); clearTimeout(barT); }
  function say(msg, undo) {
    unsay();
    if (!undo) { A.toast(msg); return; }
    document.getElementById('toast').classList.remove('show');
    barEl = document.createElement('div'); barEl.className = 'ad-undo'; barEl.setAttribute('role', 'status');
    barEl.innerHTML = `<span>${esc(msg)}</span><button>되돌리기</button>`;
    const el = barEl; el.querySelector('button').onclick = () => { el.remove(); undo(); };
    document.getElementById('app').appendChild(el); barT = setTimeout(() => el.remove(), 6000);
  }
  D.say = say; D.unsay = unsay;
  // 읽지 못했을 때. 빈자리 없음, 근무 없음처럼 보이면 안 돼요
  D.failBox = () => `${A.emptyBox('cal', '불러오지 못했어요')}<p class="ad-again"><button class="btn" data-again>다시 불러오기</button></p>`;
  D.bindFail = box => { box.querySelector('[data-again]').onclick = () => A.render({ keep: true }); };

  // ── 넓은 화면의 오른쪽 칸 / 휴대폰의 시트 ── draw(box, api). api.close() · api.redraw()
  let pane = null;
  D.panel = (key, title, draw, { actions = [], onClose, stay } = {}) => {
    if (wide()) {
      const host = document.querySelector('#screen .ad-side'); if (!host) return null;
      pane = { key, title, draw, actions, onClose, stay }; D.sel = key;
      paintPane(host); return pane;
    }
    let api;
    const s = A.sheet({ title, html: '<div class="ad-pn"></div>', actions, onClose: () => { if (pane && pane.sheet === s) pane = null; if (onClose) onClose(); }, onOpen: el => { api = { el, box: el.querySelector('.ad-pn'), redraw: () => draw(el.querySelector('.ad-pn'), api), close: () => s.close() }; } });
    pane = { key, sheet: s, redraw: api.redraw }; api.redraw(); return pane;
  };
  function paintPane(host) {
    const p = pane; host.innerHTML = `<div class="ad-side-h"><h2>${esc(p.title)}</h2>${p.stay ? '' : `<button class="ad-px" data-px aria-label="닫기">${I.x}</button>`}</div><div class="ad-side-b" data-keep="side"><div class="ad-pn"></div></div>${p.actions.length ? `<div class="ad-side-a">${p.actions.map((a, i) => `<button class="btn ${a.kind || ''}" data-pa="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}`;
    host.classList.add('open');
    const api = { el: host, box: host.querySelector('.ad-pn'), redraw: () => p.draw(host.querySelector('.ad-pn'), api), close: () => { pane = null; D.sel = null; host.innerHTML = ''; host.classList.remove('open'); D.mark(null); if (p.onClose) p.onClose(); if (D.sideEmpty) D.sideEmpty(host); } };
    p.redraw = api.redraw; const px = host.querySelector('[data-px]'); if (px) px.onclick = api.close;
    host.querySelectorAll('[data-pa]').forEach(b => b.onclick = () => { const a = p.actions[+b.dataset.pa]; if (a.onClick) a.onClick(api.close, host); });
    api.redraw();
  }
  D.pane = () => pane; D.repane = () => { if (pane && pane.redraw) pane.redraw(); };

  // ── 셈하기: 팀 하나의 할 일 ──
  const addDays = (ds, n) => { const d = A.parse(ds); d.setDate(d.getDate() + n); return A.ymd(d); };
  const U = A.unit;
  const daysOf = ym => { const [y, m] = ym.split('-').map(Number), n = new Date(y, m, 0).getDate(); return Array.from({ length: n }, (_, i) => `${ym}-${A.pad(i + 1)}`); };   // 달의 모든 날. 주 단위 팀의 기간은 U.days
  const storesOf = t => (A.teamsLive ? A.allStores().filter(s => s.team_id === t) : A.FLOORS.map(f => A.storeInfo(f[0]) || { name: f[0] })).map(s => s.name);
  const kindName = (wp, k) => k === 'n' ? `${wp} 야간` : A.hasNight(wp) ? `${wp} 주간` : wp;
  // 하루 · 매장 · 주야의 빈자리: {ds, wp, k, n, slots(진짜와 셈한 것), apps}
  function vacs(ds, wp) {
    const i = A.store.day(ds, wp), out = [];
    if (i.closed) return out;
    if (i.slots.length || i.short) out.push({ ds, wp, k: 'd', n: i.slots.length, flag: i.short && !i.slots.length, slots: i.slots, have: i.shifts.length, need: i.dayNeed ?? null, apps: i.slots.flatMap(s => (s.applicants || []).map(a => ({ ...a, slot: s }))) });
    const sh = i.night ? i.night.members.filter(m => m.short) : [];
    if (sh.length) out.push({ ds, wp, k: 'n', n: sh.length, slots: sh, have: i.night.members.length - sh.length, need: i.nightNeed ?? null, apps: [] });
    return out;
  }
  const answersC = {};
  // 기간이면 걸친 달을 모두 읽어 그 기간의 날짜만
  async function allAnswers(ym, fresh, team) {
    if (U.isP(ym)) { const l = await Promise.all(U.yms(ym).map(y => allAnswers(y, fresh))), days = U.days(ym, team), q = await A.supa.from('submission_night_view').select('id,work_date').gte('work_date', days[0]).lte('work_date', days[days.length - 1]), ds = new Set(days), nq = new Set((q.data || []).map(n => 'n:' + n.id)); return Object.assign(l.flat().filter(a => a.qkey[0] === 'd' ? ds.has(a.qkey.slice(2)) : nq.has(a.qkey)), { failed: !!q.error || l.some(x => x.failed) }); }
    const c = answersC[ym]; if (!fresh && c && Date.now() - c.at < 30000) return c.p;
    // 02-store.js 의 answers 와 같은 읽기: 천 줄씩, 끝에 걸린 사람은 버렸다가 다음 번에 통째로 (읽는 사이 다시 제출해도 빠지지 않게)
    const p = (async () => { const out = []; for (let from = 0; ;) { const { data, error } = await A.supa.from('submission_answer_view').select('*').eq('ym', ym).gte('staff_id', from).order('staff_id').order('qkey').limit(1000), last = !error && data.length === 1000 ? data[999].staff_id : null;
      if (error || last === from) { delete answersC[ym]; A.toast('불러오지 못했어요. 당겨서 새로고침해 주세요', true); return Object.assign([], { failed: true }); } out.push(...data.filter(a => a.staff_id !== last)); if (last === null) return out; from = last; } })();
    answersC[ym] = { at: Date.now(), p }; return p;
  }
  const forget = () => { Object.keys(answersC).forEach(k => delete answersC[k]); };
  let sumSeq = null;
  // 하나라도 읽지 못하면 null. 못 읽은 근무를 「빈자리 없음」으로 셈하지 않게
  async function summary({ teams = mine().map(t => t.id) } = {}) {
    if (!A.teamsLive) teams = [0];
    const today = A.today(), end = addDays(today, 6), ym0 = A.ymOf(today), ym = A.ymShift(ym0, 1), s = A.session;
    if (await A.store.loadStatus({ cached: true }) === false) return null;
    const far = [daysOf(ym).pop(), ...teams.map(t => U.days(U.next(t), t).pop())].sort().pop(), ok = await A.store.ensure(today, far), bad = []; if (!ok) return null;
    // 주 단위 팀: 누가 냈는지는 답이 아니라 낸 기록으로 (submit_sends)
    const wk = teams.filter(t => U.isP(U.next(t))), sr = wk.length ? await A.supa.from('submit_send_view').select('*').in('team_id', wk) : { data: [] }; if (sr.error) return null; const sends = sr.data || [];
    const q = v => A.supa.from(v).select('*'), rows = r => { if (r.error) bad.push(r.error); return r.data || []; };
    const [ans, nq, sw, wait, months] = await Promise.all([allAnswers(ym), q('submission_night_view').gte('work_date', today).then(rows), A.store.swaps({ status: 'open' }),
      A.teamsLive ? A.api.direct('admin_waiting', { p_admin_id: s.id, p_pin: s.pin }).then(r => r.data || []) : [], A.teamsLive ? q('team_month_view').eq('ym', ym).then(rows) : [], A.store.directory({ maxAge: 30000 })]);
    await A.store.ensureLook(today, daysOf(ym).pop());
    const span = []; for (let ds = today; ds <= daysOf(ym).pop(); ds = addDays(ds, 1)) span.push(ds);
    const two = [...A.twice.scan(span)].map(([k, l]) => { const [pid, ds] = k.split('|'); return { key: k, id: +pid, ds, name: (A.store.everyone().find(p => Number(p.id) === +pid) || l[0].shift).name, l }; }).sort((a, b) => a.ds.localeCompare(b.ds));   // 같은 날 두 매장
    const ans0 = nq.some(n => A.ymOf(n.work_date) === ym0) ? await allAnswers(ym0) : [];
    if (bad.length || ans.failed || ans0.failed || sw.failed) return null;
    return teams.map(id => {
      const wps = storesOf(id), people = A.store.everyone().filter(p => !A.teamsLive || A.store.roleIn(p, id)), t = A.teamRow(id) || { id: 0, name: '' };
      const week = []; for (let ds = today; ds <= end; ds = addDays(ds, 1)) wps.forEach(w => week.push(...vacs(ds, w)));
      const uk = U.next(id), per = U.isP(uk);                                    // 이 팀이 준비할 것: 다음 달이거나 다음 기간
      const own = a => !A.teamsLive || a.team_id === id, sent = new Set(per ? sends.filter(x => x.team_id === id && x.starts === uk).map(x => Number(x.staff_id)) : ans.filter(own).map(a => Number(a.staff_id))), ask = A.store.asked(people, sent, id);
      const st = A.store.status(per ? uk : ym, id || undefined), until = per ? st.until : (months.find(m => m.team_id === id) || {}).submit_until || null;
      let lack = 0, put = 0; U.days(per ? uk : ym, id).forEach(ds => wps.forEach(w => { vacs(ds, w).forEach(v => { lack += v.n; }); const i = A.store.day(ds, w); put += i.shifts.length + (i.night ? i.night.members.filter(m => !m.short).length : 0); }));
      // 확정 안 한 야간: 가능하다고 낸 사람이 있는데 아직 아무도 안 넣은 날
      const nights = nq.filter(n => wps.includes(n.workplace) && A.canEdit(n.workplace)).map(n => { const yes = (A.ymOf(n.work_date) === ym ? ans : ans0).filter(a => a.qkey === 'n:' + n.id && a.choice === '가능'), i = A.store.day(n.work_date, n.workplace); return { id: n.id, date: n.work_date, wp: n.workplace, hours: n.hours, label: n.label, yes, set: !!(i.night && i.night.members.some(m => !m.short)) }; }).filter(n => !n.set && n.yes.length).sort((a, b) => a.date.localeCompare(b.date));
      const open = sw.filter(x => wps.includes(x.wp) && new Date(x.date + 'T16:00:00') > Date.now());
      const locked = people.filter(p => p.locked && !A.store.resting(p, id));   // 쉬는 중인 사람은 직원에서 이름을 치면 풀 수 있어요
      const o = { id, team: t, wps, today: week.filter(v => v.ds === today), week, later: week.filter(v => v.ds !== today), apps: week.flatMap(v => v.apps.map(a => ({ ...a, v }))), swaps: open, twice: two.filter(x => x.l.some(p => p.edit && wps.includes(p.wp))), ym: per ? uk : ym, per, late: U.late(id || undefined), name: U.name(per ? uk : ym, id), st, until, sent: ask.done.length, total: ask.all.length, missing: ask.missing, rest: ask.rest, block: ask.block, lack, put, nights, locked, waiting: wait };
      o.todayN = o.today.reduce((a, v) => a + (v.n || 1), 0); o.laterN = o.later.reduce((a, v) => a + (v.n || 1), 0);
      o.stage = stageOf(o); o.top = topOf(o); return o;
    });
  }
  const dday = ds => Math.round((A.parse(ds) - A.parse(A.today())) / 864e5);
  const ddayText = ds => { const n = dday(ds); return n < 0 ? '마감 지남' : n === 0 ? '오늘 마감' : `마감 ${n}일 전`; };
  // 달 단계: 희망 받기 → 짜기 → 공개
  function stageOf(o) {
    const m = o.per ? o.name : +o.ym.slice(5);
    if (o.st.submit_open) return { k: 'hope', m, text: `희망 ${o.sent}/${o.total}`, note: o.until ? ddayText(o.until) : '받는 중' };
    if (!o.st.published) return o.sent || o.put ? { k: 'make', m, text: o.lack ? `모자란 자리 ${o.lack}` : `짜는 중`, note: '공개 전' } : { k: 'none', m, text: '희망 받기 전', note: '' };
    return { k: 'open', m, text: '공개됨', note: '' };
  }
  // 가장 급한 것 하나. rank 가 작을수록 급해요. 9 는 급한 것 없음
  function topOf(o) {
    const left = dday(o.per ? o.ym : o.ym + '-01'), soonDays = o.per ? 3 : 7, miss = o.missing.length;
    if (o.todayN) return { rank: 0, red: true, text: '오늘 빈자리', n: o.todayN, go: 'today' };
    if (o.late) return { rank: 1, red: true, text: `${U.name(o.late.starts, o.id)} 공개 전`, n: '시작함', go: 'late' };   // 시작했는데 아직 공개하지 않은 2주
    if (!o.st.published && left <= soonDays) return { rank: 1, red: true, text: `${o.name} 공개 전`, n: `${left}일 남음`, go: 'sched' };
    const soon = o.later.filter(v => dday(v.ds) <= 2).reduce((a, v) => a + (v.n || 1), 0);
    if (soon) return { rank: 2, text: '모레까지 빈자리', n: soon, go: 'week' };
    if (o.twice.length) return { rank: 2.5, text: '같은 날 두 매장', n: o.twice.length, go: 'twice' };
    if (o.st.submit_open && o.until && dday(o.until) <= 3 && miss) return { rank: 3, text: '희망 미제출', n: miss, go: 'hope' };
    if (o.apps.length + o.swaps.length) return { rank: 4, text: '답할 신청과 대타', n: o.apps.length + o.swaps.length, go: 'reply' };
    if (o.laterN) return { rank: 5, text: '이번 주 빈자리', n: o.laterN, go: 'week' };
    return { rank: 9, text: '급한 것 없음', n: '', go: 'todo' };
  }
  const nameV = v => `${kindName(v.wp, v.k)}${v.n ? ' ' + v.n : ''}`;

  // ── 새 서버 함수가 있는지: 답을 들을 때까지만 물어봐요. 없으면 그 단추가 아예 없어요. 연결이 끊긴 것은 답이 아니라서 다시 물어봐요 ──
  let probed = null, tries = 0;
  function probe() {
    const s = A.session, k = s && s.id; if (probed === k) return; probed = k;
    const t = mine()[0]; if (!t) return;
    A.api.direct('admin_log', { p_admin_id: s.id, p_pin: s.pin, p_team: t.id, p_limit: 1 }).then(r => { 
      if (r.error) { if (!/^(PGRST202|P0001|42)/.test(r.error.code || r.error.message || '') && ++tries < 8) setTimeout(() => { if (probed === k) { probed = null; if (A.state.tab === 'admin') probe(); } }, tries * 3000); return; }
      tries = 0; Object.assign(D.has, { log: true, until: true, notice: true, addTeam: true }); A.render({ keep: true }); });
  }

  // ── 틀 그리기 ──
  A.screen('admin', {
    async render(el, { keep } = {}) {
      el.dataset.theme = 'all'; restore();
      if (!A.isAdmin() && !A.anyAdmin()) { el.innerHTML = A.emptyBox('lock', '관리자만 볼 수 있어요'); return; }
      const page = cur(); if (page !== D.page) { D.page = page; }
      await A.store.loadStatus({ cached: true });
      if (!D.ym || (U.isP(D.ym) ? !U.of(D.ym) : !U.days(D.ym).length || (U.list().length && D.ymTeam !== A.teamId()))) D.ym = U.next();   // 처음, 그리고 단위가 다른 팀으로 옮겼을 때
      D.ymTeam = A.teamId();
      A.adminActs.setMonth(D.ym);
      await A.adminActs.v2db();
      const m = menu(), w = wide();
      el.classList.add('ad-root', 'p-' + page); el.classList.toggle('wide', w);
      const item = ([k, l, ic]) => `<button class="ad-mi${k === page ? ' on' : ''}" data-pg="${k}"${k === page ? ' aria-current="page"' : ''}>${w ? I[ic] : ''}<span>${l}</span></button>`;
      el.innerHTML = w ? `<nav class="ad-nav" aria-label="관리 메뉴"><div class="ad-nav-t">${D.brand()}</div>${m.map(item).join('')}<div class="ad-nav-g"></div>${A.TABS.filter(t => t[0] !== 'admin').map(([k, l, ic]) => `<button class="ad-mi sub" data-tabgo="${k}">${I[ic]}<span>${l}</span></button>`).join('')}<div class="ad-nav-b"><button class="icon-btn bell" data-bell aria-label="알림">${I.bell}</button><button class="icon-btn me-btn" data-me aria-label="내 정보">${A.avatar(A.session.name, 'me-av', A.session.avatar)}</button></div></nav>
        <div class="ad-main"></div><aside class="ad-side"></aside>` : `${m.length > 1 ? `<nav class="ad-tabs" aria-label="관리 메뉴">${m.map(item).join('')}</nav>` : ''}<div class="ad-main"></div>`;
      D.bindBrand(el);
      el.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => { if (b.dataset.pg !== D.page) D.sel = null; go(b.dataset.pg); });
      el.querySelectorAll('[data-tabgo]').forEach(b => b.onclick = () => A.go(b.dataset.tabgo));
      const me = el.querySelector('[data-me]'); if (me) me.onclick = () => A.account.open();
      D.sideEmpty = null;
      if (!keep) { if (!w && pane && pane.sheet) pane = null; }
      await D.pages[page].render(el.querySelector('.ad-main'), { keep, side: el.querySelector('.ad-side') });
      probe();
    },
    attached(root) {
      const b = root.querySelector('[data-bell]'); if (b && A.bell) A.bell.mount(b);
      root.querySelectorAll('[data-keep]').forEach(x => { const v = kept[D.page + x.dataset.keep]; if (v) { x.scrollTop = v[0]; x.scrollLeft = v[1]; } });
      const side = root.querySelector('.ad-side');
      if (side) { if (pane && !pane.sheet && pane.key === D.sel) paintPane(side); else { pane = null; if (D.sideEmpty) D.sideEmpty(side); } }
      const p = D.pages[D.page]; if (p.attached) p.attached(root);
    },
  });
  // 안쪽 스크롤 자리 기억 (다시 그려도 그 자리)
  const kept = {};
  document.addEventListener('scroll', e => { const x = e.target; if (x.dataset && x.dataset.keep) kept[D.page + x.dataset.keep] = [x.scrollTop, x.scrollLeft]; }, { capture: true, passive: true });
  wideQ.addEventListener('change', () => { if (A.state.tab === 'admin') { pane = null; D.sel = null; A.render(); } });

  Object.assign(D, { wide, go, mine, canAll, isAll, menu, summary, vacs, nameV, kindName, addDays, daysOf, storesOf, allAnswers, forget, dday, ddayText, openScope, probe, stageOf });
}
