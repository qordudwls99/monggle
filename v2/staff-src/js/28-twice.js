// 같은 날 두 매장: 한 사람이 같은 날 주간에 두 매장에 들어가 있는지 보고, 넣기 전에 알려 줘요 (사장님 2026-12-31 「이거 왜 2명임」)
// 두 근무의 시작 시간이 모두 적혀 있고 서로 다르면 나눠 서는 날이라 겹친 것이 아니에요 (supabase-v2-event-source.sql 의 _shift_once 와 같은 기준). 야간은 보지 않아요
// 다른 팀 근무는 공개된 것만 (A.store.look). 시간은 받지 않아서, 내 팀 근무에 시작 시간이 있으면 나눠 서는 것으로 봐요
// 옮기기는 admin_set_assignments 한 줄이에요. 그날 그 팀의 다른 매장 근무를 담아 두고 빼서 되돌릴 수 있어요
{
  const A = window.App, esc = A.esc, me = () => A.session;
  const stores = () => A.teamsLive ? A.allStores().map(s => s.name) : A.FLOORS.map(f => f[0]);
  const uniq = l => [...new Set(l)], same = (a, b) => a != null && Number(a) === Number(b);

  // ── 보기 ── place: {wp, team, start, end, shift, edit(고칠 수 있는지)}
  function eachPlace(ds, fn) {
    stores().forEach(wp => { const edit = A.canEdit(wp), i = edit ? A.store.day(ds, wp) : A.store.look(ds, wp); if (!i) return;
      i.shifts.forEach(s => { if (s.staffId != null) fn(Number(s.staffId), { wp, team: A.teamOf(wp), start: String(s.start || '').trim(), end: String(s.end || '').trim(), shift: s, edit }); }); });
  }
  const places = (ds, id) => { const l = []; eachPlace(ds, (sid, p) => { if (same(id, sid)) l.push(p); }); return l; };
  const apart = (a, b) => a.wp === b.wp || (!a.edit ? !b.edit || !!b.start : !b.edit ? !!a.start : !!a.start && !!b.start && a.start !== b.start);
  const clash = l => l.some((a, i) => l.slice(i + 1).some(b => !apart(a, b)));
  // 겹친 칸만: Map '사람|날짜' → [place…]
  function scan(days) {
    const out = new Map();
    days.forEach(ds => { const by = new Map(); eachPlace(ds, (id, p) => by.set(id, [...(by.get(id) || []), p])); by.forEach((l, id) => { if (l.length > 1 && clash(l)) out.set(id + '|' + ds, l); }); });
    return out;
  }
  // 고르기 목록의 이름 옆: 그날 이미 있는 다른 매장. busy 는 A.store.busy(ds). 어디인지 볼 수 없으면 「다른 근무」
  function where(ds, id, wp, busy) {
    const l = places(ds, id).filter(p => p.wp !== wp), out = l.map(p => A.storeName(p.wp)), away = w => A.teamsLive && A.teamOf(w) !== A.teamId();
    if (busy && busy.has(Number(id)) && !l.some(p => away(p.wp))) {
      const n = stores().filter(away).filter(w => { const i = A.canEdit(w) ? A.store.day(ds, w) : A.store.look(ds, w); return i && i.night && i.night.members.some(m => same(m.staffId, id)); });
      out.push(...(n.length ? n.map(w => `${A.storeName(w)} 야간`) : ['다른 근무']));
    }
    return uniq(out);
  }

  // ── 묻기 ──
  const names = l => uniq(l.map(p => A.storeName(p.wp))).join(', ');
  // lose: 옮기면 빠지는 근무 모두. 둘 이상이면 적어요 (묻는 까닭이 된 매장 말고도 함께 빠져요)
  const choose = (title, ds, wp, lose, note) => new Promise(res => {
    let v = null; const act = (label, k, kind) => ({ label, kind, onClick: c => { v = k; c(); } });
    A.sheet({ title, html: `<p class="sheet-p">${esc(A.fmt(ds))}${uniq(lose.map(p => p.wp)).length > 1 ? `<br>옮기면 ${esc(names(lose))} 근무가 빠져요` : ''}${note ? `<br>${esc(note)}` : ''}</p>`, onClose: () => res(v), actions: lose.length ? [act('둘 다 넣기', 'both'), act(`${A.storeName(wp)}${A.ro(wp)} 옮기기`, 'move', 'primary')] : [{ label: '취소' }, act('둘 다 넣기', 'both', 'primary')] });
  });
  // 나눠 서는 시간. rows [{wp, start, end}] → 적은 것 또는 null
  const times = (title, rows, ok) => new Promise(res => {
    let v = null; const f = (k, i, l, val, ph) => `<label class="fld-l">${l}<input class="fld" data-${k}="${i}" maxlength="10" autocomplete="off" value="${esc(val)}" placeholder="${ph}"></label>`;
    A.sheet({ title, html: `${rows.map((r, i) => `<div class="fld-row">${f('st', i, `${esc(A.storeName(r.wp))} 시작`, r.start, '예: 13:00')}${f('en', i, '끝 (선택)', r.end, '예: 18:00')}</div>`).join('')}<p class="sheet-err" hidden></p>`, onClose: () => res(v),
      actions: [{ label: '취소' }, { label: ok, kind: 'primary', onClick: (c, el) => {
        const got = rows.map((r, i) => ({ ...r, start: el.querySelector(`[data-st="${i}"]`).value.trim(), end: el.querySelector(`[data-en="${i}"]`).value.trim() })), e = el.querySelector('.sheet-err'), say = t => { e.hidden = false; e.textContent = t; };
        if (got.some(r => !r.start)) { say('시작 시간을 모두 적어 주세요'); return; }
        if (new Set(got.map(r => r.start)).size < got.length) { say('시작 시간이 서로 달라야 해요'); return; }
        v = got; c(); } }] });
  });
  const ask = p => ({ wp: p.wp, start: p.start, end: p.end, was: p, shift: p.shift });

  // ── 그 사이 바뀌었는지 ── 창을 띄워 둔 동안 다른 관리자가 고쳤을 수 있어요. 쓰기 바로 앞에 그날을 다시 읽어 견줘요
  const read = async ds => { A.store.invalidate(ds, ds); const [ok] = await Promise.all([A.store.ensure(ds, ds), A.store.ensureLook(ds)]); return ok; };
  const mark = l => JSON.stringify(l.map(p => [p.wp, p.shift.id, p.start, p.end]).sort());
  const row = (ds, no) => { for (const wp of stores()) { if (!A.canEdit(wp)) continue; const i = A.store.day(ds, wp), s = [...i.shifts, ...i.slots].find(x => String(x.id) === String(no)); if (s) return [wp, s.staffId ?? null, s.empty ? '' : s.name]; } return null; };
  async function stale() { A.toast('그 사이 바뀌었어요', true); await A.render({ keep: true }); if (A.adm && A.adm.pane()) A.adm.repane(); return false; }
  const still = async (ds, id, l) => await read(ds) ? mark(places(ds, id)) === mark(l) || stale() : false;

  // ── 쓰기 ──
  const setTime = (s, start, end) => A.api.rpc('admin_update_shift', { p_admin_id: me().id, p_shift_id: Number(s.id), p_start: start, p_end: end, p_assignee: Number(s.staffId), p_guest: null });
  // 시간만 고쳐요. 한 줄마다 다시 읽어서 그 사람이 그 매장에 그대로일 때만 써요 (admin_update_shift 는 사람까지 함께 쓰는 함수예요). 못 쓴 매장을 돌려줘요
  async function saveTimes(ds, id, rows) {
    const bad = [];
    for (const r of rows) { if (!r.shift || (r.start === r.was.start && r.end === r.was.end)) continue;
      const s = await read(ds) && A.store.day(ds, r.wp).shifts.find(x => same(x.id, r.shift.id)); if (!s || !same(s.staffId, id) || await setTime(s, r.start, r.end) === false) bad.push(r); }
    return bad;
  }
  const send = (team, rows) => A.api.rpc('admin_set_assignments', { p_admin_id: me().id, p_team: team, p_rows: rows });
  // 그날은 wp 만 남겨요 (없으면 넣어요). wp 가 null 이면 모두 빼요. 하나도 못 했으면 false, 아니면 {undo 되돌리는 함수, left 빼지 못한 매장 이름}
  async function only(ds, id, wp, others) {
    const own = wp && A.teamOf(wp), mine = others.filter(p => p.edit), teams = uniq([...(wp ? [own] : []), ...mine.map(p => p.team)]), did = [];
    for (const t of teams) {
      const r = await send(t, [{ d: ds, s: Number(id), w: t === own ? wp : null }]); if (r === false) break;
      did.push([t, r.undo || []]); if (A.features && A.features.v2db) (r.apps || []).forEach(a => A.api.notify({ event: 'application_decided', app_id: Number(a) }));
    }
    if (!did.length) return false;
    const undo = async () => { let ok = true; for (const [t, rows] of did.slice().reverse()) if (rows.length && await send(t, rows) === false) ok = false; return ok; };
    return { undo, left: names(mine.filter(p => !did.some(d => d[0] === p.team))) };
  }
  // 한 사람을 한 매장에 넣기. 그날 다른 매장에 있으면 묻고, 고른 대로 해요. 묻는 것이 모두 끝나고, 그 사이 바뀐 것이 없을 때만 써요
  //   write(start, end, plain) 원래 넣던 일. plain 은 묻지 않고 온 것이라 부르는 쪽의 확인 창을 띄울 차례예요
  //   except 옮기는 근무 번호 · slot 채우는 빈자리 번호 (그 자리에 적힌 시간을 써요) · timed write 가 시간을 받는지 · after 그 줄에 먼저 쓰고 나머지를 뺄지 (사람 바꾸기 · 줄 옮기기) · before 고른 뒤 쓰기 전에 할 일 · fresh 방금 읽었는지
  //   note 묻는 창에 함께 적을 말
  //   그만두거나 못 하면 false, 아니면 {r, moved, undo, left 빼지 못한 매장, half 시간을 못 적은 매장}
  async function put({ ds, wp, id, name, start = '', end = '', except = null, slot = null, timed = false, after = false, fresh = false, before, note = '', write }) {
    if (!(fresh ? (await Promise.all([A.store.ensure(ds, ds), A.store.ensureLook(ds)]))[0] : await read(ds))) return false;
    const sl = slot != null && A.store.day(ds, wp).slots.find(x => String(x.id) === String(slot)); if (sl) { start = start || sl.start; end = end || sl.end; }
    const here = { wp, start, edit: true }, seen = places(ds, id), others = seen.filter(p => p.wp !== wp && !(p.edit && same(except, p.shift.id)));
    const go = async (s, e, plain) => { if (before && await before() === false) return false; const r = await write(s, e, plain); return r === false ? false : { r }; };
    if (!others.some(p => !apart(here, p))) return go(start, end, true);
    const no = except != null ? except : sl && !sl.virtual ? sl.id : null, was = JSON.stringify(no == null ? null : row(ds, no)), same0 = async () => await still(ds, id, seen) && (no == null || JSON.stringify(row(ds, no)) === was || stale());
    const mine = others.filter(p => p.edit), k = await choose(`${name}님은 이날 ${names(others)}에 있어요`, ds, wp, mine, note); if (!k) return false;
    const fix = async (s, e) => { if (!await read(ds)) return; const x = A.store.day(ds, wp).shifts.find(y => same(y.staffId, id)); if (x) await setTime(x, s, e); };
    if (k === 'both') {
      const got = await times(`${name}님 ${A.fmtShort(ds)}`, [...mine.map(ask), { wp, start, end }], '넣기'); if (!got || !await same0()) return false;
      const n = got.pop(), x = await go(n.start, n.end, false); if (!x) return false;   // 넣기가 된 뒤에 원래 근무의 시간을 적어요
      if (!timed) await fix(n.start, n.end);
      return { ...x, half: names(await saveTimes(ds, id, got)) };
    }
    if (!await same0()) return false;
    if (after) { const x = await go(start, end, false); if (!x) return false; const o = await only(ds, id, wp, mine); return { ...x, moved: true, left: o ? o.left : names(mine) }; }
    if (before && await before() === false) return false;
    const o = await only(ds, id, wp, mine); if (!o) return false;
    if (start || end) { await fix(start, end); return { moved: true, left: o.left }; }
    return { moved: true, ...o };
  }
  // 겹친 날 고치기 (할 일 칸): l 은 칸에 보이던 근무. 그대로일 때만 해요
  const keep = async (ds, id, wp, l) => await still(ds, id, l) ? only(ds, id, wp, l.filter(p => p.edit && p.wp !== wp)) : false;
  // 이미 겹친 날의 시간 적기. 저장했으면 true
  async function divide(ds, id, name) {
    if (!await read(ds)) return false;
    const seen = places(ds, id), mine = seen.filter(p => p.edit); if (!mine.length) return stale();
    const got = await times(`${name}님 ${A.fmtShort(ds)}`, mine.map(ask), '저장'); if (!got || !await still(ds, id, seen)) return false;
    const bad = await saveTimes(ds, id, got); if (!bad.length) return true;
    await A.render({ keep: true }); A.toast(`${names(bad)} 시간은 적지 못했어요`, true); return false;
  }
  // 신청 하나를 받으면 같은 자리의 다른 신청은 거절돼요
  const rest = n => n > 0 ? `다른 신청 ${n}개는 거절돼요.` : '';
  // 끝난 뒤의 말. 일부만 됐으면 남은 것을 말해요
  function said(x, name, wp) {
    if (x.left) return `${name}님을 ${A.storeName(wp)}에 넣었어요. ${x.left}에서는 빼지 못했어요`;
    if (x.half) return `${name}님을 ${A.storeName(wp)}에 넣었어요. ${x.half} 시간은 적지 못했어요`;
    return x.moved ? `${name}님을 ${A.storeName(wp)}${A.ro(wp)} 옮겼어요` : `${name}님을 ${A.storeName(wp)}에 넣었어요`;
  }
  // 옮긴 것을 되돌릴 수 있으면 되돌리기 단추와 함께
  function tell(ds, x, msg) {
    if (!x || !x.undo) { A.toast(msg, !!(x && (x.left || x.half))); return; }
    A.adm.say(msg, async () => { const ok = await x.undo(); A.store.invalidate(ds, ds); await A.render({ keep: true }); if (ok) A.toast('되돌렸어요'); else A.toast('되돌리지 못했어요', true); });
  }
  A.twice = { places, scan, where, put, keep, divide, said, tell, rest, stale };
}
