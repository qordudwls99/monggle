// 할 일(팀 하나)과 모든 팀(최종 관리자). 빈자리 채우기 · 신청 · 대타 · 희망 · 야간 확정 · 계정을 그 자리에서 끝내요.
// 새 서버 함수는 쓰지 않아요. 빈자리에 넣기: 진짜 빈 줄이면 admin_update_shift, 셈한 자리면 admin_add_shift, 야간은 admin_add_night_member
{
  const A = window.App, I = A.ICON, esc = A.esc, D = A.adm, X = A.adminActs;
  const coll = new Intl.Collator('ko'), me = () => A.session;
  const dn = ds => A.parse(ds).getDate(), dw = ds => A.DAYS[A.parse(ds).getDay()], dcls = ds => { const w = A.parse(ds).getDay(); return w === 0 ? 'sun' : w === 6 ? 'sat' : ''; };
  const dateBox = ds => `<span class="ad-dt ${dcls(ds)}"><b>${dn(ds)}</b><small>${dw(ds)}</small></span>`;
  const refresh = async (ds, all) => { if (all) { A.store.invalidateAll(); D.forget(); } else if (ds) A.store.invalidate(ds, ds); await A.render({ keep: true }); };

  // ── 사람 고르기에 쓰는 자료 ── 그 달에 들어간 날 수, 그날 다른 매장, 희망
  async function pool(ds, wp, k) {
    const team = A.teamOf(wp); if (A.teamsLive) A.useTeam(team);
    const ym = A.ymOf(ds), days = D.daysOf(ym);
    if (!await A.store.ensure(days[0], days[days.length - 1])) return null;
    const [ans, busy, nq] = await Promise.all([D.allAnswers(ym), A.store.busy(ds), k === 'n' ? A.store.nightQuestions(ym) : [], A.store.ensureLook(ds)]);
    const cnt = {}, here = {}, wps = D.storesOf(team);
    days.forEach(d => wps.forEach(w => { const i = A.store.day(d, w), add = (id, tag) => { if (id == null) return; (cnt[id] = cnt[id] || new Set()).add(d); if (d === ds) (here[id] = here[id] || []).push(tag); }; i.shifts.forEach(s => add(s.staffId, [w, 'd'])); if (i.night) i.night.members.forEach(m => add(m.staffId, [w, 'n'])); }));
    const q = nq.find(n => n.date === ds && n.wp === wp), pref = {};
    ans.forEach(a => { if (A.teamsLive && a.team_id !== team) return; if (k === 'd' && a.qkey === 'd:' + ds) pref[a.staff_id] = a.choice; if (k === 'n' && q && a.qkey === 'n:' + q.id) pref[a.staff_id] = a.choice; });
    const sent = new Set(ans.filter(a => !A.teamsLive || a.team_id === team).map(a => Number(a.staff_id)));
    const inHere = id => (here[id] || []).some(x => x[0] === wp && x[1] === k);
    return A.store.staff().filter(p => !inHere(p.id)).map(p => { const c = pref[p.id], at = k === 'd' ? A.twice.where(ds, p.id, wp, busy) : [], other = (here[p.id] || []).filter(x => k === 'n' || x[1] === 'n').map(x => D.kindName(...x));   // at: 이름 옆에 적는, 그날 이미 있는 매장
      return { id: Number(p.id), name: p.name, p, quiet: A.store.quiet(p, team) && !sent.has(Number(p.id)), days: (cnt[p.id] || new Set()).size, at, other, busy: busy.has(Number(p.id)), grp: k === 'n' ? (c === '가능' ? 0 : c === '불가능' ? 3 : 2) : c === wp ? 0 : c === '상관없음' ? 1 : c === '출근불가능' ? 3 : 2 }; })
      .sort((a, b) => a.grp - b.grp || (a.other.length + a.at.length + a.busy) - (b.other.length + b.at.length + b.busy) || a.days - b.days || coll.compare(a.name, b.name));
  }

  const reread = ds => { A.store.invalidate(ds, ds); return A.store.ensure(ds, ds); };
  // ── 넣기 ── 성공하면 되돌리는 함수, 실패하면 false, 그 사이 자리가 찼으면 'full', 그 사람이 이미 들어가 있으면 'in'. 화면을 연 뒤 남이 채웠을 수 있어서 넣기 바로 앞에 그날을 다시 읽어요
  let putMsg = '';                                                             // 방금 넣은 일의 말 (옮겼는지, 남은 것이 있는지)
  async function putIn(ds, wp, k, id, room, name) {
    putMsg = `${name}님을 넣었어요`;
    if (!await reread(ds)) return false;
    const aid = me().id, i = A.store.day(ds, wp), v = D.vacs(ds, wp).find(x => x.k === k); if ((k === 'n' ? (i.night ? i.night.members : []) : i.shifts).some(x => Number(x.staffId) === id)) return 'in';
    if (room && !(v && v.n)) return 'full';
    if (k === 'n') {
      const short = i.night && i.night.members.find(m => m.short && !m.virtual);
      if (!await A.night.ensureOn(ds, wp)) return false;
      if (await A.api.rpc('admin_add_night_member', { p_admin_id: aid, p_date: ds, p_workplace: wp, p_staff_id: id, p_name: null }) === false) return false;
      if (short) await A.api.rpc('admin_remove_night_member', { p_admin_id: aid, p_id: Number(short.id) }, { quiet: true });
      return async () => { if (!await reread(ds)) return false; const n = A.store.day(ds, wp).night, m = n && n.members.find(x => Number(x.staffId) === id); if (!m || await A.api.rpc('admin_remove_night_member', { p_admin_id: aid, p_id: Number(m.id) }) === false) return false; if (short) await A.api.rpc('admin_add_night_member', { p_admin_id: aid, p_date: ds, p_workplace: wp, p_staff_id: null, p_name: '부족' }, { quiet: true }); };
    }
    let real = i.slots.find(s => !s.virtual && !(s.applicants || []).length), gone = false;
    // 남은 자리가 신청이 걸린 자리뿐이면 그 신청을 거절하고 그 자리에 넣어요. 본인이 신청한 자리면 옮기기가 그 신청을 받아요
    const before = async () => {
      if (real || !i.slots.length || i.slots.some(s => s.virtual)) return;
      real = i.slots[0]; gone = true; const l = real.applicants;
      if (!await A.confirm({ title: `${l.map(x => x.name + '님').join(', ')} 신청을 거절하고 넣을까요?`, ok: '넣기' })) return false;
      if (!await reread(ds)) return false; if (!A.store.day(ds, wp).slots.some(s => String(s.id) === String(real.id))) return A.twice.stale();   // 묻는 사이 남이 채웠어요
      for (const x of l) { if (await A.api.rpc('admin_reject_application', { p_admin_id: aid, p_app_id: Number(x.appId) }) === false) return false; decided(x.appId); }
    };
    const x = await A.twice.put({ ds, wp, id, name, fresh: true, slot: real ? real.id : null, timed: true, before, write: (st, en) => real ? A.api.rpc('admin_update_shift', { p_admin_id: aid, p_shift_id: Number(real.id), p_start: st || real.start, p_end: en || real.end, p_assignee: id, p_guest: null })
      : A.api.rpc('admin_add_shift', { p_admin_id: aid, p_work_date: ds, p_workplace: wp, p_start: st, p_end: en, p_assignee: id, p_memo: null, p_guest: null }) });
    if (!x) return false; if (x.moved || x.half) putMsg = A.twice.said(x, name, wp);
    if (x.moved) return gone || !x.undo ? null : x.undo;
    if (gone) return null;                                                      // 거절한 신청은 되살릴 수 없어서 되돌리기가 없어요
    return async () => { if (!await reread(ds)) return false; const s = A.store.day(ds, wp).shifts.find(x => Number(x.staffId) === id); if (!s) return false;
      return (real ? await A.api.rpc('admin_update_shift', { p_admin_id: aid, p_shift_id: Number(s.id), p_start: real.start, p_end: real.end, p_assignee: null, p_guest: null })
        : await A.api.rpc('admin_delete_shift', { p_admin_id: aid, p_shift_id: Number(s.id) })) !== false; };
  }
  let acting = false;
  const lock = async fn => { if (acting) return; acting = true; try { return await fn(); } finally { acting = false; } };
  const decided = id => { if (A.features && A.features.v2db) A.api.notify({ event: 'application_decided', app_id: Number(id) }); };
  async function answer(a, ds, wp, ok) {
    const write = async () => { if (await A.api.rpc(ok ? 'admin_approve_application' : 'admin_reject_application', { p_admin_id: me().id, p_app_id: Number(a.appId) }) === false) return false; decided(a.appId); };
    const x = await (ok ? A.twice.put({ ds, wp, id: a.staffId, name: a.name, slot: a.slot && a.slot.id, note: A.twice.rest(((a.slot || {}).applicants || []).length - 1), write }) : write()); if (x === false) return false;
    await refresh(ds); return !ok ? '거절했어요' : x.left || x.half ? A.twice.said(x, a.name, wp) : `${a.name}님을 넣었어요`;                 // 보여 줄 말
  }

  const failPane = (box, api) => { box.innerHTML = D.failBox(); box.querySelector('[data-again]').onclick = () => api.redraw(); };
  // ── 빈자리 채우기 칸 ──
  const personRow = (c, btn, extra = '') => `<div class="lrow ad-c"><span class="ad-av">${A.avatar(c.p || { name: c.name })}</span><span class="lm"><span class="lt">${A.nm(c.name)}${(c.at || []).map(t => `<small class="ad-at">${esc(t)}</small>`).join('')}</span><span class="ls">${[`이달 ${c.days}일`, ...c.other, c.busy && !(c.at || []).length ? '다른 근무' : ''].filter(Boolean).map(esc).join(', ')}${extra}</span></span>${btn}</div>`;
  D.fill = async (ds, wp, k) => {
    const key = `fill|${ds}|${wp}|${k}`, title = `${A.fmtShort(ds)} ${D.kindName(wp, k)}`;
    let list = null, q = '', all = false;
    D.panel(key, title, async (box, api) => {
      if (!list) { box.innerHTML = '<div class="tl-load"><span class="spin"></span></div>'; list = await pool(ds, wp, k); if (!list) { failPane(box, api); return; } }
      const v = D.vacs(ds, wp).find(x => x.k === k), i = A.store.day(ds, wp), have = k === 'n' ? (i.night ? i.night.members.filter(m => !m.short).length : 0) : i.shifts.length;
      const apps = v ? v.apps : [], appIds = new Set(apps.map(a => Number(a.staffId))), byId = new Map(list.map(c => [c.id, c]));
      const free = list.filter(c => !appIds.has(c.id)), rest = free.filter(c => !c.quiet), hit = q ? free.filter(c => A.nameHit(c.name, q)) : null;   // 안 내는 사람과 쉬는 중인 사람은 이름을 칠 때만
      const put = c => `<button class="btn sm hit" data-put="${c.id}" aria-label="${esc(c.name)}님 넣기">넣기</button>`;
      const G = k === 'n' ? ['가능', '', '답 없음', '불가능'] : [wp + ' 희망', '상관없음', '선택 안 함', '출근 불가'];
      const secs = hit ? [['', hit.slice(0, 30)]] : [0, 1, 2, 3].map(g => [G[g], rest.filter(c => c.grp === g)]).filter(([, l]) => l.length);
      let shown = 0;
      const people = (k === 'n' ? (i.night ? i.night.members.filter(m => !m.short) : []) : i.shifts);
      box.innerHTML = `<p class="ad-vh"><b class="${v && v.n ? 'red' : ''}">${v && v.n ? `${v.n}자리 남음` : '다 찼어요'}</b><span>${have}${v && v.need != null ? `/${v.need}` : ''}명</span></p>
        ${people.length ? `<p class="ad-now">${people.map(p => esc(A.cellText(p))).join(', ')}</p>` : ''}
        ${apps.length ? `<h3 class="ad-gh">신청</h3>${apps.map(a => personRow(byId.get(Number(a.staffId)) || { name: a.name, days: 0, other: [] }, `<span class="la"><button class="btn sm hit ghost" data-no="${a.appId}">거절</button><button class="btn sm hit ink" data-ok="${a.appId}">수락</button></span>`)).join('')}` : ''}
        <input class="fld ad-find" type="search" placeholder="이름, 초성 검색" aria-label="이름 찾기" autocomplete="off" value="${esc(q)}">
        <div data-list>${secs.map(([t, l], n) => { const cut = !hit && !all && (n > 1 || shown + l.length > 12) ? Math.max(0, n > 1 ? 0 : 12 - shown) : l.length; shown += Math.min(cut, l.length); if (!cut && !all && n > 1) return ''; return `${t ? `<h3 class="ad-gh">${esc(t)} <span>${l.length}</span></h3>` : ''}${l.slice(0, cut).map(c => personRow(c, put(c))).join('')}`; }).join('') || '<p class="tl-none">검색 결과가 없어요</p>'}</div>
        ${!hit && !all && rest.length > shown ? `<button class="btn ad-more" data-all>나머지 ${rest.length - shown}명</button>` : ''}`;
      const inp = box.querySelector('.ad-find');
      inp.oninput = () => { q = inp.value.trim(); const at = inp.selectionStart; api.redraw(); Promise.resolve().then(() => { const n = box.querySelector('.ad-find'); n.focus(); n.setSelectionRange(at, at); }); };
      const allB = box.querySelector('[data-all]'); if (allB) allB.onclick = () => { all = true; api.redraw(); };
      box.querySelectorAll('[data-put]').forEach(b => b.onclick = () => lock(async () => {
        const id = +b.dataset.put, name = byId.get(id).name; b.setAttribute('aria-busy', 'true');
        const undo = await putIn(ds, wp, k, id, !!(v && v.n), name); if (undo === false) { b.removeAttribute('aria-busy'); return; }
        if (undo === 'full' || undo === 'in') { list = null; await A.render({ keep: true }); if (!D.wide()) api.redraw(); A.toast(undo === 'in' ? `${name}님은 이미 들어가 있어요` : '다른 사람이 먼저 들어갔어요', true); return; }
        const last = !v || v.n <= 1;
        await reread(ds); list = null;
        if (last && !D.wide()) api.close();
        await A.render({ keep: true });
        if (!last && !D.wide()) api.redraw();
        if (last && D.wide()) nextVac();
        D.say(putMsg, undo && (async () => { const ok = await undo(); await refresh(ds); if (ok) A.toast('되돌렸어요'); else A.toast('되돌리지 못했어요', true); D.repane(); }));
      }));
      box.querySelectorAll('[data-ok],[data-no]').forEach(b => b.onclick = () => lock(async () => {
        const ok = 'ok' in b.dataset, a = apps.find(x => String(x.appId) === (b.dataset.ok || b.dataset.no)); b.setAttribute('aria-busy', 'true');
        if (!ok && !await A.confirm({ title: `${a.name}님 신청을 거절할까요?`, ok: '거절하기', danger: true })) { b.removeAttribute('aria-busy'); return; }
        list = null; const msg = await answer(a, ds, wp, ok); if (!msg) { api.redraw(); return; }
        const left = D.vacs(ds, wp).find(x => x.k === k); if (ok && !(left && left.n) && !D.wide()) api.close(); else if (!D.wide()) api.redraw();
        A.toast(msg);
      }));
    });
  };
  // 넓은 화면: 하나를 끝내면 다음 빈자리가 오른쪽에 떠요
  function nextVac() { const v = last && [...last.today, ...last.later].find(x => x.n); if (v && D.page === 'todo') { mark(`fill|${v.ds}|${v.wp}|${v.k}`); D.fill(v.ds, v.wp, v.k); } }
  let last = null;
  const mark = key => document.querySelectorAll('#screen [data-key]').forEach(b => b.classList.toggle('sel', b.dataset.key === key));
  const openVac = b => { const [, ds, wp, k] = b.dataset.key.split('|'); mark(b.dataset.key); D.fill(ds, wp, k); };

  // ── 대타 칸: 다른 사람을 넣거나 글을 지워요 ──
  D.swapPane = async x => {
    let list = null, q = '';
    const key = 'swap|' + x.id; mark(key);
    D.panel(key, `${A.fmtShort(x.date)} ${x.wp} 대타`, async (box, api) => {
      if (!list) { box.innerHTML = '<div class="tl-load"><span class="spin"></span></div>'; const [l, cm] = await Promise.all([pool(x.date, x.wp, 'd'), A.store.comments([x.id])]); if (!l) { failPane(box, api); return; } list = l.filter(c => c.id !== Number(x.requesterId)); list.cm = cm[x.id] || []; }
      const rows = (q ? list.filter(c => A.nameHit(c.name, q)) : list.filter(c => c.grp < 2 && !c.other.length && !c.at.length)).slice(0, 14);
      box.innerHTML = `<div class="ad-swh">${A.avatar({ name: x.requesterName, id: x.requesterId })}<div><b>${A.esc(x.requesterName)}님</b>${x.reason ? `<span>${esc(x.reason)}</span>` : ''}</div></div>
        ${list.cm.length ? `<div class="ad-cms">${list.cm.map(c => `<p><b>${A.nm(c.authorName)}</b> ${esc(c.body)}</p>`).join('')}</div>` : ''}
        <h3 class="ad-gh">대신 넣기</h3><input class="fld ad-find" type="search" placeholder="이름, 초성 검색" aria-label="이름 찾기" autocomplete="off" value="${esc(q)}">
        ${rows.map(c => personRow(c, `<button class="btn sm hit" data-put="${c.id}">넣기</button>`)).join('') || `<p class="tl-none">${q ? '검색 결과가 없어요' : '희망한 사람이 없어요'}</p>`}
        <div class="ad-foot"><button class="btn sm hit" data-go>대타 글 보기</button><button class="btn sm hit danger" data-del>글 지우기</button></div>`;
      const inp = box.querySelector('.ad-find'); inp.oninput = () => { q = inp.value.trim(); const at = inp.selectionStart; api.redraw(); Promise.resolve().then(() => { const n = box.querySelector('.ad-find'); n.focus(); n.setSelectionRange(at, at); }); };
      box.querySelector('[data-go]').onclick = () => { api.close(); A.go('swaps'); };
      box.querySelector('[data-del]').onclick = () => lock(async () => { if (!await A.confirm({ title: '이 대타 글을 지울까요?', text: `근무는 ${x.requesterName}님에게 그대로 남아요.`, ok: '지우기', danger: true })) return; if (await A.api.rpc('cancel_sub', { p_staff_id: me().id, p_request_id: x.id }) === false) return; api.close(); await refresh(x.date); A.toast('대타 글을 지웠어요'); });
      box.querySelectorAll('[data-put]').forEach(b => b.onclick = () => lock(async () => {
        const c = list.find(y => y.id === +b.dataset.put); b.setAttribute('aria-busy', 'true');
        let shut = false;
        const done = await A.twice.put({ ds: x.date, wp: x.wp, id: c.id, name: c.name, start: x.start, end: x.end, except: x.shiftId, timed: true, after: true, write: async (st, en, plain) => {
          if (plain && !await A.confirm({ title: `${x.requesterName}님 대신 ${c.name}님을 넣을까요?`, ok: '넣기' })) return false;
          if (await A.api.rpc('cancel_sub', { p_staff_id: me().id, p_request_id: x.id }) === false) return false; shut = true;
          return A.api.rpc('admin_update_shift', { p_admin_id: me().id, p_shift_id: Number(x.shiftId), p_start: st, p_end: en, p_assignee: c.id, p_guest: null }); } });
        if (!done) { b.removeAttribute('aria-busy'); if (shut) await refresh(x.date); return; }
        api.close(); await refresh(x.date); A.toast(done.left || done.half ? A.twice.said(done, c.name, x.wp) : `${c.name}님으로 바꿨어요`);
      }));
    });
  };

  // ── 같은 날 두 매장 칸: 한 매장만 남기거나 시간을 나눠 적어요 ──
  D.twicePane = (ds, id, name) => {
    const key = `twice|${id}|${ds}`; mark(key);
    D.panel(key, `${A.fmtShort(ds)} ${name}님`, async (box, api) => {
      const [ok] = await Promise.all([A.store.ensure(ds, ds), A.store.ensureLook(ds)]); if (!ok) { failPane(box, api); return; }
      const l = A.twice.places(ds, id), mine = l.filter(p => p.edit), fin = async (msg, undo) => { api.close(); await refresh(ds); D.say(msg, undo && (async () => { const ok = await undo(); await refresh(ds); if (ok) A.toast('되돌렸어요'); else A.toast('되돌리지 못했어요', true); })); };
      box.innerHTML = `${l.map((p, i) => `<div class="lrow ad-ac"><img class="ad-lg" src="${A.logo(p.wp)}" alt=""><span class="lm"><span class="lt">${esc(A.storeName(p.wp))}</span>${p.start ? `<span class="ls">${esc(p.start)}${p.end ? `~${esc(p.end)}` : ''}</span>` : ''}</span>${!p.edit ? '' : mine.length > 1 ? `<button class="btn sm hit" data-only="${i}" aria-label="${esc(p.wp)}만 남기기">여기만 남기기</button>` : `<button class="btn sm hit" data-out aria-label="${esc(p.wp)}에서 빼기">빼기</button>`}</div>`).join('')}
        <div class="ad-foot"><button class="btn sm hit" data-div>시간 나눠 적기</button></div>`;
      box.querySelectorAll('[data-only]').forEach(b => b.onclick = () => lock(async () => { const w = l[+b.dataset.only].wp; b.setAttribute('aria-busy', 'true'); const r = await A.twice.keep(ds, id, w, l); if (!r) { b.removeAttribute('aria-busy'); return; } await fin(r.left ? `${r.left}에서는 빼지 못했어요` : `${A.storeName(w)}만 남겼어요`, r.undo); }));
      const o = box.querySelector('[data-out]'); if (o) o.onclick = () => lock(async () => { o.setAttribute('aria-busy', 'true'); const r = await A.twice.keep(ds, id, null, l); if (!r) { o.removeAttribute('aria-busy'); return; } await fin(`${name}님을 뺐어요`, r.undo); });
      box.querySelector('[data-div]').onclick = () => lock(async () => { if (await A.twice.divide(ds, id, name)) await fin('시간을 적었어요'); });
    });
  };

  // ── 확정 안 한 야간 칸 ──
  D.nightsPane = o => {
    const key = 'nights|' + o.id; mark(key);
    D.panel(key, '확정 안 한 야간', box => {
      const list = (last && last.id === o.id ? last : o).nights;
      box.innerHTML = list.map(n => `<button class="lrow ad-nq" data-n="${n.id}">${dateBox(n.date)}<span class="lm"><span class="lt">${A.parse(n.date).getMonth() + 1}월 ${esc(n.wp)} 야간</span><span class="ls">가능 ${n.yes.length}명</span></span>${I.chev}</button>`).join('') || '<p class="tl-none">모두 확정했어요</p>';
      box.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { const n = list.find(x => String(x.id) === b.dataset.n); X.openNightFix(n, { yes: n.yes.map(a => a.staff_name), ids: n.yes.map(a => a.staff_id), no: 0 }); });
    });
  };
  // ── 쉬는 중 · 로그인 막힘 ── 미제출 아래에 접어 둬요. 막힌 사람은 누르면 한 사람 창. 골라서 알림을 보내거나 퇴사 처리 (팀 관리자는 팀에서 빼기). 근무표의 희망 창도 같이 써요
  let restOpen = false;
  const restBox = o => restHtml(o.rest) + (!o.block.length ? '' : `<details class="ad-rest"><summary>로그인 막힘 <span>${o.block.length}명</span>${I.down}</summary>${o.block.slice().sort((a, b) => coll.compare(a.name, b.name)).map(p => `<button class="ad-rk" data-bk="${p.id}">${A.avatar(p)}<span>${A.nm(p.name)}</span><small>${esc(X.loginTag(p))}</small></button>`).join('')}</details>`);
  const restHtml = l => !l.length ? '' : `<details class="ad-rest" data-rest${restOpen ? ' open' : ''}><summary>쉬는 중 <span>${l.length}명</span>${I.down}</summary>
    <label class="ad-rk all"><input type="checkbox" data-rall>모두 고르기</label>${l.slice().sort((a, b) => coll.compare(a.name, b.name)).map(p => `<label class="ad-rk"><input type="checkbox" data-rk="${p.id}">${A.avatar(p)}<span>${A.nm(p.name)}</span></label>`).join('')}
    <div class="ad-ra">${D.has.notice ? '<button class="btn" data-rnote disabled>알림 보내기</button>' : ''}<button class="btn danger" data-rout disabled>${A.isSuper() ? '퇴사 처리' : '팀에서 빼기'}</button></div></details>`;
  function bindRest(box, o, team, close) {
    const l = o.rest; box.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => { if (A.teamsLive) A.useTeam(team); close(); X.openStaff(o.block.find(p => String(p.id) === b.dataset.bk), A.store.staff()); });
    const d = box.querySelector('[data-rest]'); if (!d) return; d.ontoggle = () => { restOpen = d.open; };
    const all = d.querySelector('[data-rall]'), cs = [...d.querySelectorAll('[data-rk]')], got = () => cs.filter(c => c.checked).map(c => l.find(p => String(p.id) === c.dataset.rk));
    const paint = () => { const n = got().length; all.checked = n === cs.length; all.indeterminate = n > 0 && n < cs.length; d.querySelectorAll('.ad-ra .btn').forEach(b => { b.disabled = !n; }); };
    all.onchange = () => { cs.forEach(c => { c.checked = all.checked; }); paint(); }; cs.forEach(c => { c.onchange = paint; });
    const go = (sel, fn) => { const b = d.querySelector(sel); if (b) b.onclick = () => { const p = got(); if (A.teamsLive) A.useTeam(team); close(); fn(p); }; };
    go('[data-rnote]', D.notice); go('[data-rout]', D.outMany);
  }
  Object.assign(D, { restBox, bindRest });
  // ── 희망 미제출 칸 ──
  D.missPane = o => {
    const key = 'miss|' + o.id; mark(key);
    D.panel(key, `${o.name} 희망 미제출`, box => {
      const now = last && last.id === o.id ? last : o, l = now.missing.slice().sort((a, b) => coll.compare(a.name, b.name));
      box.innerHTML = `<p class="ad-vh"><b>${l.length}명</b><span>제출 ${now.sent}/${now.total}</span></p>${A.features && A.features.v2db && o.st.submit_open && l.length ? '<button class="btn lg primary" data-rm>다시 알림 보내기</button>' : ''}<p class="ad-names">${l.map(p => `<span>${A.nm(p.name)}</span>`).join('')}</p>${restBox(now)}`;
      bindRest(box, now, o.id, () => { if (!D.wide()) D.pane().sheet.close(); });
      const b = box.querySelector('[data-rm]'); if (b) b.onclick = () => X.withBusy(b, async () => {
        const n = await X.remind(o.ym, o.id); if (n === false) return;
        A.toast(`${typeof n === 'number' ? n : l.length}명에게 알림을 보냈어요`);
      });
    });
  };

  // ── 할 일 화면 ──
  const sec = (id, title, aside, body) => body ? `<section class="ad-s" id="ad-${id}"><div class="ad-sh"><h2>${title}</h2>${aside ? `<span>${aside}</span>` : ''}</div>${body}</section>` : '';
  const vacRow = v => { const a = v.apps[0], key = `fill|${v.ds}|${v.wp}|${v.k}`;
    return `<div class="lrow ad-v" data-key="${esc(key)}"><button class="ad-hit" data-vac aria-label="${esc(D.kindName(v.wp, v.k))} ${v.n}자리 채우기"></button><img class="ad-lg" src="${A.logo(v.wp)}" alt=""><span class="lm"><span class="lt">${esc(D.kindName(v.wp, v.k))} <b class="red">${v.n ? v.n + '자리' : '부족'}</b></span><span class="ls">${a ? `${esc(a.name)}님${v.apps.length > 1 ? ` 외 ${v.apps.length - 1}명` : ''} 신청` : `${v.have}${v.need != null ? `/${v.need}` : ''}명`}</span></span>${a && v.apps.length === 1 ? `<button class="btn ink ad-up" data-quick="${a.appId}" aria-label="${esc(a.name)}님 신청 수락">수락</button>` : `<button class="btn ink ad-up" data-vac tabindex="-1" aria-hidden="true">${a ? '고르기' : '채우기'}</button>`}</div>`; };
  const pill = v => `<button class="ad-pill" data-key="${esc(`fill|${v.ds}|${v.wp}|${v.k}`)}" data-vac><img src="${A.logo(v.wp)}" alt="">${esc(D.kindName(v.wp, v.k))} <b class="red">${v.n || '부족'}</b>${v.apps.length ? `<small>신청 ${v.apps.length}</small>` : ''}</button>`;
  function body(o) {
    const byDay = {}; o.later.forEach(v => (byDay[v.ds] = byDay[v.ds] || []).push(v));
    const later = o.apps.filter(a => a.v.ds !== A.today());
    const line = (key, title, sub, right, attr) => `<button class="lrow ad-ln" data-key="${key}" ${attr}><span class="lm"><span class="lt">${title}</span>${sub ? `<span class="ls">${sub}</span>` : ''}</span>${right}${I.chev}</button>`;
    const left = sec('today', '오늘', A.fmt(A.today()), o.today.map(vacRow).join('') || '<p class="ad-ok">빈자리 없음</p>')
      + sec('twice', '같은 날 두 매장', o.twice.length ? `${o.twice.length}건` : '', o.twice.map(x => `<button class="lrow ad-ap" data-key="twice|${x.key}" data-two>${dateBox(x.ds)}<span class="lm"><span class="lt">${A.nm(x.name)}</span><span class="ls">${A.ymOf(x.ds) === A.ymOf(A.today()) ? '' : `${+x.ds.slice(5, 7)}월 `}${esc([...new Set(x.l.map(p => A.storeName(p.wp)))].join(', '))}</span></span>${I.chev}</button>`).join(''))
      + sec('week', '이번 주 빈자리', o.laterN ? `${o.laterN}자리` : '', Object.keys(byDay).sort().map(ds => `<div class="ad-day">${dateBox(ds)}<div class="ad-pills">${byDay[ds].map(pill).join('')}</div></div>`).join(''))
      + sec('reply', '신청과 대타', later.length + o.swaps.length ? `${later.length + o.swaps.length}건` : '', [...later.map(a => [a.v.ds, `<div class="lrow ad-ap">${dateBox(a.v.ds)}<span class="lm"><span class="lt">${A.esc(a.name)}님 신청</span><span class="ls">${esc(D.kindName(a.v.wp, a.v.k))}</span></span><span class="la"><button class="btn sm hit ghost" data-app="${a.appId}" data-y="0">거절</button><button class="btn sm hit" data-app="${a.appId}" data-y="1">수락</button></span></div>`]),
        ...o.swaps.map(x => [x.date, `<button class="lrow ad-ap" data-key="swap|${x.id}" data-swap="${x.id}">${dateBox(x.date)}<span class="lm"><span class="lt">${A.esc(x.requesterName)}님 대타</span><span class="ls">${esc(x.wp)}${x.reason ? `, ${esc(x.reason)}` : ''}</span></span>${I.chev}</button>`])].sort((a, b) => a[0].localeCompare(b[0])).map(x => x[1]).join(''));
    const ready = sec('month', `${o.name} 준비`, o.stage.k === 'open' ? '공개됨' : '', [
        o.late ? line('', `<b class="red">${A.unit.name(o.late.starts, o.id)} 공개 전</b>`, '시작함', '', 'data-late') : '',
        o.st.submit_open ? line('miss|' + o.id, `희망 미제출 ${o.missing.length}명`, `${o.sent}/${o.total} 제출${o.until ? `, ${D.ddayText(o.until)}` : ''}`, '', 'data-miss') : '',
        o.stage.k === 'make' ? line('', o.lack ? `모자란 자리 ${o.lack}` : '근무표 짜기', '공개 전', '', 'data-sched') : o.stage.k === 'none' ? line('', '희망 받기 전', '', '', 'data-sched') : '',
        o.nights.length ? line('nights|' + o.id, `확정 안 한 야간 ${o.nights.length}일`, '', '', 'data-nights') : ''].join('')), right = (o.per ? '' : ready) + sec('acct', '계정', '', o.locked.map(p => `<div class="lrow ad-ac">${A.avatar(p)}<span class="lm"><span class="lt">${A.nm(p.name)}</span><span class="ls red">잠김${A.store.isTwin(p.id) ? ', 같은 이름 있음' : ''}</span></span><button class="btn sm hit" data-unlock="${p.id}" aria-label="${esc(p.name)}님 잠금 풀기">잠금 풀기</button></div>`).join('')
        + o.waiting.map(p => `<div class="lrow ad-ac">${A.avatar(p.name)}<span class="lm"><span class="lt">${A.nm(p.name)}</span><span class="ls">팀 없음</span></span><button class="btn sm hit" data-join="${p.id}" aria-label="${esc(p.name)}님을 팀에 넣기">팀에 넣기</button></div>`).join(''));
    return `<div class="ad-cols2"><div>${o.per ? ready : ''}${left}</div><div>${right}</div></div>`;
  }
  function bind(root, o) {
    root.querySelectorAll('[data-vac]').forEach(b => b.onclick = () => openVac(b.closest('[data-key]')));
    root.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => lock(async () => { const a = o.apps.find(x => String(x.appId) === b.dataset.quick); b.setAttribute('aria-busy', 'true'); const msg = await answer(a, a.v.ds, a.v.wp, true); if (msg) A.toast(msg); else b.removeAttribute('aria-busy'); }));
    root.querySelectorAll('[data-app]').forEach(b => b.onclick = () => lock(async () => { const a = o.apps.find(x => String(x.appId) === b.dataset.app), ok = b.dataset.y === '1'; b.setAttribute('aria-busy', 'true'); if (!ok && !await A.confirm({ title: `${a.name}님 신청을 거절할까요?`, ok: '거절하기', danger: true })) { b.removeAttribute('aria-busy'); return; } const msg = await answer(a, a.v.ds, a.v.wp, ok); if (msg) A.toast(msg); else b.removeAttribute('aria-busy'); }));
    root.querySelectorAll('[data-two]').forEach(b => b.onclick = () => { const x = o.twice.find(y => 'twice|' + y.key === b.dataset.key); D.twicePane(x.ds, x.id, x.name); });
    root.querySelectorAll('[data-swap]').forEach(b => b.onclick = () => D.swapPane(o.swaps.find(x => String(x.id) === b.dataset.swap)));
    root.querySelectorAll('[data-miss]').forEach(b => b.onclick = () => D.missPane(o));
    root.querySelectorAll('[data-nights]').forEach(b => b.onclick = () => D.nightsPane(o));
    root.querySelectorAll('[data-sched]').forEach(b => b.onclick = () => D.go('sched', { ym: o.ym, sel: null, ...(D.isAll() ? { team: o.id } : {}) }));
    root.querySelectorAll('[data-late]').forEach(b => b.onclick = () => jumpTo(o, 'late'));
    root.querySelectorAll('[data-unlock]').forEach(b => b.onclick = () => lock(async () => { const p = o.locked.find(x => String(x.id) === b.dataset.unlock); b.setAttribute('aria-busy', 'true'); if (await A.api.rpc('admin_unlock_staff', { p_admin_id: me().id, p_target_id: Number(p.id) }) === false) { b.removeAttribute('aria-busy'); return; } await refresh(null, true); A.toast(`${p.name}님 잠금을 풀었어요`); }));
    root.querySelectorAll('[data-join]').forEach(b => b.onclick = () => lock(async () => { const p = o.waiting.find(x => String(x.id) === b.dataset.join); if (await X.setMember(o.id, p.id, 'staff') === false) return; await refresh(null, true); A.toast(`${p.name}님을 넣었어요`); }));
  }
  D.pages.todo = {
    async render(box) {
      const got = await D.summary({ teams: [A.teamId()] }), o = got && got[0]; last = o || null; if (!o) { box.innerHTML = D.failBox(); D.bindFail(box); return; }
      box.innerHTML = `<div class="ad-sc" data-keep="todo">${D.wide() ? `<header class="ad-h"><h1>할 일</h1></header>` : ''}${body(o)}</div>`;
      bind(box, o);
    },
    attached(root) {
      const to = D.jump; D.jump = null;
      if (to) { const s = root.querySelector('#ad-' + to); if (s) s.scrollIntoView({ block: 'start' }); if (to === 'hope' && last) { D.missPane(last); return; } }
      if (D.wide() && !D.pane() && last) { const v = [...last.today, ...last.later].find(x => x.n); if (v) { mark(`fill|${v.ds}|${v.wp}|${v.k}`); D.fill(v.ds, v.wp, v.k); } }
      else if (D.sel) mark(D.sel);
    },
  };

  // ── 모든 팀 (최종 관리자) ──
  const logos = o => `<span class="ad-lgs">${o.wps.slice(0, 4).map(w => `<img src="${A.logo(w)}" alt="">`).join('')}</span>`;
  const whereText = o => { const by = {}; (o.top.go === 'today' ? o.today : []).forEach(v => { by[D.kindName(v.wp, v.k)] = (by[D.kindName(v.wp, v.k)] || 0) + (v.n || 1); }); return Object.entries(by).map(([k, n]) => `${k} ${n}`).join(', '); };
  const stageBar = o => { const i = { none: -1, hope: 0, make: 1, open: 3 }[o.stage.k]; return `<span class="ad-stp" aria-hidden="true">${[0, 1, 2].map(n => `<i class="${n < i ? 'done' : n === i ? 'now' : ''}"></i>`).join('')}</span>`; };
  let sums = [];
  const jumpTo = (o, to) => { const s = to === 'sched' || to === 'late'; D.jump = s ? null : to; D.go(s ? 'sched' : 'todo', { ...(D.isAll() || to !== 'late' ? { team: o.id } : {}), sel: null, ...(s ? { ym: to === 'late' ? o.late.starts : o.ym } : {}) }); };
  // 팀이 셋을 넘으면 한 팀이 두 줄. 다섯 팀까지 한 화면에 들어와요
  function teamLine(o) {
    const more = [o.top.go !== 'twice' && o.twice.length ? `같은 날 두 매장 ${o.twice.length}` : '', o.top.go !== 'week' && o.laterN ? `이번 주 ${o.laterN}` : '', o.top.go !== 'reply' && o.apps.length + o.swaps.length ? `신청과 대타 ${o.apps.length + o.swaps.length}` : '', `${o.name} ${o.stage.text}`].filter(Boolean); if (o.per) more.unshift(more.pop());
    return `<div class="ad-tl1${o.top.red ? ' red' : ''}"><button class="ad-hit" data-t="${o.id}" data-j="${o.top.go}" aria-label="${esc(o.team.name)} ${esc(o.top.text)} ${o.top.n}"></button>${logos({ ...o, wps: o.wps.slice(0, 3) })}<span class="lm"><b>${A.nm(o.team.name)}</b><span class="h">${esc(o.top.text)} ${o.top.n}</span><small>${more.map(x => `<span>${esc(x)}</span>`).join('')}</small></span><button class="more ad-up" data-tset="${o.id}" aria-label="${esc(o.team.name)} 설정">${I.more}</button></div>`;
  }
  function teamCard(o) {
    const rows = [
      o.top.go !== 'twice' && o.twice.length ? ['twice', '같은 날 두 매장', o.twice.length] : null,
      o.top.go !== 'week' && o.laterN ? ['week', '이번 주 빈자리', o.laterN] : null,
      o.top.go !== 'reply' && o.apps.length + o.swaps.length ? ['reply', '신청과 대타', o.apps.length + o.swaps.length] : null,
      o.top.go !== 'acct' && o.locked.length ? ['acct', '잠긴 계정', o.locked.length] : null].filter(Boolean);
    const calm = o.top.rank === 9;
    return `<section class="ad-t${calm ? ' calm' : ''}"><div class="ad-th">${logos(o)}<h2>${A.nm(o.team.name)}</h2><button class="more" data-tset="${o.id}" aria-label="${esc(o.team.name)} 설정">${I.more}</button></div>
      <button class="ad-top${o.top.red ? ' red' : ''}" data-t="${o.id}" data-j="${o.top.go}"><span>${esc(o.top.text)}${whereText(o) ? `<small>${esc(whereText(o))}</small>` : ''}</span><b>${o.top.n}</b>${I.chev}</button>
      ${rows.map(([k, t, n]) => `<button class="ad-tr" data-t="${o.id}" data-j="${k}"><span>${t}</span><b>${n}</b>${I.chev}</button>`).join('')}
      <button class="ad-tr st" data-t="${o.id}" data-j="sched"><span>${o.name} ${esc(o.stage.text)}</span>${o.stage.note ? `<em>${esc(o.stage.note)}</em>` : ''}${stageBar(o)}${I.chev}</button></section>`;
  }
  // 넓은 화면: 팀은 줄, 할 일은 칸. 칸을 누르면 오른쪽에서 바로 끝내요
  function teamTable() {
    const cell = (o, j, n, red) => n ? `<button class="ad-tc${red ? ' red' : ''}" data-brief="${o.id}" data-j="${j}">${n}</button>` : '<span class="ad-tc none">0</span>';
    return `<table class="ad-tb"><thead><tr><th>팀</th><th class="r">오늘 빈자리</th><th class="r">이번 주</th><th class="r">신청과 대타</th><th class="r">잠긴 계정</th><th>${sums.some(o => o.per) ? '다음 근무' : '다음 달'}</th><th></th></tr></thead><tbody>${sums.map(o => `<tr data-key="brief|${o.id}"><td><button class="ad-tn" data-brief="${o.id}">${logos(o)}<b>${A.nm(o.team.name)}${o.twice.length ? `<small>두 매장 ${o.twice.length}</small>` : ''}</b></button></td><td class="r">${cell(o, 'today', o.todayN, true)}</td><td class="r">${cell(o, 'week', o.laterN)}</td><td class="r">${cell(o, 'reply', o.apps.length + o.swaps.length)}</td><td class="r">${cell(o, 'acct', o.locked.length)}</td><td><button class="ad-tst" data-t="${o.id}" data-j="sched">${stageBar(o)}<span>${o.per ? `<small class="ad-per">${o.name}</small>` : o.name + ' '}${esc(o.stage.text)}</span>${o.stage.note ? `<em>${esc(o.stage.note)}</em>` : ''}</button></td><td class="r"><button class="more" data-tset="${o.id}" aria-label="${esc(o.team.name)} 설정">${I.more}</button></td></tr>`).join('')}</tbody></table>`;
  }
  // 매장마다 오늘부터 이레. 칸을 누르면 오른쪽에 그날 나오는 사람과 채울 사람
  function weekTable() {
    const days = Array.from({ length: 7 }, (_, i) => D.addDays(A.today(), i)), rows = sums.slice().sort((a, b) => a.id - b.id).flatMap(o => o.wps.flatMap(w => (A.hasNight(w) ? ['d', 'n'] : ['d']).map(k => [w, k])));
    const cell = (ds, w, k) => { const i = A.store.day(ds, w), n = k === 'n'; if (i.closed || (n && !i.night)) return '<td class="off"></td>';
      const h = n ? i.night.members.filter(m => !m.short).length : new Set(i.shifts.map(s => s.staffId ?? 'g' + s.name)).size, v = D.vacs(ds, w).find(x => x.k === k), l = v ? v.n : 0, key = `fill|${ds}|${w}|${k}`; if (!h && !l) return '<td class="off"></td>';
      return `<td><button data-key="${esc(key)}" data-wk class="${l ? 'red' : ''}" aria-label="${A.fmtShort(ds)} ${esc(D.kindName(w, k))} ${h}명${l ? `, 빈자리 ${l}` : ''}">${h}${l ? `<small>-${l}</small>` : ''}</button></td>`; };
    return `<div class="ad-sh wk7"><h2>출근 예정</h2></div><table class="ad-tb wk7"><thead><tr><th></th>${days.map((ds, i) => `<th class="${dcls(ds)}">${i ? `${dn(ds)} ${dw(ds)}` : '오늘'}</th>`).join('')}</tr></thead><tbody>${rows.map(([w, k]) => `<tr><th scope="row"><span><img class="ad-lg" src="${A.logo(w)}" alt="">${esc(D.kindName(w, k))}</span></th>${days.map(ds => cell(ds, w, k)).join('')}</tr>`).join('')}</tbody></table>`;
  }
  D.brief = (o, j) => {
    const key = 'brief|' + o.id; mark(key); last = o;
    D.panel(key, o.team.name, box => {
      const x = sums.find(s => s.id === o.id) || o; last = x;
      box.innerHTML = body(x); bind(box, x);
      if (j) { const s = box.querySelector('#ad-' + j); if (s) { s.scrollIntoView({ block: 'start' }); j = null; } }
    }, { stay: true, actions: [{ label: '팀 화면으로', onClick: () => jumpTo(o, 'todo') }, { label: '근무표', kind: 'primary', onClick: () => jumpTo(o, 'sched') }] });
  };
  D.pages.teams = {
    async render(box) {
      const got = await D.summary(); sums = got || []; if (!got) { D.sideEmpty = null; box.innerHTML = D.failBox(); D.bindFail(box); return; }
      sums.sort((a, b) => a.top.rank - b.top.rank || (b.todayN - a.todayN) || a.id - b.id);
      const w = D.wide(), add = `<button class="btn${w ? '' : ' lg'}" data-tadd>${I.plus}팀 만들기</button>`;
      box.innerHTML = `<div class="ad-sc" data-keep="teams">${w ? `<header class="ad-h"><h1>모든 팀</h1><span class="ad-h-d">${A.fmt(A.today())}</span>${D.has.addTeam ? add : ''}</header>${teamTable()}${sums.length < 6 ? weekTable() : ''}` : `${sums.map(sums.length > 2 ? teamLine : teamCard).join('')}${D.has.addTeam ? `<div class="ad-tadd">${add}</div>` : ''}`}</div>`;
      box.querySelectorAll('[data-t]').forEach(b => b.onclick = () => jumpTo(sums.find(o => o.id === +b.dataset.t), b.dataset.j));
      box.querySelectorAll('[data-brief]').forEach(b => b.onclick = () => D.brief(sums.find(o => o.id === +b.dataset.brief), b.dataset.j));
      box.querySelectorAll('[data-tset]').forEach(b => b.onclick = () => D.teamSet(+b.dataset.tset));
      box.querySelectorAll('[data-wk]').forEach(b => b.onclick = () => openVac(b));
      D.sideEmpty = () => { if (sums[0]) D.brief(sums.find(o => last && o.id === last.id) || sums[0]); };
      const ab = box.querySelector('[data-tadd]'); if (ab) ab.onclick = () => D.teamAdd();
    },
    attached() { if (D.wide() && !D.pane() && sums[0]) D.brief(sums[0]); else if (D.sel) mark(D.sel); },
  };

  // ── 팀 설정: 여기에만 있어요 ──
  const teamList = async () => { const s = me(), r = await A.api.direct('admin_teams', { p_admin_id: s.id, p_pin: s.pin }); if (r.error) { A.toast(r.text, true); return []; } return r.data || []; };
  D.teamSet = async id => {
    const t = (await teamList()).find(x => x.id === id); if (!t) return;
    const admins = A.store.everyone().filter(p => A.store.roleIn(p, id) === 'admin'), row = (k, a, b) => `<button class="menu-row mr2" data-m="${k}"><span class="mr-t"><b>${a}</b><small>${esc(b)}</small></span>${I.chev}</button>`;
    A.sheet({ title: t.name, html: `<div class="menu-list">${row('info', '이름과 주소', t.is_home ? 'moetable.com' : t.slug ? 'moetable.com/' + t.slug : '주소 없음')}${row('adm', '관리자', admins.map(p => p.name).join(', ') || '없음')}${row('store', '매장', (t.stores || []).join(', ') || '없음')}${A.unit.live() ? row('unit', '제출 단위', A.unitText(id)) : ''}${row('ppl', '직원', `${t.members}명`)}</div>`,
      onOpen: (el, close) => el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { close(); const m = b.dataset.m; if (m === 'unit') A.unitSheet(t, () => refresh(null, true)); else if (m === 'info') X.openTeam(t); else if (m === 'ppl') D.go('people', { team: id }); else if (m === 'adm') teamAdmins(t); else teamStores(t); }) });
  };
  function teamAdmins(t) {
    const list = A.store.everyone().filter(p => A.store.roleIn(p, t.id) === 'admin');
    A.sheet({ title: `${t.name} 관리자`, html: `<div>${list.map(p => `<div class="lrow ad-ac">${A.avatar(p)}<span class="lm"><span class="lt">${A.nm(p.name)}</span></span><button class="btn sm hit" data-off="${p.id}">직원으로</button></div>`).join('') || '<p class="tl-none">관리자가 없어요</p>'}</div>${A.staffPick({ staff: A.store.everyone().filter(p => A.store.roleIn(p, t.id) !== 'admin' && !p.is_admin), attr: 'data-f="who"', label: '관리자로 정하기', note: p => A.store.roleIn(p, t.id) ? '' : '다른 팀' })}`,
      onOpen: (el, close) => { A.bindStaffPick(el); el.querySelectorAll('[data-off]').forEach(b => b.onclick = async () => { const p = list.find(x => String(x.id) === b.dataset.off); if (!await A.confirm({ title: `${p.name}님을 직원으로 바꿀까요?`, ok: '바꾸기' })) return; if (await X.setMember(t.id, p.id, 'staff') === false) return; close(); await refresh(null, true); A.toast(`${p.name}님을 직원으로 바꿨어요`); }); },
      actions: [{ label: '취소' }, { label: '관리자로', kind: 'primary', onClick: async (close, el) => { const id = Number(el.querySelector('[data-f="who"]').value), p = A.store.everyone().find(x => Number(x.id) === id); if (!p) { A.toast('직원을 골라 주세요', true); return; } close(); const want = Object.fromEntries(A.teams().map(x => [x.id, A.store.roleIn(p, x.id) || 'none'])); want[t.id] = 'admin'; await X.applyRoles(p, want); } }] });
  }
  function teamStores(t) {
    const list = A.allStores();
    A.sheet({ title: `${t.name} 매장`, html: `<div>${list.map(s => { const own = s.team_id === t.id; return `<div class="lrow ad-ac"><img class="ad-lg" src="${A.logo(s.name)}" alt=""><span class="lm"><span class="lt">${A.nm(s.name)}</span>${own ? '' : `<span class="ls">${esc((A.teamRow(s.team_id) || {}).name || '')}</span>`}</span>${own ? (D.has.addTeam && s.hidden ? `<button class="btn sm hit danger" data-sdel="${esc(s.name)}">지우기</button>` : '') : `<button class="btn sm hit" data-mv="${esc(s.name)}">이 팀으로</button>`}</div>`; }).join('')}</div>`,
      actions: D.has.addTeam ? [{ label: '매장 만들기', onClick: c => { c(); storeAdd(t); } }] : [],
      onOpen: (el, close) => { el.querySelectorAll('[data-sdel]').forEach(b => b.onclick = async () => { const w = b.dataset.sdel; if (!await A.confirm({ title: `${w} 매장을 지울까요?`, text: '근무와 제출이 없는 매장만 지워져요.', ok: '지우기', danger: true })) return; if (await A.api.rpc('admin_delete_store', { p_admin_id: me().id, p_name: w }) === false) return; close(); await refresh(null, true); A.toast(`${w} 매장을 지웠어요`); }); el.querySelectorAll('[data-mv]').forEach(b => b.onclick = async () => { const w = b.dataset.mv; if (!await A.confirm({ title: `${w}${A.josa(w, '을', '를')} ${t.name}으로 옮길까요?`, text: '매장이 가려진 채로 옮겨져요.', ok: '옮기기' })) return; if (await A.api.rpc('admin_set_store_team', { p_admin_id: me().id, p_name: w, p_team: t.id }) === false) return; close(); await refresh(null, true); A.toast(`${w}${A.josa(w, '을', '를')} 옮겼어요`); }); } });
  }
  async function storeAdd(t) {
    const n = await A.prompt({ title: '매장 만들기', label: '이름', maxlength: 10, ok: '만들기', validate: v => !v ? '이름을 입력해 주세요' : A.storeInfo(v) ? '이미 있는 매장이에요' : '' }); if (n === null) return;
    if (await A.api.rpc('admin_add_store', { p_admin_id: me().id, p_team: t.id, p_name: n }) === false) return; await refresh(null, true); A.toast(`${n}${A.josa(n, '을', '를')} 가린 채로 만들었어요`);
  }
  D.teamAdd = async () => {
    const n = await A.prompt({ title: '팀 만들기', label: '이름', maxlength: 20, ok: '만들기', validate: v => v ? '' : '이름을 입력해 주세요' }); if (n === null) return;
    if (await A.api.rpc('admin_add_team', { p_admin_id: me().id, p_name: n }) === false) return; await refresh(null, true); A.toast(`${n}${A.josa(n, '을', '를')} 만들었어요`);
  };
  Object.assign(D, { pool, putIn, dateBox, dcls, mark, refresh, personRow });
}
