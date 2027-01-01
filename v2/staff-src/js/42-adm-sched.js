// 근무표: 한 달을 화면을 옮기지 않고 짜요. 위에 단계(희망 → 짜기 → 공개), 가운데 사람 × 날짜 표, 오른쪽에 고른 사람이나 날짜.
// 표: 붓을 골라 누르거나 끌면 바로 들어가요. 희망(연한 칸) · 배정(진한 칸) · 매장마다 있는 수/기본 인원이 같은 표에 있어요.
// 저장은 모아서 한 번에 (admin_set_assignments, supabase-v2-admin.sql). 그 함수가 없는 서버에서는 저장하지 못했다고 알리고 칸을 되돌려요
{
  const A = window.App, I = A.ICON, esc = A.esc, D = A.adm, X = A.adminActs;
  const coll = new Intl.Collator('ko'), me = () => A.session;
  let statYm = null;                 // 일수를 달로 볼 때 그 달 (주 단위 팀만. 비면 지금 기간)
  const VIEWS = [['grid', '표'], ['cal', '달력'], ['night', '야간'], ['stat', '일수']];
  let view = null, brush = 'hope', sort = 'name', find = '', only = 'all', store = null;
  let G = null;                      // 지금 표: {ym, team, days, people, pref, npref, day, night, wps, kinds, busy, L(저장 줄), off(불러오지 못함)}
  const wps = () => A.FLOORS.map(f => f[0]);
  const kindsOf = () => wps().flatMap(w => A.hasNight(w) ? [[w, 'd'], [w, 'n']] : [[w, 'd']]);
  const short = w => { const f = A.firstSyl(w); return wps().some(x => x !== w && A.firstSyl(x) === f) ? [...w].slice(0, 2).join('') : f; };
  // 칸의 표시: 매장이 하나면 ✓ 근무 · ○ 희망, 여럿이면 매장 첫 글자. 어디든 되면 ○, 안 되면 ×, 야간은 달
  const O = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><circle cx="12" cy="12" r="7.5"/></svg>', MOON = I.moon;
  const letter = w => wps().length === 1 ? I.check : esc(short(w)), wish = w => wps().length === 1 ? O : esc(short(w));
  const cls = ds => { const w = A.parse(ds).getDay(); return w === 0 ? ' sun' : w === 6 ? ' sat' : ''; };
  const md = ds => `${+ds.slice(5, 7)}/${+ds.slice(8)}`;

  // ── 읽기 ──
  // 하나라도 읽지 못하면 null. 빈 표를 주면 거기에 칠하거나 가져올 때 있던 근무가 옮겨져요
  async function load(ym) {
    const days = A.unit.days(ym), s = me(), team = A.teamId(), kinds = kindsOf(), names = wps();
    const none = { data: [] }, [ok, ans, nq, busy, mon] = await Promise.all([A.store.ensure(days[0], days[days.length - 1]), D.allAnswers(ym), A.store.nightQuestions(ym),
      A.teamsLive ? A.api.direct('admin_busy', { p_admin_id: s.id, p_pin: s.pin, p_team: team, p_from: days[0], p_to: days[days.length - 1] }) : none, A.teamsLive && !A.unit.isP(ym) ? A.supa.from('team_month_view').select('*').eq('ym', ym) : none, A.store.ensureLook(days[0], days[days.length - 1])]);
    if (!ok || ans.failed || nq.failed || busy.error || mon.error || A.teamId() !== team) return null;
    const g = { ym, team, days, st: A.store.status(ym), until: A.unit.isP(ym) ? A.store.status(ym).until : ((mon.data || []).find(m => m.team_id === team) || {}).submit_until || null, nq, pref: {}, npref: {}, day: {}, night: {}, sent: new Set(), busy: new Set((busy.data || []).map(b => b.staff_id + '|' + b.work_date)), kinds, wps: names, L: lineOf(team, ym) };
    const qn = Object.fromEntries(nq.map(n => ['n:' + n.id, n]));
    const gap = !A.unit.isP(ym) && A.unit.list().length ? new Set(days) : null;     // 첫 기간 앞에 남은 며칠: 그 날짜의 답만
    ans.forEach(a => { if (A.teamsLive && a.team_id !== g.team) return; if (gap && !gap.has(a.qkey[0] === 'd' ? a.qkey.slice(2) : (qn[a.qkey] || {}).date)) return; g.sent.add(Number(a.staff_id)); if (a.qkey.startsWith('d:')) g.pref[a.staff_id + '|' + a.qkey.slice(2)] = a.choice; else { const n = qn[a.qkey]; if (n) g.npref[a.staff_id + '|' + n.date + '|' + n.wp] = a.choice; } });
    // off: 근무 제출이 꺼졌거나 쉬는 중. 그 달에 냈거나 근무가 있으면 줄이 나오고, 아니면 이름을 칠 때만 (showing)
    if (A.unit.isP(ym)) { const r = await A.supa.from('submit_send_view').select('*').eq('team_id', team).eq('starts', ym); if (r.error) return null; g.sent = new Set((r.data || []).map(x => Number(x.staff_id))); }   // 주 단위 팀은 낸 기록으로 (답만 남은 사람은 미제출)
    await A.store.directory({ maxAge: 30000 }); g.ask = A.store.asked(A.store.staff(), g.sent, team);
    g.people = A.store.staff().map(p => ({ id: Number(p.id), name: p.name, p, off: A.store.quiet(p) && !g.sent.has(Number(p.id)) })).sort((a, b) => coll.compare(a.name, b.name));
    if (A.unit.isP(ym)) { g.prefAll = {}; (await Promise.all(A.unit.yms(ym).map(y => D.allAnswers(y)))).flat().forEach(a => { if (a.team_id === team && a.qkey[0] === 'd') g.prefAll[a.staff_id + '|' + a.qkey.slice(2)] = a.choice; }); }   // 일수를 달로 볼 때의 희망
    read(g);
    // 그 달에 근무가 있는데 지금은 이 팀이 아닌 사람 (퇴사 · 뺀 사람). 표와 일수, 엑셀에 이름이 남게. 칠할 수는 없어요
    const now = new Set(g.people.map(p => p.id)), left = new Set(A.store.gone().map(p => p.id)), seen = {}, add = x => { const id = Number(x.staffId); if (x.staffId != null && !now.has(id)) seen[id] = x.name; };
    g.days.forEach(ds => g.wps.forEach(w => { const i = g.info[ds + '|' + w]; i.shifts.forEach(add); if (i.night) i.night.members.forEach(add); }));
    g.gone = Object.keys(seen).map(id => ({ id: +id, name: seen[id], gone: left.has(+id) ? '퇴사' : '뺀 사람' })); g.rows = [...g.people, ...g.gone].sort((a, b) => coll.compare(a.name, b.name));
    return g;
  }
  // 저장소 → 표. day[sid|ds] = [매장…], night[sid|ds] = 매장
  function read(g) {
    g.day = {}; g.night = {}; g.info = {}; g.two = A.twice.scan(g.days);          // two: 같은 날 두 매장 (서버에 있는 것)
    g.days.forEach(ds => g.wps.forEach(w => { const i = A.store.day(ds, w); g.info[ds + '|' + w] = i;
      i.shifts.forEach(s => { if (s.staffId != null) (g.day[s.staffId + '|' + ds] = g.day[s.staffId + '|' + ds] || []).push(w); });
      if (i.night) i.night.members.forEach(m => { if (m.staffId != null) g.night[m.staffId + '|' + ds] = w; }); }));
    g.L.day = { ...g.day }; g.L.night = { ...g.night }; count(g);                // 서버에 있는 그대로. 저장하지 못하면 여기로 돌아가요
  }
  // 매장 · 날짜마다 있는 수. 저장 전에도 표에서 바로 세요 (게스트와 손으로 올린 빈자리는 저장소 것)
  function count(g) {
    g.cnt = {}; g.load = {};
    const add = (k, id, ds, n) => { g.cnt[k] = (g.cnt[k] || 0) + 1; const l = g.load[id] = g.load[id] || { d: new Set(), n: 0, by: {} }; l.d.add(ds); if (n) l.n++; };
    Object.entries(g.day).forEach(([k, l]) => { const [id, ds] = k.split('|'); new Set(l).forEach(w => { add(`${ds}|${w}|d`, id, ds); const b = g.load[id].by; b[w] = (b[w] || 0) + 1; }); });
    Object.entries(g.night).forEach(([k, w]) => { if (!w) return; const [id, ds] = k.split('|'); add(`${ds}|${w}|n`, id, ds, true); });
    g.days.forEach(ds => g.wps.forEach(w => { const i = g.info[ds + '|' + w]; const gd = i.shifts.filter(s => s.staffId == null).length, gn = i.night ? i.night.members.filter(m => m.staffId == null && !m.short).length : 0; if (gd) g.cnt[`${ds}|${w}|d`] = (g.cnt[`${ds}|${w}|d`] || 0) + gd; if (gn) g.cnt[`${ds}|${w}|n`] = (g.cnt[`${ds}|${w}|n`] || 0) + gn; }));
  }
  const need = (ds, w, k) => { const i = G.info[ds + '|' + w]; if (i.closed) return null; if (k === 'n') return i.nightNeed ?? (i.night ? i.night.members.filter(m => !m.virtual).length || null : null); const hand = i.slots.filter(s => !s.virtual).length; return i.dayNeed != null ? Math.max(i.dayNeed, hand ? i.shifts.length + hand : 0) : hand ? i.shifts.length + hand : null; };
  const have = (ds, w, k) => G.cnt[`${ds}|${w}|${k}`] || 0;
  const lack = (ds, w, k) => { const n = need(ds, w, k); return n == null || ds < A.today() ? 0 : Math.max(0, n - have(ds, w, k)); };
  const closed = (ds, w, k) => { const i = G.info[ds + '|' + w]; return i.closed || (k === 'n' && !i.night && !i.nightNeed); };
  const hasNeed = () => G.days.some(ds => G.kinds.some(([w, k]) => need(ds, w, k) != null));      // 기본 인원이나 올려 둔 빈자리가 하나라도 있는지
  const totalPut = () => Object.values(G.cnt).reduce((a, b) => a + b, 0);
  const totalLack = () => G.days.reduce((a, ds) => a + G.kinds.reduce((b, [w, k]) => b + lack(ds, w, k), 0), 0);

  // ── 저장 줄 ── 표(팀과 달)마다 하나. 바꾼 칸을 모아 0.4초 뒤 그 팀, 그 달로 보내요. 실패하면 서버에 있는 것으로 돌려요
  const lines = new Map();   // '팀|달' → {q 보낼 칸, timer, saving 줄이 빌 때까지의 약속, undo [{seq, rows}], seq 이번에 모으는 묶음, day · night 서버에 있는 칸}
  function lineOf(team, ym) { const k = `${team}|${ym}`; if (!lines.has(k)) lines.set(k, { team, ym, q: new Map(), timer: null, saving: null, undo: [], seq: 0, day: {}, night: {} }); return lines.get(k); }
  let drawing = 0, undoing = false;
  const shown = L => G && G.L === L;                                             // 지금 표의 줄인지 (다시 그려서 표가 바뀌어도 줄은 같아요)
  const live = () => !!G && !G.off && !drawing && !undoing && G.team === A.teamId() && G.ym === D.ym;   // 팀이나 달을 옮기는 동안 남아 있는 옛 표는 고칠 수 없어요
  const status = (t, bad) => { const el = document.querySelector('#screen [data-save]'); if (el) { el.textContent = t; el.classList.toggle('red', !!bad); } };
  const key = c => `${c.s}|${c.d}|${c.night ? 'n' + c.night : 'd'}`;
  function push(L, changes) { changes.forEach(c => L.q.set(key(c), c)); status('저장 중'); clearTimeout(L.timer); L.timer = setTimeout(() => flush(L), 400); }
  // 줄이 빌 때까지 기다리는 약속 하나. 보내는 동안 더 칠한 것까지 모두 저장된 뒤에 끝나요
  function flush(L = G && G.L) {
    if (!L) return Promise.resolve(true);
    clearTimeout(L.timer);
    if (!L.saving && L.q.size) L.saving = drain(L).finally(() => { L.saving = null; });
    return L.saving || Promise.resolve(true);
  }
  const flushAll = () => Promise.all([...lines.values()].map(L => flush(L)));
  const send = (L, rows) => A.api.rpc('admin_set_assignments', { p_admin_id: me().id, p_team: L.team, p_rows: rows });
  async function drain(L) {
    let ok = true;
    do {
      while (ok && L.q.size) {
        const rows = [...L.q.values()], my = L.seq++, g = shown(L) ? G : null, now = g && { day: { ...g.day }, night: { ...g.night } }; L.q = new Map();
        const r = await send(L, rows); ok = r !== false;
        if (ok) { settle(L, my, r); if (now) Object.assign(L, now); }
      }
      if (!ok) { L.q = new Map(); L.undo = L.undo.filter(u => u.rows); }         // 모두 되거나 모두 안 돼요. 뒤에 쌓인 것도 옛 표를 보고 고른 것이라 버려요
    } while (await reread(L, ok) && ok && L.q.size);
    if (shown(L) && !G.off) status(ok ? '저장됨' : '저장하지 못했어요', !ok);
    return ok;
  }
  // 저장한 뒤 그 달을 다시 읽어 표에 옮겨요. 읽지 못하면 앞 표를 두고 고치지 못하게 막아요. 그 사이 더 칠했으면 그것부터 보내요
  async function reread(L, ok) {
    const ds = A.unit.days(L.ym); A.store.invalidate(ds[0], ds[ds.length - 1]); const got = await A.store.ensure(ds[0], ds[ds.length - 1]);
    if (!shown(L) || (ok && L.q.size)) return true;
    if (!ok) L.q = new Map();
    if (got && L.team === A.teamId()) read(G); else { if (!ok) { G.day = { ...L.day }; G.night = { ...L.night }; count(G); } if (!got) G.off = true; }
    paintAll(); return true;
  }
  // 되돌리기: 서버가 돌려준 줄을 그대로 다시 보내요. 시간 · 대타 글까지 앞과 같아져요. 저장이 끝나기 전에 되돌리면 저장부터 끝내요
  function settle(L, my, r) { const l = L.undo.filter(u => u.seq === my), rows = r.undo || []; if (l.length) { L.undo = L.undo.filter(u => u.seq !== my || (u === l[0] && rows.length)); l[0].rows = rows; }   // 저장 전에 잇달아 끈 것은 한 번에 되돌려요
    if (A.features && A.features.v2db) (r.apps || []).forEach(id => A.api.notify({ event: 'application_decided', app_id: Number(id) })); }
  // 바꾸기: [{s, d, w}] 또는 [{s, d, night, on}]
  function apply(changes) {
    if (!live()) { if (G && G.off) A.toast('다시 불러와 주세요', true); return 0; }
    const real = [];
    changes.forEach(c => { const k = c.s + '|' + c.d;
      if (c.night) { const was = G.night[k] || null; if (c.on ? was === c.night : was !== c.night) return; if (c.on && was) real.push({ s: c.s, d: c.d, night: was, on: false }); real.push(c); if (c.on) G.night[k] = c.night; else delete G.night[k]; }
      else { const was = (G.day[k] || [])[0] || null; if (was === (c.w || null) && (G.day[k] || []).length < 2) return; real.push(c); if (c.w) G.day[k] = [c.w]; else delete G.day[k]; } });
    if (!real.length) return 0;
    D.unsay(); G.L.undo.push({ seq: G.L.seq, rows: null });
    count(G); push(G.L, real); paintAll(real); return real.length;
  }
  async function undo() {
    if (!live() || !G.L.undo.length) return; const L = G.L; undoing = true; D.unsay(); status('저장 중');
    try {
      if (!await flush(L)) return;                                               // 방금 칠한 것이 저장되지 않아 이미 돌아갔어요
      const u = L.undo.pop(); if (!u || !u.rows) return;
      const ok = await send(L, u.rows) !== false; await reread(L, ok);
      if (shown(L) && !G.off) status(ok ? '되돌렸어요' : '되돌리지 못했어요', !ok);
    } finally { undoing = false; paintHead(); const b = document.querySelector('#screen [data-undo]'); if (b) b.disabled = !G || !G.L.undo.length; }
  }
  // 지금 달을 처음부터 다시 읽어요 (희망까지). 채우기와 가져오기는 이것으로 셈해요. 읽지 못하면 false
  async function renew() {
    if (!G) return false; const L = G.L; await flush(L); if (!shown(L)) return false;
    drawing++; status('불러오는 중');
    try { const ds = A.unit.days(L.ym); A.store.invalidate(ds[0], ds[ds.length - 1]); D.forget(); const g = await load(L.ym); if (!shown(L) || L.team !== A.teamId() || L.ym !== D.ym) return false; if (g) G = g; else G.off = true; } finally { drawing--; }
    status(''); paintAll(); return !G.off;
  }

  // ── 희망대로 채우기 ── 기본 인원까지만, 적게 들어간 사람부터. 야간을 먼저 채우고, 같은 날 주간과 야간을 겹쳐 넣지 않고, 연달아 엿새를 넘기지 않아요
  function autoFill() {
    // 주 단위면 표의 앞뒤 엿새도 이어진 근무로 세요
    const near = {}; if (A.unit.isP(G.ym)) for (let i = 1; i < 7; i++) [D.addDays(G.days[0], -i), D.addDays(G.days[G.days.length - 1], i)].forEach(ds => G.wps.forEach(w => { const x = A.store.day(ds, w); [...x.shifts, ...(x.night ? x.night.members : [])].forEach(s => { if (s.staffId != null) near[s.staffId + '|' + ds] = [w]; }); }));
    const out = [], day = { ...near, ...G.day }, night = { ...G.night }, load = Object.fromEntries(G.people.map(p => [p.id, (G.load[p.id] ? G.load[p.id].d.size : 0)]));
    const run = (id, ds) => { let n = 0; for (const s of [-1, 1]) for (let i = 1; i < 7; i++) { const x = D.addDays(ds, s * i); if (day[id + '|' + x] || night[id + '|' + x]) n++; else break; } return n; };
    G.days.filter(ds => ds >= A.today()).forEach(ds => {
      const place = (w, k, test) => { let n = lack(ds, w, k) - out.filter(c => c.d === ds && (k === 'n' ? c.night === w : c.w === w)).length; if (n <= 0) return;
        G.people.filter(p => test(p.id) && !night[p.id + '|' + ds] && !day[p.id + '|' + ds] && !G.busy.has(p.id + '|' + ds) && run(p.id, ds) < 6).sort((a, b) => load[a.id] - load[b.id] || coll.compare(a.name, b.name)).slice(0, n)
          .forEach(p => { if (k === 'n') { night[p.id + '|' + ds] = w; out.push({ s: p.id, d: ds, night: w, on: true }); } else { day[p.id + '|' + ds] = [w]; out.push({ s: p.id, d: ds, w }); } load[p.id]++; }); };
      [...G.kinds].sort((a, b) => b[1].localeCompare(a[1])).forEach(([w, k]) => place(w, k, id => k === 'n' ? G.npref[`${id}|${ds}|${w}`] === '가능' : G.pref[id + '|' + ds] === w));
      G.kinds.filter(x => x[1] === 'd').forEach(([w, k]) => place(w, k, id => G.pref[id + '|' + ds] === '상관없음'));
    });
    return out;
  }
  async function askAuto() {
    if (!live() || !await renew()) return;
    if (!hasNeed()) { if (await A.confirm({ title: '기본 인원이 없어요', text: '매장에서 요일마다 필요한 인원을 정해 주세요.', ok: '매장으로' })) D.go('stores'); return; }
    const list = autoFill(), before = totalLack(); if (!before) { A.toast('모자란 자리가 없어요'); return; } if (!list.length) { A.toast('희망한 사람 가운데 넣을 사람이 없어요'); return; }
    if (!await A.confirm({ title: `${list.length}자리를 희망대로 채울까요?`, text: `채워도 ${before - list.length}자리가 모자라요.\n이미 넣은 사람은 그대로예요.`, ok: '채우기' })) return;
    await putAll(autoFill, '채웠어요');
  }
  // 묻는 동안 다른 관리자가 넣었을 수 있어서 다시 읽고 다시 셈해요
  async function putAll(make, word) {
    if (!live() || !await renew()) return; const n = apply(make()); if (!n) { A.toast('넣을 자리가 없어요'); return; }
    const L = G.L; if (await flush(L) && shown(L)) D.say(`${n}자리를 ${word}`, undo);
  }
  // ── 지난달 틀 ── 같은 주 · 같은 요일에 들어갔던 사람. 출근 불가로 낸 날과 이미 있는 칸은 빼요
  function fromLast() {
    const pd = A.unit.days(A.unit.shift(G.ym, -1)), per = A.unit.isP(G.ym), back = lastBack();
    const nth = ds => `${Math.floor((+ds.slice(8) - 1) / 7)}|${A.parse(ds).getDay()}`, src = {}; pd.forEach(ds => { src[nth(ds)] = ds; });
    const ids = new Set(G.people.filter(p => !p.off).map(p => p.id)), out = [];
    G.days.filter(ds => ds >= A.today()).forEach(ds => { const from = per ? D.addDays(ds, -back) : src[nth(ds)]; if (!from) return; G.kinds.forEach(([w, k]) => { let n = need(ds, w, k) == null ? 99 : lack(ds, w, k); const i = A.store.day(from, w), l = k === 'n' ? (i.night ? i.night.members : []) : i.shifts;
      l.forEach(x => { const id = Number(x.staffId); if (x.staffId == null || !ids.has(id) || n <= 0 || closed(ds, w, k) || G.pref[id + '|' + ds] === '출근불가능' || G.busy.has(id + '|' + ds)) return; if (k === 'n' ? G.night[id + '|' + ds] : G.day[id + '|' + ds] || out.some(c => c.s === id && c.d === ds && c.w)) return; out.push(k === 'n' ? { s: id, d: ds, night: w, on: true } : { s: id, d: ds, w }); n--; }); }); });
    return out;
  }
  // 기간이면 앞 기간의 같은 자리까지 며칠 (2주면 14일)
  const lastBack = () => { const pm = A.unit.shift(G.ym, -1); return A.unit.isP(pm) ? Math.ceil(Math.round((A.parse(G.days[0]) - A.parse(pm)) / 864e5) / 7) * 7 : 14; };
  async function askLast() {
    if (!live()) return; const pm = A.unit.shift(G.ym, -1), pd = A.unit.isP(G.ym) ? [D.addDays(G.days[0], -lastBack()), D.addDays(G.days[0], -1)] : A.unit.days(pm); if (!await A.store.ensure(pd[0], pd[pd.length - 1]) || !await renew()) return;
    const out = fromLast();
    if (!out.length) { A.toast('가져올 근무가 없어요'); return; }
    if (!await A.confirm({ title: `${A.unit.name(pm)}에서 ${out.length}자리를 가져올까요?`, text: '같은 주, 같은 요일에 들어간 사람을 넣어요.\n출근 불가로 낸 날은 빼요.', ok: '가져오기' })) return;
    await putAll(fromLast, '가져왔어요');
  }

  // ── 단계 줄 ── 희망 → 짜기 → 공개. 누르면 그 단계에서 할 일
  function stages() {
    const m = A.unit.name(G.ym), st = G.st, sent = G.ask.done.length, lk = totalLack(), started = Object.keys(G.day).length > 0;
    const now = st.submit_open ? 0 : st.published ? 3 : sent || started ? 1 : 0;
    const ok = i => (i < now && !(i === 1 && lk)) || (i === 2 && st.published), step = (i, k, t, v, bad) => `<button class="ad-step${ok(i) ? ' done' : i === now ? ' now' : ''}" data-step="${k}"><i>${ok(i) ? I.check : i + 1}</i><span>${t}</span>${v ? `<em class="${bad ? 'red' : ''}">${v}</em>` : ''}</button>`;
    const main = st.submit_open ? ['close', '희망 마감'] : !st.published ? (sent || started ? ['publish', A.unit.isP(G.ym) ? '공개하기' : `${m} 공개`] : A.unit.isP(G.ym) || !A.unit.list().length || G.days.length > 27 ? ['open', '희망 받기'] : null) : null;
    return `<div class="ad-steps">${step(0, 'hope', '희망', `${sent}/${G.ask.all.length}${st.submit_open && G.until ? ` ${D.ddayText(G.until)}` : ''}`)}${step(1, 'make', '짜기', lk ? `모자람 ${lk}` : !started ? '' : hasNeed() ? '다 찼어요' : `${totalPut()}자리`, lk && now > 0)}${step(2, 'pub', '공개', st.published ? '' : '공개 전')}</div>${main ? `<button class="btn primary" data-main="${main[0]}">${main[1]}</button>` : ''}`;
  }
  const lackText = () => { const n = totalLack(); return n ? `모자란 자리가 ${n}개 있어요.\n` : ''; };
  function openStep(k) {
    const m = A.unit.name(G.ym), st = G.st, az = (a, b) => coll.compare(a.name, b.name), miss = G.ask.missing.slice().sort(az), done = G.ask.done.slice().sort(az), stage = what => async c => { c(); if (!await flush()) return; await X.setStage(null, G.ym, what, lackText()); D.forget(); };
    if (k === 'make') { summaryPane(); return; }
    if (k === 'pub') { A.sheet({ title: `${m} 근무표`, html: `<p class="ad-vh"><b>${st.published ? '공개됨' : '공개 전'}</b></p>`, actions: st.published ? [{ label: '비공개로 돌리기', onClick: stage('unpublish') }] : [{ label: '공개하기', kind: 'primary', onClick: stage('publish') }] }); return; }
    const names = (l, press) => `<p class="ad-names">${l.map(p => press ? `<button data-p="${p.id}">${A.nm(p.name)}</button>` : `<span>${A.nm(p.name)}</span>`).join('')}</p>`;
    A.sheet({ title: `${m} 희망`, html: `<p class="ad-vh"><b>${done.length}/${G.ask.all.length}명 제출</b><span>${st.submit_open ? '받는 중' : done.length ? '마감' : '받기 전'}</span></p>
      ${D.has.until && st.submit_open ? `<label class="fld-l">마감일<input class="fld" type="date" data-until value="${G.until || ''}" min="${A.today()}"></label>` : ''}
      ${miss.length && (st.submit_open || !st.published) ? `<h3 class="ad-gh">미제출 <span>${miss.length}</span></h3>${names(miss)}` : ''}${st.submit_open || !st.published ? D.restBox(G.ask) : ''}
      ${done.length ? `<h3 class="ad-gh">제출 <span>${done.length}</span></h3>${names(done, true)}` : ''}`,
      actions: [...(st.submit_open && A.features && A.features.v2db && miss.length ? [{ label: '미제출에 알림', onClick: async c => { const n = await X.remind(G.ym, A.teamId()); if (n === false) return; c(); A.toast(`${typeof n === 'number' ? n : miss.length}명에게 알림을 보냈어요`); } }] : []),
        st.submit_open ? { label: '마감하기', kind: 'primary', onClick: stage('close') } : { label: done.length ? '다시 받기' : '희망 받기', kind: 'primary', onClick: stage('open') }],
      onOpen: (el, close) => { D.bindRest(el, G.ask, G.team, close); el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { close(); A.adminTools.open('person:' + b.dataset.p, G.ym); }); const u = el.querySelector('[data-until]'); if (u) u.onchange = async () => { const per = A.unit.isP(G.ym); if (await (per ? A.api.rpc('admin_set_period', { p_admin_id: me().id, p_team: A.teamId(), p_starts: G.ym, p_set: { until: u.value || null } }) : A.api.rpc('admin_set_submit_until', { p_admin_id: me().id, p_team: A.teamId(), p_ym: G.ym, p_date: u.value || null })) === false) return; if (per) { await A.store.loadStatus(); u.value = A.store.status(G.ym).until || ''; } G.until = u.value || null; paintHead(); A.toast('마감일을 저장했어요'); }; } });
  }

  // ── 붓 ── 색 설명을 겸해요
  const brushes = () => [['hope', '희망대로', ''], ...G.kinds.map(([w, k]) => [`${w}|${k}`, k === 'n' ? (G.wps.length === 1 ? '야간' : `${w} 야간`) : G.wps.length === 1 && A.hasNight(w) ? '주간' : w, k === 'n' ? MOON : letter(w)]), ['off', '빼기', '']];
  const brushBar = () => `<div class="ad-brs" role="radiogroup" aria-label="붓">${brushes().map(([k, t, l], i) => { const [w, kk] = k.split('|'); return `<button role="radio" aria-checked="${brush === k}" class="ad-br${brush === k ? ' on' : ''}" data-br="${esc(k)}" title="${i + 1}">${l ? `<i class="${kk === 'n' ? 'cn' : 'cd'}"${kk === 'n' ? '' : ` style="background:${A.THEMES[w].c};color:${A.THEMES[w].on || '#fff'}"`}>${l}</i>` : ''}${esc(t)}</button>`; }).join('')}</div>`;

  // ── 표 ──
  // 같은 날 두 매장인 칸. 방금 칠해서 한 매장이 된 칸은 저장되기 전에도 빼요. 다른 팀 매장과 겹친 것은 그대로예요
  const twoAt = k => { const l = G.two.get(k), d = G.day[k]; return l && d && (new Set(d).size > 1 || l.some(p => A.teamsLive && p.team !== G.team)) ? l : null; };
  const cellHtml = (id, ds) => {
    const k = id + '|' + ds, d = G.day[k], n = G.night[k]; if (ds < A.today() && !d && !n) return '';   // 지난 날은 근무만. 희망은 칸을 누르면 제목에
    const p = G.pref[k], np = G.kinds.some(([w, kk]) => kk === 'n' && G.npref[`${k}|${w}`] === '가능');
    const T = w => A.THEMES[w];
    if (!d && !n && np && !G.busy.has(k) && (!p || p === '출근불가능')) return `<i class="cnw">${MOON}</i>`;   // 야간만 된다고 한 날
    const dot = np && !n && !d && ds >= A.today() ? `<u>${MOON}</u>` : '';
    const tw = (d && new Set(d).size > 1 ? ' w2' : '') + (twoAt(k) ? ' tw' : '');
    if (d && n) return `<b class="cd half${tw}" style="background:${T(d[0]).c};color:${T(d[0]).on || '#fff'}">${[...new Set(d)].map(letter).join('')}</b><b class="cn half">${MOON}</b>`;
    if (d) return `<b class="cd${tw}" style="background:${T(d[0]).c};color:${T(d[0]).on || '#fff'}">${[...new Set(d)].map(letter).join('')}</b>${dot}`;
    if (n) return `<b class="cn">${MOON}</b>`;
    if (G.busy.has(k)) return '<i class="cb">다</i>';
    if (!p) return dot;
    if (p === '출근불가능') return `<i class="cx">×</i>${dot}`;
    if (p === '상관없음') return `<i class="ca">${O}</i>${dot}`;
    return `<i class="ch" style="background:${T(p) ? T(p).cs : '#f4f2f5'};color:${T(p) ? T(p).ci : '#17151a'}">${wish(p)}</i>${dot}`;
  };
  const cellLabel = (id, ds) => { const k = id + '|' + ds, d = G.day[k], n = G.night[k]; return [...(d || []), n ? n + ' 야간' : '', twoAt(k) ? '같은 날 두 매장' : ''].filter(Boolean).join(', ') || (ds < A.today() ? '근무 없음' : G.pref[k] ? '희망 ' + G.pref[k] : '희망 없음'); };
  const showing = p => !p.off || !!G.load[p.id];
  function rowsNow() {
    let l = G.rows.filter(p => find ? A.nameHit(p.name, find) : showing(p));
    if (only === 'sent') l = l.filter(p => G.sent.has(p.id)); if (only === 'in') l = l.filter(p => G.load[p.id]);
    if (only.startsWith('w:')) { const w = only.slice(2); l = l.filter(p => (G.load[p.id] && G.load[p.id].by[w]) || G.days.some(ds => G.pref[p.id + '|' + ds] === w)); }
    const n = p => G.load[p.id] ? G.load[p.id].d.size : 0, nn = p => G.load[p.id] ? G.load[p.id].n : 0;
    if (sort === 'few') l.sort((a, b) => n(a) - n(b) || coll.compare(a.name, b.name)); if (sort === 'many') l.sort((a, b) => n(b) - n(a) || coll.compare(a.name, b.name)); if (sort === 'night') l.sort((a, b) => nn(b) - nn(a) || coll.compare(a.name, b.name));
    const sd = selDay(); if (sd && sort === 'day') { const r = p => { const k = p.id + '|' + sd; return G.day[k] || G.night[k] ? 0 : G.pref[k] === '상관없음' ? 2 : !G.pref[k] ? 3 : G.pref[k] === '출근불가능' ? 4 : 1; }; l.sort((a, b) => r(a) - r(b) || n(a) - n(b) || coll.compare(a.name, b.name)); }
    return l;
  }
  const selDay = () => (D.sel || '').startsWith('day|') ? D.sel.slice(4) : null, selWho = () => (D.sel || '').startsWith('who|') ? +D.sel.slice(4) : null;
  const needCell = (ds, w, k) => { if (closed(ds, w, k)) return `<td class="nx${cls(ds)}"></td>`; const n = need(ds, w, k), h = have(ds, w, k), l = lack(ds, w, k); return `<td class="nc${l ? (h || D.dday(ds) < 7 ? ' lack' : ' todo') : ''}" data-ds="${ds}"><span>${l ? `${h}/${n}` : h || (n == null ? '' : 0)}</span></td>`; };
  const SORTS = () => ({ name: '이름순', few: '적은 순', many: '많은 순', night: '야간 많은 순', day: `${selDay() ? md(selDay()) : ''} 희망순` });
  const tot = (k, t) => { const on = k === 'many' ? sort === 'many' || sort === 'few' : sort === k; return `<th class="tot${on ? ' on' : ''}" aria-sort="${on ? (sort === 'few' ? 'ascending' : 'descending') : 'none'}"><button data-tot="${k}" title="${k === 'many' ? '근무일' : '야간'} 순서로">${t}</button></th>`; };
  function headHtml() {
    const t = A.today(), sd = selDay(), ev = ds => G.wps.some(w => G.info[ds + '|' + w].event);
    return `<tr class="hd"><th class="nm">${D.wide() ? `<input type="search" data-gq placeholder="이름 찾기" aria-label="이름, 초성으로 찾기" autocomplete="off" value="${esc(find)}">` : `<button data-sortm>${SORTS()[sort]}${I.down}</button>`}</th>${G.days.map(ds => `<th class="${(cls(ds) + (ds === t ? ' today' : '') + (ds === sd ? ' sel' : '') + (ds < t ? ' past' : '')).trim()}"><button data-day="${ds}" aria-label="${A.fmt(ds)}"><b>${A.unit.isP(G.ym) && +ds.slice(8) === 1 ? md(ds) : +ds.slice(8)}</b><small>${A.DAYS[A.parse(ds).getDay()]}</small>${ev(ds) ? '<u></u>' : ''}</button></th>`).join('')}${tot('many', '일')}${tot('night', '야')}</tr>
      ${G.kinds.map(([w, k], i) => `<tr class="nd${i === G.kinds.length - 1 ? ' last' : ''}"><th class="nm"><button class="ad-kn" data-kf="${esc(w)}" aria-pressed="${only === 'w:' + w}"${G.wps.length > 1 ? '' : ' disabled'}><i class="${k === 'n' ? 'cn' : 'cd'}"${k === 'n' ? '' : ` style="background:${A.THEMES[w].c}"`}></i>${esc(D.kindName(w, k))}</button></th>${G.days.map(ds => needCell(ds, w, k)).join('')}<td class="tot">${G.days.reduce((a, ds) => a + lack(ds, w, k), 0) || ''}</td><td class="tot"></td></tr>`).join('')}`;
  }
  const rowHtml = p => { const l = G.load[p.id], miss = G.ask.miss || (G.ask.miss = new Set(G.ask.missing.map(x => Number(x.id)))); return `<tr data-s="${p.id}"${selWho() === p.id ? ' class="sel"' : ''}><th class="nm" scope="row"><button data-who="${p.id}">${A.nm(p.name)}${p.gone ? `<small>${p.gone}</small>` : miss.has(p.id) && !G.st.published ? '<small>미제출</small>' : ''}</button></th>${G.days.map(ds => `<td class="c${ds < A.today() ? ' past' : ''}"${p.gone ? '' : ` tabindex="-1" data-c="${p.id}|${ds}"`}>${cellHtml(p.id, ds)}</td>`).join('')}<td class="tot">${l ? l.d.size : ''}</td><td class="tot">${l && l.n ? l.n : ''}</td></tr>`; };
  const keyBar = () => { const w = G.wps[0], T = A.THEMES[w], one = G.wps.length === 1, it = (c, m, t, st = '') => `<span><i class="${c}"${st ? ` style="${st}"` : ''}>${m}</i>${t}</span>`;
    return `<div class="ad-key">${one ? it('', I.check, '근무', `background:${T.c};color:${T.on || '#fff'}`) + it('', O, '희망', `background:${T.cs};color:${T.ci}`) : it('', esc(short(w)), '근무', `background:${T.c};color:${T.on || '#fff'}`) + it('', esc(short(w)), '희망', `background:${T.cs};color:${T.ci}`) + it('ca', O, '상관없음')}${G.kinds.some(x => x[1] === 'n') ? it('cn', MOON, '야간') + it('cnw', MOON, '야간 가능') : ''}${it('cx', '×', '출근 불가')}${G.busy.size ? it('cb', '다', '다른 근무') : ''}${G.two.size ? it('tw', '', '같은 날 두 매장') : ''}</div>`; };
  const gridHtml = () => { const l = rowsNow(); return `<div class="ad-gw" data-keep="grid"><table class="ad-g${G.rows.filter(showing).length < 17 ? ' roomy' : ''}" style="--d:${G.days.length}"><thead>${headHtml()}</thead><tbody>${l.map(rowHtml).join('')}</tbody></table>${l.length ? '' : '<p class="tl-none">해당하는 사람이 없어요</p>'}</div>${keyBar()}`; };
  const root = () => document.querySelector('#screen .ad-sched');
  function paintHead() { const r = root(); if (!r) return; const s = r.querySelector('.ad-stw'); if (s) { s.innerHTML = stages(); bindStages(r); } }
  // 다시 그려도 보던 칸과 초점이 그대로. 표에서 Tab 으로 들어가는 칸은 늘 하나 (cur 마지막에 있던 칸)
  let cur = null; const KEYS = ['data-c', 'data-who', 'data-day', 'data-tot', 'data-kf', 'data-gq', 'data-sortm'];
  function redraw(t, fn) {
    const a = document.activeElement, k = t.contains(a) && KEYS.find(x => a.hasAttribute(x)), v = k && a.getAttribute(k), at = k === 'data-gq' ? a.selectionStart : null;
    fn(); tabStop(t); if (!k || a.isConnected) return;
    const n = t.querySelector(v ? `[${k}="${CSS.escape(v)}"]` : `[${k}]`); if (n) { n.focus({ preventScroll: true }); if (at != null) n.setSelectionRange(at, at); }
  }
  function tabStop(t) { t.querySelectorAll('td[tabindex="0"]').forEach(x => { x.tabIndex = -1; }); const c = (cur && t.querySelector(`td[data-c="${cur}"]`)) || t.querySelector('td[data-c]'); if (c) c.tabIndex = 0; }
  function paintOff(r) { const o = r.querySelector('[data-off]'); if (!o) return; o.hidden = !G.off; if (G.off) status(''); }
  function paintAll(changes) {
    const r = root(); if (!r || !G) return; paintHead(); paintOff(r);
    if (view === 'grid') {
      const t = r.querySelector('.ad-g'); if (!t) return;
      if (changes) { new Set(changes.map(c => c.s + '|' + c.d)).forEach(k => { const td = t.querySelector(`[data-c="${k}"]`); if (td) td.innerHTML = cellHtml(...k.split('|')); }); new Set(changes.map(c => c.s)).forEach(s => { const tr = t.querySelector(`tr[data-s="${s}"]`), l = G.load[s]; if (tr) { const x = tr.querySelectorAll('.tot'); x[0].textContent = l ? l.d.size : ''; x[1].textContent = l && l.n ? l.n : ''; } }); }
      redraw(t, () => { if (!changes) t.tBodies[0].innerHTML = rowsNow().map(rowHtml).join(''); t.tHead.innerHTML = headHtml(); bindHead(t); });
    } else drawView(r);
    const u = r.querySelector('[data-undo]'); if (u) u.disabled = !G.L.undo.length;
    D.repane(); if (!D.pane() && D.sideEmpty) { const s = document.querySelector('#screen .ad-side'); if (s) D.sideEmpty(s); }
  }
  // 한 칸에 붓을 대면 무엇이 되는지. null 이면 바꿀 것이 없어요
  function stroke(id, ds, mode, drag) {
    const k = id + '|' + ds, d = (G.day[k] || [])[0], n = G.night[k];
    if (mode === 'erase') { const o = []; const [w, kk] = brush.split('|'); if (n && (brush === 'hope' || brush === 'off' || kk === 'n')) o.push({ s: id, d: ds, night: n, on: false }); if (d && (brush === 'hope' || brush === 'off' || kk === 'd')) o.push({ s: id, d: ds, w: null }); return o; }
    if (brush === 'hope') { if (d || n) return []; const p = G.pref[k]; if (G.wps.includes(p)) return closed(ds, p, 'd') ? [] : [{ s: id, d: ds, w: p }];
      if (p === '상관없음') { const w = G.wps.filter(x => !closed(ds, x, 'd')).sort((a, b) => lack(ds, b, 'd') - lack(ds, a, 'd') || have(ds, a, 'd') - have(ds, b, 'd'))[0]; return w ? [{ s: id, d: ds, w }] : []; }
      const nw = G.kinds.find(([w, kk]) => kk === 'n' && G.npref[`${k}|${w}`] === '가능'); return nw && !p ? [{ s: id, d: ds, night: nw[0], on: true }] : null; }
    const [w, kk] = brush.split('|'); if (closed(ds, w, kk)) return drag ? [] : null; if (drag && G.pref[k] === '출근불가능') return [];
    return kk === 'n' ? (n === w ? [] : [{ s: id, d: ds, night: w, on: true }]) : d === w ? [] : [{ s: id, d: ds, w }];
  }
  function bindGrid(r) {
    const t = r.querySelector('.ad-g'); if (!t) return; bindHead(t);
    let drag = null, finger = false;                                            // finger: 손가락으로 눌렀는지. iOS 18.2 전에는 click 에 pointerType 이 없어서 누를 때 적어 둬요
    const tdAt = e => { const x = document.elementFromPoint(e.clientX, e.clientY); return x && x.closest && x.closest('td[data-c]'); };
    const hit = (td, dr) => { if (!td || drag.seen.has(td)) return; drag.seen.add(td); const [s, ds] = td.dataset.c.split('|'), ch = stroke(+s, ds, drag.mode, dr); if (ch && ch.length) { drag.ch.push(...ch); td.classList.add('hit'); } return ch; };
    t.addEventListener('pointerdown', e => {
      finger = e.pointerType !== 'mouse'; const td = e.target.closest('td[data-c]'); if (!td || e.button !== 0) return;
      if (e.pointerType !== 'mouse') { drag = { touch: true, td, x: e.clientX, y: e.clientY }; return; }
      e.preventDefault(); const k = td.dataset.c, on = G.day[k] || G.night[k], [w, kk] = brush.split('|');
      const mode = brush === 'off' || (brush === 'hope' ? on : kk === 'n' ? G.night[k] === w : (G.day[k] || [])[0] === w) ? 'erase' : 'put';
      drag = { mode, seen: new Set(), ch: [], td, moved: false }; drag.first = hit(td, false); t.setPointerCapture(e.pointerId);
    });
    t.addEventListener('pointermove', e => { if (!drag || drag.touch) { if (e.pointerType === 'mouse') cross(t, e.target.closest('td[data-c]')); return; } const td = tdAt(e); if (td && td !== drag.td) { drag.moved = true; if (drag.first === null) drag.first = []; } if (td) hit(td, true); });
    const end = e => { const x = drag; drag = null; if (!x) return; if (x.touch) return; t.querySelectorAll('.hit').forEach(y => y.classList.remove('hit')); if (x.ch.length) apply(x.ch); else if (!x.moved && x.first === null) cellMenu(x.td); };
    t.addEventListener('pointerup', end); t.addEventListener('pointercancel', end);
    t.addEventListener('contextmenu', e => { const td = e.target.closest('td[data-c]'); if (td) { e.preventDefault(); cellMenu(td); } });
    t.addEventListener('click', e => { const tc = e.target.closest('td[data-c]'); if (tc && finger) { cellMenu(tc); return; } const w = e.target.closest('[data-who]'); if (w) whoPane(+w.dataset.who); const nc = e.target.closest('.nc[data-ds]'); if (nc) dayPane(nc.dataset.ds); });
    t.addEventListener('mouseleave', () => cross(t, null));
    // 글쇠: 화살표로 옮기고, Enter 는 고르기, Space 는 붓
    tabStop(t); t.addEventListener('focusin', e => { const td = e.target.closest('td[data-c]'); if (td && td.dataset.c !== cur) { cur = td.dataset.c; tabStop(t); } });
    t.addEventListener('keydown', e => { const td = e.target.closest('td[data-c]'); if (!td) return; const tr = td.parentNode, i = td.cellIndex, to = { ArrowLeft: td.previousElementSibling, ArrowRight: td.nextElementSibling, ArrowUp: tr.previousElementSibling && tr.previousElementSibling.cells[i], ArrowDown: tr.nextElementSibling && tr.nextElementSibling.cells[i] }[e.key];
      if (to && to.dataset.c) { e.preventDefault(); to.focus(); cross(t, to); } else if (e.key === 'Enter') { e.preventDefault(); cellMenu(td); } else if (e.key === ' ') { e.preventDefault(); const [s, ds] = td.dataset.c.split('|'), on = G.day[td.dataset.c] || G.night[td.dataset.c], ch = stroke(+s, ds, on ? 'erase' : 'put', false); if (ch && ch.length) apply(ch); else if (ch === null) cellMenu(td); }
      else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); const [s, ds] = td.dataset.c.split('|'), b0 = brush; brush = 'off'; const ch = stroke(+s, ds, 'erase', false); brush = b0; if (ch.length) apply(ch); } });
  }
  let crossAt = null;
  function cross(t, td) { if (td === crossAt) return; crossAt = td; t.querySelectorAll('.xh').forEach(x => x.classList.remove('xh')); if (!td) return; const i = td.cellIndex; [...t.tHead.rows].forEach(r => r.cells[i] && r.cells[i].classList.add('xh')); td.parentNode.cells[0].classList.add('xh'); }
  function bindHead(t) {
    t.tHead.querySelectorAll('[data-day]').forEach(b => b.onclick = () => dayPane(b.dataset.day));
    t.tHead.querySelectorAll('[data-tot]').forEach(b => b.onclick = () => { const k = b.dataset.tot; sort = k === 'many' ? (sort === 'many' ? 'few' : sort === 'few' ? 'name' : 'many') : sort === k ? 'name' : k; paintAll(); });
    t.tHead.querySelectorAll('[data-kf]').forEach(b => b.onclick = () => { const k = 'w:' + b.dataset.kf; only = only === k ? 'all' : k; paintAll(); });
    const g = t.tHead.querySelector('[data-gq]'); if (g) g.oninput = () => { find = g.value.trim(); const at = g.selectionStart; t.tBodies[0].innerHTML = rowsNow().map(rowHtml).join(''); tabStop(t); g.setSelectionRange(at, at); };
    const s = t.tHead.querySelector('[data-sortm]'); if (s) s.onclick = () => popMenu(s, [['name', '이름순'], ['few', '적은 순'], ['many', '많은 순'], ['night', '야간 많은 순'], ...(selDay() ? [['day', `${md(selDay())} 희망순`]] : [])].map(([k, l]) => ({ t: l, on: sort === k, go: () => { sort = k; paintAll(); } })));
  }
  // 작은 메뉴: 누른 자리 옆. 휴대폰은 시트
  function popMenu(at, items, title) {
    const old = document.querySelector('.ad-pop'); if (old) old.remove();
    if (!D.wide()) { A.sheet({ title: title || '고르기', html: `<div class="menu-list">${items.map((x, i) => `<button class="menu-row" data-i="${i}">${x.h || esc(x.t)}${x.on ? I.check : ''}</button>`).join('')}</div>`, onOpen: (el, close) => el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { close(); items[+b.dataset.i].go(); }) }); return; }
    const p = document.createElement('div'); p.className = 'ad-pop'; p.setAttribute('role', 'menu');
    p.innerHTML = `${title ? `<p>${esc(title)}</p>` : ''}${items.map((x, i) => `<button role="menuitem" data-i="${i}">${x.h || esc(x.t)}${x.on ? I.check : ''}</button>`).join('')}`; document.body.appendChild(p);
    const r = at.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight; p.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'; p.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
    const off = e => { const back = p.contains(document.activeElement); if (e && e.type === 'keydown' && e.key !== 'Escape') return; if (e && e.type === 'pointerdown' && p.contains(e.target)) return; p.remove(); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', off, true); if (back && at.isConnected && !(e && e.type === 'pointerdown')) at.focus({ preventScroll: true }); };
    document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', off, true);
    p.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { off(); items[+b.dataset.i].go(); }); const f = p.querySelector('button'); if (f) f.focus({ preventScroll: true });
  }
  function cellMenu(td) {
    const [s, ds] = td.dataset.c.split('|'), id = +s, k = td.dataset.c, p = G.people.find(x => x.id === id), two = twoAt(k), dbl = [...new Set(G.day[k] || [])];
    const items = G.kinds.filter(([w, kk]) => !closed(ds, w, kk) && !(kk === 'd' && dbl.length > 1 && dbl.includes(w))).map(([w, kk]) => { const on = kk === 'n' ? G.night[k] === w : dbl.includes(w), l = lack(ds, w, kk); return { on, h: `<span class="ad-kn"><i class="${kk === 'n' ? 'cn' : 'cd'}"${kk === 'n' ? '' : ` style="background:${A.THEMES[w].c}"`}></i>${esc(D.kindName(w, kk))}</span>${l ? `<em class="red">${l}자리</em>` : ''}`, go: () => apply([kk === 'n' ? { s: id, d: ds, night: w, on: !on } : { s: id, d: ds, w: on ? null : w }]) }; });
    if (!items.length && !two) { A.toast('쉬는 날이에요'); return; }
    if (two) items.unshift(...(dbl.length > 1 ? dbl.map(w => ({ t: `${w}만 남기기`, go: () => apply([{ s: id, d: ds, w }]) })) : []), { t: '시간 나눠 적기', go: async () => { await flush(); if (await A.twice.divide(ds, id, p.name)) { await renew(); A.toast('시간을 적었어요'); } } });
    if (G.day[k] || G.night[k]) items.push({ t: '빼기', go: () => apply([...(G.night[k] ? [{ s: id, d: ds, night: G.night[k], on: false }] : []), ...(G.day[k] ? [{ s: id, d: ds, w: null }] : [])]) });
    popMenu(td, items, `${p.name}님 ${A.fmtShort(ds)}${G.pref[k] ? `, ${G.pref[k]}` : ''}`);
  }

  // ── 오른쪽: 날짜 ──
  function dayPane(ds) {
    D.sel = 'day|' + ds;
    D.panel('day|' + ds, A.fmt(ds), box => {
      const kindSec = ([w, k]) => {
        const i = G.info[ds + '|' + w], isN = k === 'n'; if (i.closed && isN) return ''; if (closed(ds, w, k) && isN) return '';
        const inn = isN ? G.rows.filter(p => G.night[p.id + '|' + ds] === w) : G.rows.filter(p => (G.day[p.id + '|' + ds] || []).includes(w));
        const guests = (isN ? (i.night ? i.night.members : []) : i.shifts).filter(x => x.staffId == null && !x.short), n = need(ds, w, k), h = have(ds, w, k), l = lack(ds, w, k), apps = isN ? [] : i.slots.flatMap(s => s.applicants || []);
        const free = p => !G.day[p.id + '|' + ds] && !G.busy.has(p.id + '|' + ds), byLoad = (a, b) => ((G.load[a.id] || { d: [] }).d.size || 0) - ((G.load[b.id] || { d: [] }).d.size || 0) || coll.compare(a.name, b.name);
        const want = isN ? G.people.filter(p => G.npref[`${p.id}|${ds}|${w}`] === '가능' && !G.night[p.id + '|' + ds]).sort(byLoad) : G.people.filter(p => G.pref[p.id + '|' + ds] === w && free(p)).sort(byLoad), any = isN ? [] : G.people.filter(p => G.pref[p.id + '|' + ds] === '상관없음' && free(p)).sort(byLoad);
        const chip = (p, on) => p.gone ? `<span class="ad-chip in ro">${A.nm(p.name)}</span>` : `<button class="ad-chip${on ? ' in' : ''}${on && !isN && twoAt(p.id + '|' + ds) ? ' tw' : ''}" data-tg="${p.id}|${esc(w)}|${k}|${on ? 0 : 1}" aria-label="${esc(p.name)}님 ${on ? '빼기' : '넣기'}">${A.nm(p.name)}${on ? `${!isN && twoAt(p.id + '|' + ds) ? `<small>${esc([...new Set(twoAt(p.id + '|' + ds).map(x => x.wp))].filter(x => x !== w).join(', '))}</small>` : ''}${I.x}` : `<small>${G.load[p.id] ? G.load[p.id].d.size : 0}</small>`}</button>`;
        return `<section class="ad-ds"><div class="ad-dh"><img src="${A.logo(w)}" alt=""><b>${esc(D.kindName(w, k))}</b><span class="${l ? 'red' : ''}">${i.closed ? '휴무' : `${h}${n != null ? `/${n}` : ''}명`}</span>${isN ? '' : `<button class="more" data-daym="${esc(w)}" aria-label="${esc(w)} ${esc(A.fmtShort(ds))} 메뉴">${I.more}</button>`}</div>
          ${i.event && !isN ? `<p class="ad-ev">${esc(i.event)}</p>` : ''}${i.closed ? '' : `<div class="ad-chips">${inn.map(p => chip(p, true)).join('')}${guests.map(g => `<span class="ad-chip g">${A.nm(g.name)}<small>게스트</small></span>`).join('')}</div>
          ${apps.length ? `<button class="ad-applink" data-fill="${esc(w)}|${k}">신청 ${apps.length}명${I.chev}</button>` : ''}
          ${want.length ? `<h4>${isN ? '가능' : '희망'}</h4><div class="ad-chips">${want.map(p => chip(p)).join('')}</div>` : ''}${any.length && (l || !want.length) ? `<h4>상관없음</h4><div class="ad-chips">${any.slice(0, 24).map(p => chip(p)).join('')}</div>` : ''}`}</section>`; };
      box.innerHTML = G.kinds.map(kindSec).join('');
      box.querySelectorAll('[data-tg]').forEach(b => b.onclick = () => { const [id, w, k, on] = b.dataset.tg.split('|'); apply([k === 'n' ? { s: +id, d: ds, night: w, on: on === '1' } : { s: +id, d: ds, w: on === '1' ? w : (G.day[id + '|' + ds] || []).find(x => x !== w) || null }]); });
      box.querySelectorAll('[data-fill]').forEach(b => b.onclick = async () => { await flush(); D.fill(ds, ...b.dataset.fill.split('|')); });
      box.querySelectorAll('[data-daym]').forEach(b => b.onclick = async () => { await flush(); A.dayEdit(ds, b.dataset.daym); });
    });
    markSel();
  }
  // ── 오른쪽: 사람 ── 이번 달 한눈에, 일수 견주기
  function whoPane(id) {
    const p = G.rows.find(x => x.id === id); if (!p) return; D.sel = 'who|' + id;
    D.panel('who|' + id, `${p.name}님`, (box, api) => {
      const l = G.load[id], hopes = G.days.filter(ds => { const c = G.pref[id + '|' + ds]; return c && c !== '출근불가능'; }).length, all = G.rows.filter(x => G.load[x.id]), avg = all.length ? all.reduce((a, x) => a + G.load[x.id].d.size, 0) / all.length : 0, per = A.unit.isP(G.ym), first = per ? 0 : A.parse(G.days[0]).getDay(), W = per ? G.days.slice(0, 7).map(d => A.parse(d).getDay()) : [0, 1, 2, 3, 4, 5, 6];
      const num = (a, b) => `<div><b>${a}</b><span>${b}</span></div>`;
      box.innerHTML = `<div class="ad-nums">${num(l ? l.d.size : 0, '근무일')}${G.kinds.some(x => x[1] === 'n') ? num(l ? l.n : 0, '야간') : ''}${num(hopes, '희망한 날')}${num(avg.toFixed(1), '팀 평균')}</div>
        <div class="ad-mini"><div class="dow">${W.map(i => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${A.DAYS[i]}</span>`).join('')}</div><div class="g">${'<span></span>'.repeat(first)}${G.days.map(ds => `<button${p.gone ? ' disabled' : ''} data-c="${id}|${ds}" class="${ds < A.today() ? 'past' : ''}" aria-label="${A.fmtShort(ds)} ${esc(cellLabel(id, ds))}"><small>${+ds.slice(8)}</small><span class="bx">${cellHtml(id, ds)}</span></button>`).join('')}</div></div>
        ${l ? `<p class="ad-by">${Object.entries(l.by).map(([w, n]) => `<span>${esc(w)} ${n}</span>`).join('')}</p>` : ''}
        ${p.gone ? '' : `<div class="menu-list"><button class="menu-row" data-h>제출 내용${I.chev}</button><button class="menu-row" data-st>직원 정보${I.chev}</button></div>`}`;
      if (p.gone) return;
      box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => cellMenu(b));
      box.querySelector('[data-h]').onclick = () => A.adminTools.open('person:' + id, G.ym);
      box.querySelector('[data-st]').onclick = () => { api.close(); X.openStaff(p.p, A.store.staff()); };
    });
    markSel();
  }
  function markSel() { const r = root(); if (!r) return; const sd = selDay(), sw = selWho(); r.querySelectorAll('.ad-g tbody tr').forEach(t => t.classList.toggle('sel', +t.dataset.s === sw)); r.querySelectorAll('.ad-g .hd th').forEach(t => { const b = t.querySelector('[data-day]'); t.classList.toggle('sel', !!b && b.dataset.day === sd); }); r.querySelectorAll('[data-cd]').forEach(b => b.classList.toggle('sel', b.dataset.cd === sd)); }
  // ── 오른쪽: 아무것도 안 골랐을 때 ── 모자란 날과 적게 들어간 사람
  function summaryBody(box) {
    const days = G.days.map(ds => [ds, G.kinds.map(([w, k]) => [w, k, lack(ds, w, k)]).filter(x => x[2])]).filter(x => x[1].length), few = G.people.filter(p => G.sent.has(p.id)).map(p => [p, G.load[p.id] ? G.load[p.id].d.size : 0]).sort((a, b) => a[1] - b[1] || coll.compare(a[0].name, b[0].name)).slice(0, 6);
    box.innerHTML = `${hasNeed() ? `<h3 class="ad-gh">모자란 날 <span>${days.length}</span></h3>` : '<h3 class="ad-gh">기본 인원 없음</h3><button class="btn" data-need>매장에서 정하기</button>'}${days.map(([ds, l]) => `<button class="lrow ad-sd" data-day="${ds}">${D.dateBox(ds)}<span class="lm">${l.map(([w, k, n]) => `<span class="ad-sl">${esc(D.kindName(w, k))} <b class="red">${n}</b></span>`).join('')}</span></button>`).join('') || (hasNeed() ? '<p class="tl-none">모자란 날이 없어요</p>' : '')}
      ${few.length ? `<h3 class="ad-gh">적게 들어간 사람</h3>${few.map(([p, n]) => `<button class="lrow ad-sp" data-who="${p.id}"><span class="lm"><span class="lt">${A.nm(p.name)}</span></span><b>${n}일</b></button>`).join('')}` : ''}`;
    const nb = box.querySelector('[data-need]'); if (nb) nb.onclick = () => D.go('stores');
    box.querySelectorAll('[data-day]').forEach(b => b.onclick = () => dayPane(b.dataset.day)); box.querySelectorAll('[data-who]').forEach(b => b.onclick = () => whoPane(+b.dataset.who));
  }
  function summaryPane() { if (D.wide()) { const p = D.pane(); if (p) { D.sel = null; const x = document.querySelector('#screen .ad-side [data-px]'); if (x) x.click(); } return; } D.panel('sum', '모자란 날', summaryBody); }

  // ── 달력 (매장마다: 들어간 사람 진하게, 희망한 사람 연하게) ──
  const lackCls = (ds, w, k) => lack(ds, w, k) && (have(ds, w, k) || D.dday(ds) < 7) ? 'red' : '';
  function calHtml() {
    const wide = D.wide(), per = A.unit.isP(G.ym), first = per ? 0 : A.parse(G.days[0]).getDay(), t = A.today(), W = per ? G.days.slice(0, 7).map(d => A.parse(d).getDay()) : [0, 1, 2, 3, 4, 5, 6];
    if (!wide) return `<div class="ad-cal${per ? ' two' : ''}"><div class="dow">${W.map(i => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${A.DAYS[i]}</span>`).join('')}</div><div class="g">${'<span></span>'.repeat(first)}${G.days.map(ds => { const l = G.kinds.reduce((a, [w, k]) => a + lack(ds, w, k), 0), h = G.kinds.reduce((a, [w, k]) => a + have(ds, w, k), 0), off = G.kinds.every(([w, k]) => closed(ds, w, k)); return `<button data-cd="${ds}" class="${(cls(ds) + (ds === t ? ' today' : '') + (ds < t ? ' past' : '') + (l && (h || D.dday(ds) < 7) ? ' lack' : '')).trim()}" aria-label="${A.fmt(ds)} ${off ? '휴무' : l ? `모자람 ${l}` : `${h}명`}"><small>${per && +ds.slice(8) === 1 ? md(ds) : +ds.slice(8)}</small>${off ? '<em>휴무</em>' : l && !h && D.dday(ds) >= 7 ? `<em>0/${l}</em>` : l ? `<b>-${l}</b>` : `<em>${h || ''}</em>`}${per && !off && !h ? `<i>희망 ${G.people.filter(p => { const c = G.pref[p.id + '|' + ds]; return c && c !== '출근불가능'; }).length}</i>` : ''}</button>`; }).join('')}</div></div>`;
    return `<div class="ad-cal big"><div class="dow">${W.map(i => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${A.DAYS[i]}</span>`).join('')}</div><div class="g">${'<span></span>'.repeat(first)}${G.days.map(ds => { const i = G.info[ds + '|' + store], l = lack(ds, store, 'd'), inn = G.rows.filter(p => (G.day[p.id + '|' + ds] || []).includes(store)), w = G.people.filter(p => G.pref[p.id + '|' + ds] === store && !G.day[p.id + '|' + ds]), a = G.people.filter(p => G.pref[p.id + '|' + ds] === '상관없음' && !G.day[p.id + '|' + ds]);
      return `<button data-cd="${ds}" class="${(cls(ds) + (ds === t ? ' today' : '')).trim()}"><span class="t"><small>${+ds.slice(8)}</small>${i.event ? `<u>${esc(i.event)}</u>` : ''}${i.closed ? '<em>휴무</em>' : `<em class="${lackCls(ds, store, 'd')}">${have(ds, store, 'd')}${need(ds, store, 'd') != null ? '/' + need(ds, store, 'd') : ''}</em>`}</span>${i.closed ? '' : `<span class="ci">${inn.map(p => esc(p.name)).join(' ')}</span>${ds < A.today() ? '' : `<span class="cw">${w.map(p => esc(p.name)).join(' ')}</span><span class="ca2">${a.map(p => esc(p.name)).join(' ')}</span>`}`}</button>`; }).join('')}</div></div>`;
  }
  // ── 야간 ── 날짜 한 줄에 매장들. 지우기와 시간은 ⋯ 안에
  let oldOpen = false;
  function nightHtml() {
    const by = {}; G.nq.forEach(n => { if (n.date) (by[n.date] = by[n.date] || []).push(n); });
    G.days.forEach(ds => G.kinds.filter(x => x[1] === 'n').forEach(([w]) => { const i = G.info[ds + '|' + w]; if (i.night && !(by[ds] || []).some(n => n.wp === w)) (by[ds] = by[ds] || []).push({ id: null, date: ds, wp: w, hours: '' }); }));
    const days = Object.keys(by).sort();
    const one = n => { const inn = G.rows.filter(p => G.night[p.id + '|' + n.date] === n.wp), gs = ((G.info[n.date + '|' + n.wp].night || {}).members || []).filter(m => m.staffId == null && !m.short), yes = G.people.filter(p => G.npref[`${p.id}|${n.date}|${n.wp}`] === '가능' && G.night[p.id + '|' + n.date] !== n.wp), l = lackCls(n.date, n.wp, 'n'), nn = need(n.date, n.wp, 'n'), no = G.people.filter(p => G.npref[`${p.id}|${n.date}|${n.wp}`] === '불가능').length;
      return `<div class="ad-no"><div class="ad-nh">${G.wps.length > 1 ? `<img src="${A.logo(n.wp)}" alt=""><b>${esc(n.wp)}</b>` : ''}<span class="${l ? 'red' : ''}">${inn.length + gs.length}${nn != null ? '/' + nn : ''}명</span>${no ? `<small>불가능 ${no}</small>` : ''}${n.id && yes.length && n.date >= A.today() ? `<button class="btn sm hit${inn.length ? '' : ' ink'}" data-nfix="${n.id}">확정</button>` : ''}<button class="more" data-nmore="${n.date}|${esc(n.wp)}|${n.id || ''}" aria-label="${A.fmtShort(n.date)} ${esc(n.wp)} 야간 메뉴">${I.more}</button></div>
        <div class="ad-chips">${inn.map(p => `<span class="ad-chip in ro">${A.nm(p.name)}</span>`).join('')}${gs.map(g => `<span class="ad-chip g">${A.nm(g.name)}<small>게스트</small></span>`).join('')}${n.date >= A.today() || !inn.length ? yes.map(p => `<button class="ad-chip" data-nput="${p.id}|${n.date}|${esc(n.wp)}" aria-label="${esc(p.name)}님 야간에 넣기">${A.nm(p.name)}${I.plus}</button>`).join('') : ''}</div></div>`; };
    const row = ds => `<div class="ad-day${ds < A.today() ? ' past' : ''}">${D.dateBox(ds)}<div class="ad-nos">${by[ds].map(one).join('')}</div></div>`, old = days.filter(ds => ds < A.today()), now = days.filter(ds => ds >= A.today());
    // 지난 야간은 접어요. 지난달처럼 모두 지났으면 그대로 펴요
    return `<div class="ad-nl">${old.length && now.length ? `<details class="ad-rest ad-old"${oldOpen ? ' open' : ''}><summary>지난 야간 <span>${old.length}일</span>${I.down}</summary>${old.map(row).join('')}</details>${now.map(row).join('')}` : days.map(row).join('') || '<p class="tl-none">야간 일정이 없어요</p>'}</div>`;
  }
  // ── 일수 ── 사람마다 견주기
  // 주 단위 팀은 월급처럼 달로 볼 일이 남아서, 걸친 달로도 봐요. 그 달의 근무는 저장소에 통째로 있어요
  const statYms = () => A.unit.isP(G.ym) ? A.unit.yms(G.ym) : [];
  function statOf() {
    if (!statYms().includes(statYm)) { statYm = null; return { days: G.days, load: G.load, pref: G.pref }; }
    const days = D.daysOf(statYm), load = {}; days.forEach(ds => G.wps.forEach(w => { const x = A.store.day(ds, w), add = (p, n) => { if (p.staffId == null) return; const l = load[p.staffId] = load[p.staffId] || { d: new Set(), n: 0, by: {}, name: p.name }; l.d.add(ds); if (n) l.n++; else l.by[w] = (l.by[w] || 0) + 1; }; [...new Map(x.shifts.map(p => [p.staffId, p])).values()].forEach(p => add(p)); if (x.night) x.night.members.forEach(m => add(m, true)); }));
    const have = new Set(G.rows.map(p => p.id));                               // 그 달에만 근무가 있는, 지금은 없는 사람도
    return { days, load, pref: G.prefAll || G.pref, more: Object.keys(load).filter(id => !have.has(+id)).map(id => ({ id: +id, name: load[id].name, gone: '뺀 사람' })) };
  }
  function statHtml() {
    const S = statOf();
    const l = (S.more ? [...G.rows, ...S.more].filter(p => !find || A.nameHit(p.name, find)) : rowsNow()).filter(p => S.load[p.id] || (!S.more && G.sent.has(p.id))), max = Math.max(1, ...l.map(p => S.load[p.id] ? S.load[p.id].d.size : 0)), hopes = p => S.days.filter(ds => { const c = S.pref[p.id + '|' + ds]; return c && c !== '출근불가능'; }).length, wk = p => S.load[p.id] ? [...S.load[p.id].d].filter(ds => [0, 6].includes(A.parse(ds).getDay())).length : 0, night = G.kinds.some(x => x[1] === 'n');
    const rows = l.slice().sort((a, b) => sort === 'name' ? coll.compare(a.name, b.name) : 0); if (sort === 'name') rows.sort((a, b) => (S.load[b.id] ? S.load[b.id].d.size : 0) - (S.load[a.id] ? S.load[a.id].d.size : 0) || coll.compare(a.name, b.name));
    return `<table class="ad-tb stat"><thead><tr><th>이름</th><th>근무일</th>${G.wps.length > 1 ? G.wps.map(w => `<th class="r">${esc(w)}</th>`).join('') : ''}${night ? '<th class="r">야간</th>' : ''}<th class="r">주말</th><th class="r">희망</th></tr></thead><tbody>${rows.map(p => { const x = S.load[p.id], n = x ? x.d.size : 0; return `<tr data-who="${p.id}" tabindex="0"><td><b>${A.nm(p.name)}</b>${p.gone ? `<small>${p.gone}</small>` : ''}</td><td class="barc"><span class="bar"><i style="width:${n / max * 100}%"></i></span><b>${n}</b></td>${G.wps.length > 1 ? G.wps.map(w => `<td class="r">${x && x.by[w] || ''}</td>`).join('') : ''}${night ? `<td class="r">${x && x.n || ''}</td>` : ''}<td class="r">${wk(p) || ''}</td><td class="r">${hopes(p) || ''}</td></tr>`; }).join('')}</tbody></table>${rows.length ? '' : '<p class="tl-none">근무가 없어요</p>'}`;
  }

  // ── 엑셀 ── 표 그대로. 엑셀이 바로 여는 CSV (한글이 깨지지 않게 BOM)
  function excel() {
    if (view === 'stat' && statYms().includes(statYm)) { const t = document.querySelector('#screen table.stat'), rows = [...t.rows].map(r => [...r.cells].map(c => c.querySelector('b') ? c.querySelector('b').textContent : c.textContent)); saveCsv(rows, `${statYm} 근무일수.csv`); return; }
    const night = G.kinds.some(x => x[1] === 'n');
    const rows = [['이름', ...G.days.map(ds => `${md(ds)} ${A.DAYS[A.parse(ds).getDay()]}`), '근무일', ...(night ? ['야간'] : [])], ...rowsNow().map(p => { const l = G.load[p.id]; return [p.name, ...G.days.map(ds => { const k = p.id + '|' + ds; return [...(G.day[k] || []), G.night[k] ? `${G.night[k]} 야간` : ''].filter(Boolean).join(' + '); }), l ? l.d.size : 0, ...(night ? [l ? l.n : 0] : [])]; }),
      ...G.kinds.map(([w, k]) => [D.kindName(w, k), ...G.days.map(ds => closed(ds, w, k) ? '휴무' : have(ds, w, k)), '', ...(night ? [''] : [])])];
    saveCsv(rows, `${A.unit.isP(G.ym) ? A.unit.name(G.ym, undefined, true) : G.ym} 근무표.csv`);
  }
  function saveCsv(rows, name) {
    const q = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); A.toast('엑셀 파일을 받았어요');
  }

  // ── 화면 ──
  function tools() {
    const w = D.wide(), b = (k, t, ic = '') => `<button class="btn sm hit" data-tl="${k}">${ic}${t}</button>`;
    if (view === 'grid') return `${w ? brushBar() : ''}<div class="ad-tr2">${b('auto', '희망대로 채우기')}<button class="btn sm hit icon" data-undo aria-label="되돌리기" title="되돌리기"${G.L.undo.length ? '' : ' disabled'}>${I.undo}</button><button class="btn sm hit icon" data-tl="more" aria-label="더 보기">${I.more}</button></div>`;
    if (view === 'cal' && !w) return '';
    if (view === 'cal') return G.wps.length > 1 ? `<div class="ad-brs">${G.wps.map(x => `<button class="ad-br${x === store ? ' on' : ''}" data-sto="${esc(x)}" aria-pressed="${x === store}"><img src="${A.logo(x)}" alt="">${esc(x)}</button>`).join('')}</div><p class="ad-lg2"><span class="ci">근무</span><span class="cw">희망</span><span class="ca2">상관없음</span></p>` : '';
    if (view === 'night') return `<div class="ad-tr2">${b('ndow', '요일로 추가')}${b('nadd', '날짜 추가')}</div>`;
    return `${statYms().length ? `<div class="seg ad-sy" role="radiogroup" aria-label="셀 기간">${[null, ...statYms()].map(k => `<button role="radio" class="${statYm === k ? 'on' : ''}" aria-checked="${statYm === k}" data-sy="${k || ''}">${k ? `${+k.slice(5)}월` : A.unit.name(G.ym)}</button>`).join('')}</div>` : ''}<div class="ad-tr2">${b('xls', '엑셀로 받기')}</div>`;
  }
  const filterBar = () => (view === 'grid' && !D.wide()) || view === 'stat' ? `<div class="ad-fl2"><input class="fld" type="search" data-q placeholder="이름" aria-label="이름, 초성으로 찾기" autocomplete="off" value="${esc(find)}">${G.people.length > 20 || only !== 'all' ? `<button class="btn sm hit" data-only>${({ all: '모두', sent: '제출한 사람', in: '근무 있는 사람' })[only] || esc(only.slice(2))}${I.down}</button>` : ''}</div>` : '';
  function drawView(r) {
    const b = r.querySelector('.ad-vb'); b.innerHTML = view === 'grid' ? gridHtml() : view === 'cal' ? `<div class="ad-sc" data-keep="cal">${calHtml()}</div>` : view === 'night' ? `<div class="ad-sc" data-keep="night">${nightHtml()}</div>` : `<div class="ad-sc" data-keep="stat">${statHtml()}</div>`;
    if (view === 'grid') bindGrid(r); const od = b.querySelector('.ad-old'); if (od) od.ontoggle = () => { oldOpen = od.open; };
    b.querySelectorAll('[data-cd]').forEach(x => x.onclick = () => dayPane(x.dataset.cd));
    b.querySelectorAll('tr[data-who]').forEach(x => { x.onclick = () => whoPane(+x.dataset.who); x.onkeydown = e => { if (e.key === 'Enter') x.onclick(); }; });
    b.querySelectorAll('[data-nput]').forEach(x => x.onclick = () => { const [id, ds, w] = x.dataset.nput.split('|'); apply([{ s: +id, d: ds, night: w, on: true }]); });
    b.querySelectorAll('[data-nfix]').forEach(x => x.onclick = async () => { await flush(); const n = G.nq.find(y => String(y.id) === x.dataset.nfix), yes = G.people.filter(p => G.npref[`${p.id}|${n.date}|${n.wp}`] === '가능'); X.openNightFix(n, { yes: yes.map(p => p.name), ids: yes.map(p => p.id), no: 0 }); });
    b.querySelectorAll('[data-nmore]').forEach(x => x.onclick = () => { const [ds, w, id] = x.dataset.nmore.split('|'), n = G.nq.find(y => String(y.id) === id); popMenu(x, [{ t: '사람 넣기', go: async () => { await flush(); A.night.openAdd(ds, w); } }, { t: '그날 고치기', go: async () => { await flush(); A.dayEdit(ds, w); } }, ...(n ? [{ t: '일정 지우기', go: () => delNight(n) }] : [])], `${A.fmtShort(ds)} ${w} 야간`); });
  }
  async function delNight(n) {
    const c = v => G.people.filter(p => G.npref[`${p.id}|${n.date}|${n.wp}`] === v).length, y = c('가능'), no = c('불가능');
    if (!await A.confirm({ title: `${A.fmt(n.date)} ${n.wp} 야간 일정을 지울까요?`, text: `${y + no ? `가능 ${y}명, 불가능 ${no}명의 답도 지워져요.\n` : ''}되돌릴 수 없어요.`, ok: '지우기', danger: true })) return;
    if (await A.api.rpc('admin_del_night_q', { p_admin_id: me().id, p_id: Number(n.id) }) === false) return; D.forget(); await X.after('야간 일정을 지웠어요', n.date);
  }
  function bindStages(r) {
    r.querySelectorAll('[data-step]').forEach(b => b.onclick = () => openStep(b.dataset.step));
    const m = r.querySelector('[data-main]'); if (m) m.onclick = async () => { if (!await flush()) return; await X.setStage(m, G.ym, m.dataset.main, lackText()); D.forget(); };
  }
  const goDate = () => G.days.includes(A.today()) ? A.today() : G.days[0];
  function bindTools(r) {
    r.querySelectorAll('[data-br]').forEach(b => b.onclick = () => { brush = b.dataset.br; redrawTools(r); });
    r.querySelectorAll('[data-sto]').forEach(b => b.onclick = () => { store = b.dataset.sto; redrawTools(r); drawView(r); });
    r.querySelectorAll('[data-sy]').forEach(b => b.onclick = () => { statYm = b.dataset.sy || null; redrawTools(r); drawView(r); });
    const u = r.querySelector('[data-undo]'); if (u) u.onclick = undo;
    r.querySelectorAll('[data-tl]').forEach(b => b.onclick = () => ({ auto: askAuto, xls: excel, nadd: () => X.openNightAdd(G.ym), ndow: () => X.openNightDow(G.ym, G.nq),
      more: () => popMenu(b, [{ t: `${A.unit.name(A.unit.shift(G.ym, -1))}에서 가져오기`, go: askLast }, { t: '엑셀로 받기', go: excel }, { t: '출근표 이미지', go: () => A.exportImg.open() }, { t: '스케줄에서 짜기', go: () => A.go('schedule', { view: 'day', date: goDate() }) }, { t: '한눈에 보기', go: () => A.go('schedule', { view: 'glance', date: goDate() }) }, { t: '제출 표', go: () => A.adminTools.open('matrix', G.ym) }, { t: '희망 달력', go: () => A.adminTools.open('hopecal', G.ym) }, ...(D.wide() && selDay() ? [{ t: `${md(selDay())} 희망순으로`, go: () => { sort = 'day'; paintAll(); } }] : [])], '더 보기') })[b.dataset.tl]());
    const q = r.querySelector('[data-q]'); if (q) q.oninput = () => { find = q.value.trim(); if (view === 'grid') paintAll(); else drawView(r); };
    const o = r.querySelector('[data-only]'); if (o) o.onclick = () => popMenu(o, [['all', '모두'], ['sent', '제출한 사람'], ['in', '근무 있는 사람'], ...(G.wps.length > 1 ? G.wps.map(w => ['w:' + w, w]) : [])].map(([k, t]) => ({ t, on: only === k, go: () => { only = k; redrawTools(r); drawView(r); } })));
  }
  function redrawTools(r) { r.querySelector('.ad-tl').innerHTML = filterBar() + tools(); bindTools(r); }
  D.pages.sched = {
    async render(box) {
      const team = A.teamId(), ym = D.ym, again = () => G && G.team === team && G.ym === ym; let g; drawing++;
      try { await flushAll(); g = await load(ym); } finally { drawing--; }
      if (A.teamId() !== team || D.ym !== ym) return;                            // 읽는 동안 팀이나 달을 또 옮겼어요. 그쪽이 그려요
      if (!again()) { find = ''; only = 'all'; cur = null; if (sort === 'day') sort = 'name'; if (g) g.L.undo = []; }
      if (g) G = g; else if (again()) G.off = true;                              // 읽지 못하면 앞 표를 그대로 두고, 앞 표가 없으면 알려요
      else { G = null; D.sideEmpty = null; box.innerHTML = D.failBox(); D.bindFail(box); return; }
      if (!view) view = D.wide() ? 'grid' : 'cal'; const [y] = ym.split('-').map(Number), per = A.unit.isP(ym), m = A.unit.name(ym);
      const vs = VIEWS.filter(([k]) => k !== 'night' || G.kinds.some(x => x[1] === 'n') || G.nq.length); if (!vs.some(v => v[0] === view)) view = vs[0][0];
      if (![...brushes()].some(b => b[0] === brush)) brush = 'hope'; if (!G.wps.includes(store)) store = G.wps[0];
      box.innerHTML = `<div class="ad-sched v-${view}"><header class="ad-h"><div class="ad-mon"><button class="nav" data-m="-1" aria-label="${per ? '앞 기간' : '이전 달'}">${I.prev}</button><h1>${D.wide() || y !== A.parse(A.today()).getFullYear() ? `${per ? '' : `${y}년 `}` : ''}${per ? A.unit.name(ym, undefined, D.wide()) : m}</h1><button class="nav" data-m="1" aria-label="${per ? '다음 기간' : '다음 달'}">${I.next}</button></div><span class="ad-save" data-save role="status"></span><div class="ad-stw">${stages()}</div></header>
        <div class="ad-bar"><div class="seg ad-vs" role="tablist" aria-label="보기">${vs.map(([k, t]) => `<button role="tab" aria-selected="${view === k}" class="${view === k ? 'on' : ''}" data-v="${k}">${t}</button>`).join('')}</div><div class="ad-tl">${filterBar()}${tools()}</div></div><p class="ad-offl" data-off role="alert" hidden><span>불러오지 못했어요</span><button class="btn sm hit" data-again>다시 불러오기</button></p><div class="ad-vb"></div></div>`;
      const r = box.firstElementChild;
      r.querySelectorAll('[data-m]').forEach(b => b.onclick = async () => { await flush(); D.sel = null; D.go(null, { ym: A.unit.shift(D.ym, +b.dataset.m) }); });
      r.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { view = b.dataset.v; A.render({ keep: true }); });
      bindStages(r); bindTools(r); drawView(r); paintOff(r); r.querySelector('[data-again]').onclick = () => A.render({ keep: true });
      D.sideEmpty = host => { host.innerHTML = `<div class="ad-side-h"><h2>${m}</h2></div><div class="ad-side-b" data-keep="side"><div class="ad-pn"></div></div>`; summaryBody(host.querySelector('.ad-pn')); };
    },
    attached() { if (G) markSel(); },
  };
  // 붓 바꾸기 1…9, 되돌리기 ⌘Z
  document.addEventListener('keydown', e => {
    if (A.state.tab !== 'admin' || D.page !== 'sched' || view !== 'grid' || !root() || document.querySelector('#app > .modal:not(.closing)') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const b = /^[1-9]$/.test(e.key) && D.wide() && brushes()[+e.key - 1]; if (b) { brush = b[0]; redrawTools(root()); }
  });
  window.addEventListener('beforeunload', e => { if ([...lines.values()].some(L => L.q.size || L.saving)) { flushAll(); e.preventDefault(); } });
}
