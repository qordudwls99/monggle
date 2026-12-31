// 직원 · 매장 · 기록. 창과 쓰기는 31-admin.js 것을 그대로 써요 (openStaff, openStore, openStaffAdd …).
// 직원 표: 여럿 골라 한꺼번에. 묶음은 있는 함수를 한 사람씩 불러요. 하나가 거절되면 몇 명이 안 됐는지 알려요
{
  const A = window.App, I = A.ICON, esc = A.esc, D = A.adm, X = A.adminActs;
  const coll = new Intl.Collator('ko'), me = () => A.session;
  let q = '', tab = 'all', by = 'name', picked = new Set(), more = false, load = {};
  const role = s => s.is_admin ? (A.teamsLive ? '종합 관리자' : '관리자') : D.isAll() ? (A.teams().some(t => A.store.roleIn(s, t.id) === 'admin') ? '팀 관리자' : '') : A.store.roleIn(s) === 'admin' ? '팀 관리자' : '';
  const login = s => X.loginTag(s);
  // 휴대폰 줄에는 일주일 안에 들어온 사람만 (자리가 좁아서). 모두의 가입일은 표와 한 사람 창에
  const hasInfo = () => everyone().some(s => s.joined_at), fresh = s => s.joined_at && Date.now() - Date.parse(s.joined_at) < 7 * 864e5 ? `${X.dayText(s.joined_at)} 가입` : '';
  const teamsOf = s => A.teams().filter(t => A.store.roleIn(s, t.id)).map(t => t.name).join(', ') || '팀 없음';
  const subOn = () => !D.isAll() && A.teamsLive && A.store.hasSubmits(), subText = s => A.store.resting(s) ? '쉬는 중' : A.store.submits(s) ? '켜짐' : '꺼짐';
  // 숨긴 사람: 쉬는 중과, 뺀 사람(모든 팀에서 보면 퇴사). 전체와 수에서는 빼고 이 탭에 모아요. 이름을 치면 어느 탭에서나 나와요
  const hid = s => D.isAll() ? !!(s.teams || []).length && s.teams.every(t => A.store.resting(s, t.id)) : A.store.resting(s);
  let out = [];                                                                 // 뺀 사람 (팀 화면에서만)
  const TABS = [['all', '전체', () => true], ['need', '확인 필요', s => X.need(s)], ['nomy', '메이트유 미연결', s => s.mateyou === false], ['admin', '관리자', s => !!role(s)], ['nosub', '제출 꺼짐', s => subOn() && !A.store.submits(s)], ['none', '팀 없음', s => D.isAll() && A.teamsLive && !(s.teams || []).length && !s.is_admin], ['hid', '숨긴 사람', hid]];
  let from = {};                                                                // 퇴사한 사람이 있던 팀: 번호 → [팀 번호]
  async function days() {                                                       // 이번 달 근무일 (팀 화면에서만)
    load = {}; if (D.isAll()) return; const ym = A.ymOf(A.today()), l = D.daysOf(ym); if (!await A.store.ensure(l[0], l[l.length - 1])) { load = null; return; }   // 못 읽은 것은 「근무 없음」이 아니에요
    l.forEach(ds => D.storesOf(A.teamId()).forEach(w => { const i = A.store.day(ds, w), add = id => { if (id != null) (load[id] = load[id] || new Set()).add(ds); }; i.shifts.forEach(s => add(s.staffId)); if (i.night) i.night.members.forEach(m => add(m.staffId)); }));
  }
  const n = s => !load ? '' : load[s.id] ? load[s.id].size : 0;
  const everyone = () => D.isAll() ? A.store.everyone() : A.store.staff();
  function list() {
    const f = TABS.find(t => t[0] === tab)[2], l = everyone().filter(s => f(s) && (q || tab === 'hid' || !hid(s)) && A.nameHit(s.name, q)), name = (a, b) => coll.compare(String(a.name), String(b.name));
    return l.sort(by === 'join' ? (a, b) => String(b.joined_at || '').localeCompare(String(a.joined_at || '')) || name(a, b) : by === 'days' ? (a, b) => n(b) - n(a) || name(a, b) : by === 'team' ? (a, b) => coll.compare(teamsOf(a), teamsOf(b)) || name(a, b) : name);
  }
  function tableHtml(l) {
    const all = D.isAll(), rest = tab === 'hid', lg = l.some(login), dn = !all && !rest, so = subOn() && !rest, th = (k, t, c = '') => `<th class="${c}"${by === k ? ' aria-sort="ascending"' : ''}><button data-by="${k}">${t}${by === k ? I.down : ''}</button></th>`;
    return `<table class="ad-tb ppl"><thead><tr><th class="ck"><input type="checkbox" data-all aria-label="모두 고르기"${l.length && l.every(s => picked.has(s.id)) ? ' checked' : ''}></th>${th('name', '이름')}${all ? th('team', '팀') : ''}<th>역할</th>${so ? '<th>근무 제출</th>' : ''}<th>메이트유</th>${lg ? '<th>로그인</th>' : ''}${hasInfo() ? th('join', '가입일') : ''}${dn ? th('days', '이달 근무', 'r') : ''}</tr></thead><tbody>${l.map(s => `<tr data-key="st|${s.id}" data-st="${s.id}"><td class="ck"><input type="checkbox" data-ck="${s.id}" aria-label="${esc(s.name)}님 고르기"${picked.has(s.id) ? ' checked' : ''}></td><td><button class="ad-pn1">${A.avatar(s)}<b>${A.nm(s.name)}</b>${all && tab !== 'hid' && hid(s) ? '<small class="dim">쉬는 중</small>' : ''}</button></td>${all ? `<td>${esc(teamsOf(s))}</td>` : ''}<td>${role(s) || '직원'}</td>${so ? `<td>${subText(s) === '켜짐' ? '켜짐' : `<span class="dim">${subText(s)}</span>`}</td>` : ''}<td>${s.mateyou === true ? '연결' : s.mateyou === false ? '<span class="dim">미연결</span>' : ''}</td>${lg ? `<td>${login(s) ? `<span class="${s.locked || s.pp_off ? 'red' : ''}">${login(s)}</span>${s.locked ? `<button class="btn sm hit" data-ul="${s.id}">풀기</button>` : ''}` : ''}</td>` : ''}${hasInfo() ? `<td>${X.dayText(s.joined_at)}</td>` : ''}${dn ? `<td class="r">${n(s) ? n(s) + '일' : ''}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  }
  const goneHtml = l => l.map(s => `<div class="lrow ad-ac ad-gn"><button class="ad-hit" data-gone="${s.id}" aria-label="${esc(s.name)}님"></button>${A.avatar(s)}<span class="lm"><span class="lt">${A.nm(s.name)}</span><span class="ls">${(from[s.id] || []).map(t => esc((A.teamRow(t) || {}).name || '')).join(', ')}</span></span><button class="btn sm hit ad-up" data-re="${s.id}" aria-label="${esc(s.name)}님을 다시 넣기">다시 넣기</button></div>`).join('');
  const rowsHtml = l => l.map(s => `<div class="lrow ad-pr${picked.has(s.id) ? ' on' : ''}">${picking ? `<input type="checkbox" data-ck="${s.id}" aria-label="${esc(s.name)}님 고르기"${picked.has(s.id) ? ' checked' : ''}>` : ''}<button class="ad-hit" data-st="${s.id}" aria-label="${esc(s.name)}님"></button>${A.avatar(s)}<span class="lm"><span class="lt">${A.nm(s.name)}</span><span class="ls">${[D.isAll() ? esc(teamsOf(s)) : '', role(s), D.isAll() && tab !== 'hid' && hid(s) ? '쉬는 중' : '', subOn() && tab !== 'hid' && subText(s) !== '켜짐' ? (A.store.resting(s) ? '쉬는 중' : '제출 꺼짐') : '', s.mateyou === false ? '메이트유 미연결' : ''].filter(Boolean).join(', ') || (n(s) ? `이달 ${n(s)}일` : load && tab !== 'hid' ? '이달 근무 없음' : '')}${fresh(s) ? `, ${fresh(s)}` : ''}</span></span>${s.locked ? `<button class="btn sm hit ad-up" data-ul="${s.id}" aria-label="${esc(s.name)}님 잠금 풀기">잠금 풀기</button>` : login(s) ? `<span class="tag soft">${login(s)}</span>` : ''}</div>`).join('');
  let picking = false;
  D.pages.people = {
    async render(box) {
      const s = me(); await A.store.directory({ fresh: true }); await days();
      const wait = A.teamsLive ? await A.api.direct('admin_waiting', { p_admin_id: s.id, p_pin: s.pin }).then(r => r.data || []) : [];
      const w = D.wide(), ev = everyone(), on = ev.filter(x => !hid(x)); out = !D.isAll() && A.teamPick ? await A.teamPick.removedList() : [];
      const gone = D.isAll() ? A.store.gone() : [], cnt = Object.fromEntries(TABS.map(([k, , f]) => [k, k === 'hid' ? ev.filter(hid).length + gone.length + out.length : on.filter(f).length])); if (!cnt[tab]) tab = 'all';
      if (gone.length) { from = {}; (await Promise.all(A.teams().map(t => A.api.direct('admin_removed', { p_admin_id: s.id, p_pin: s.pin, p_team: t.id }).then(r => (r.data || []).forEach(x => (from[x.id] = from[x.id] || []).push(t.id)))))); }
      const linked = on.filter(x => x.mateyou === true).length, known = on.filter(x => typeof x.mateyou === 'boolean').length;
      const btns = `${D.isAll() ? '' : `<button class="btn${w ? '' : ' sm hit'}" data-add>${I.plus}직원 추가</button>`}<button class="btn${w ? '' : ' sm hit'} icon" data-menu aria-label="더 보기">${I.more}</button>`;
      box.innerHTML = `<div class="ad-sc" data-keep="ppl"><header class="ad-h"><h1>직원 <span>${on.length}</span></h1>${known ? `<span class="ad-h-d">메이트유 연결 ${Math.floor(linked * 100 / known)}%</span>` : '<span class="ad-h-d"></span>'}${btns}</header>
        ${wait.length && !D.isAll() ? `<section class="ad-s"><div class="ad-sh"><h2>팀 없음</h2><span>${wait.length}명</span></div>${wait.map(p => `<div class="lrow ad-ac">${A.avatar(p.name)}<span class="lm"><span class="lt">${A.nm(p.name)}</span></span><button class="btn sm hit" data-join="${p.id}">팀에 넣기</button></div>`).join('')}</section>` : ''}
        <div class="ad-ut" role="tablist">${TABS.filter(([k]) => k === 'all' || cnt[k]).map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-tab="${k}">${l} <span>${cnt[k]}</span></button>`).join('')}</div>
        <div class="ad-fl2"><input class="fld" type="search" data-q placeholder="이름, 초성 검색" aria-label="직원 이름 찾기" autocomplete="off" value="${esc(q)}">${w ? '' : `<button class="btn sm hit" data-pick>${picking ? '고르기 끝' : '여럿 고르기'}</button>`}</div><div data-body></div></div><div class="ad-sel" hidden></div>`;
      const body = box.querySelector('[data-body]'), bar = box.querySelector('.ad-sel');
      const draw = () => {
        const l = list(), CUT = 40, cut = !more && !q && l.length > CUT + 5; body.innerHTML = !l.length ? '' : (tab === 'hid' ? `<h3 class="ad-gh">쉬는 중 <span>${l.length}</span></h3>` : '') + (w ? tableHtml(cut ? l.slice(0, CUT) : l) : rowsHtml(cut ? l.slice(0, CUT) : l)) + (cut ? `<button class="btn ad-more" data-more>나머지 ${l.length - CUT}명</button>` : '');
        // 뺀 사람과 퇴사: 숨긴 사람 탭에서, 또는 이름을 쳤을 때
        const see = p => (tab === 'hid' || (tab === 'all' && q)) && A.nameHit(p.name, q), g = gone.filter(see), o = out.filter(see);
        if (g.length) body.insertAdjacentHTML('beforeend', `<h3 class="ad-gh">퇴사 <span>${g.length}</span></h3>${goneHtml(g)}`); if (o.length) A.teamPick.removed(body, o);
        if (!l.length && !g.length && !o.length) body.innerHTML = '<p class="tl-none">검색 결과가 없어요</p>';
        const gp = id => A.store.gone().find(x => String(x.id) === id);
        body.querySelectorAll('[data-gone]').forEach(b => b.onclick = () => { const p = gp(b.dataset.gone); X.openGone(p, from[p.id] || []); });
        body.querySelectorAll('[data-re]').forEach(b => b.onclick = () => X.withBusy(b, () => { const p = gp(b.dataset.re); return X.rejoin(p, from[p.id] || []); }));
        const m = body.querySelector('[data-more]'); if (m) m.onclick = () => { more = true; draw(); };
        body.querySelectorAll('[data-by]').forEach(b => b.onclick = () => { by = b.dataset.by; draw(); });
        body.querySelectorAll('[data-ck]').forEach(c => c.onclick = e => { e.stopPropagation(); const id = everyone().find(x => String(x.id) === c.dataset.ck).id; if (c.checked) picked.add(id); else picked.delete(id); selBar(); const a = body.querySelector('[data-all]'); if (a) a.checked = l.every(x => picked.has(x.id)); });
        const a = body.querySelector('[data-all]'); if (a) a.onclick = () => { l.forEach(x => a.checked ? picked.add(x.id) : picked.delete(x.id)); draw(); selBar(); };
        body.querySelectorAll('[data-st]').forEach(r => r.onclick = e => { if (e.target.closest('input,[data-ul]')) return; const p = everyone().find(x => String(x.id) === r.dataset.st); if (picking && !w) { r.parentNode.querySelector('[data-ck]').click(); return; } staffPane(p); });
        body.querySelectorAll('[data-ul]').forEach(b => b.onclick = e => { e.stopPropagation(); X.unlock(everyone().find(x => String(x.id) === b.dataset.ul)); });
        D.mark(D.sel);
      };
      const selBar = () => { const l = everyone().filter(p => picked.has(p.id)); bar.hidden = !l.length; if (!l.length) return;
        const un = l.some(p => p.locked) ? [['unlock', '잠금 풀기']] : [];
        const acts = D.isAll() ? [['team', '팀에 넣기'], ...un] : [...(D.has.notice ? [['note', '알림 보내기']] : []), ...(subOn() && l.some(p => A.store.submits(p)) ? [['suboff', '제출 끄기']] : []), ...(subOn() && l.some(p => !A.store.submits(p)) ? [['subon', '제출 켜기']] : []), ...un, ...(A.isSuper() ? [['team', '다른 팀에 넣기']] : []), ...(A.isSuper() && l.every(hid) ? [] : [['out', '팀에서 빼기']])]; if (A.isSuper() && A.teamsLive && l.every(hid)) acts.push(['leave', '퇴사 처리']);
        bar.innerHTML = `<b>${l.length}명</b><div>${acts.map(([k, t]) => `<button class="btn sm hit${k === 'out' || k === 'leave' ? ' danger' : ''}" data-b="${k}">${t}</button>`).join('')}</div><button class="sheet-x" data-clear aria-label="고르기 풀기">${I.x}</button>`;
        bar.querySelector('[data-clear]').onclick = () => { picked.clear(); draw(); selBar(); }; bar.querySelectorAll('[data-b]').forEach(b => b.onclick = () => bulk(b.dataset.b, l)); };
      box.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; more = false; box.querySelectorAll('[data-tab]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); }); draw(); });
      box.querySelector('[data-q]').oninput = e => { q = e.target.value.trim(); draw(); };
      const pk = box.querySelector('[data-pick]'); if (pk) pk.onclick = () => { picking = !picking; if (!picking) picked.clear(); pk.textContent = picking ? '고르기 끝' : '여럿 고르기'; draw(); selBar(); };
      const ad = box.querySelector('[data-add]'); if (ad) ad.onclick = () => X.openStaffAdd(A.store.staff());
      box.querySelectorAll('[data-join]').forEach(b => b.onclick = () => X.withBusy(b, async () => { const p = wait.find(x => String(x.id) === b.dataset.join); if (await X.setMember(A.teamId(), p.id, 'staff') === false) return; await X.after(`${p.name}님을 넣었어요`); }));
      box.querySelector('[data-menu]').onclick = () => { const no = on.filter(x => x.mateyou === false && x.has_pin !== false && x.id !== s.id).length,   // 받는 사람 수: 쉬는 중, 로그인할 수 없는 사람, 나는 빼요 (admin_remind_mateyou_link 와 같아요)
        np = ev.filter(x => x.has_pin === false && !x.mateyou).length;
        const items = [...(!D.isAll() && no && A.features && A.features.v2db ? [[`메이트유 미연결 ${no}명에게 알림`, () => remindLink(no)]] : []), ...(!D.isAll() && D.has.notice ? [['직원 공지', () => notice(null)]] : []), ...(!D.isAll() && A.teamsLive && A.isSuper() && A.teams().length > 1 ? [['다른 팀 직원 넣기', () => X.openPull()]] : []), ...(A.isSuper() && np ? [[`PIN 없는 직원 ${np}명 임시 PIN`, () => X.bulkPin()]] : []), ['엑셀로 받기', excel]];
        A.sheet({ title: '직원', html: `<div class="menu-list">${items.map(([l], i) => `<button class="menu-row" data-i="${i}">${esc(l)}${I.chev}</button>`).join('')}</div>`, onOpen: (el, close) => el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { close(); items[+b.dataset.i][1](); }) }); };
      draw(); selBar();
    },
  };
  async function remindLink(no) {
    if (!await A.confirm({ title: `미연결 ${no}명에게 알림을 보낼까요?`, text: '앱 알림과 푸시로 보내요.', ok: '보내기' })) return;
    const sent = await A.api.rpc('admin_remind_mateyou_link', { p_admin_id: me().id, ...A.teamArg() }); if (sent === false) return;
    A.api.notify({ event: 'remind_mateyou_link', ...(A.teamsLive ? { team: A.teamId() } : {}) }); A.toast(`${typeof sent === 'number' ? sent : no}명에게 알림을 보냈어요`);
  }
  function notice(l) {
    let busy = false;
    A.sheet({ title: l ? `${l.length}명에게 알림` : '직원 공지', html: '<label class="fld-l">내용<textarea class="fld" data-b maxlength="120" rows="4"></textarea></label><p class="sheet-err" hidden></p>', onOpen: el => el.querySelector('[data-b]').focus(), actions: [{ label: '취소' }, { label: '보내기', kind: 'primary', onClick: async (close, el) => {
      const b = el.querySelector('[data-b]').value.trim(), er = el.querySelector('.sheet-err'); if (!b) { er.hidden = false; er.textContent = '내용을 입력해 주세요'; return; } if (busy) return; busy = true;
      const r = await A.api.rpc('admin_send_notice', { p_admin_id: me().id, p_team: A.teamId(), p_body: b, p_staff_ids: l ? l.map(p => Number(p.id)) : null }); busy = false; if (r === false) return; close(); picked.clear(); A.api.notify({ event: 'notice', team: A.teamId() }); await A.render({ keep: true }); A.toast(`${r}명에게 보냈어요`); } }] });
  }
  async function each(l, fn) { let ok = 0, bad = 0; for (const p of l) { if (await fn(p) === false) { bad++; if (!A.session) return; } else ok++; } picked.clear(); await X.after(null); A.toast(bad ? `${ok}명 끝, ${bad}명은 못 했어요` : `${ok}명 끝`, !!bad); }
  async function bulk(k, l) {
    if (k === 'note') { notice(l); return; }
    if (k === 'subon' || k === 'suboff') { if (await X.setSubmits(A.teamId(), l, k === 'subon') !== false) { picked.clear(); await A.render({ keep: true }); } return; }
    if (k === 'unlock') { const x = l.filter(p => p.locked); if (!await A.confirm({ title: `${x.length}명의 잠금을 풀까요?`, ok: '잠금 풀기' })) return; await each(x, p => A.api.rpc('admin_unlock_staff', { p_admin_id: me().id, p_target_id: Number(p.id) }, { quiet: true })); return; }
    if (k === 'out') { await outTeam(l); return; }
    if (k === 'leave') { await outMany(l); return; }
    const ts = A.teams().filter(t => D.isAll() || t.id !== A.teamId());
    A.sheet({ title: '어느 팀에 넣을까요?', html: `<div class="menu-list">${ts.map(t => `<button class="menu-row" data-t="${t.id}">${A.nm(t.name)}${I.chev}</button>`).join('')}</div>`, onOpen: (el, close) => el.querySelectorAll('[data-t]').forEach(b => b.onclick = async () => {
      close(); const t = ts.find(x => String(x.id) === b.dataset.t), x = l.filter(p => !A.store.roleIn(p, t.id)); if (!x.length) { A.toast('이미 모두 그 팀이에요'); return; }
      if (!await A.confirm({ title: `${x.length}명을 ${t.name}에 넣을까요?`, ok: '넣기' })) return;
      await each(x, p => A.api.rpc('admin_set_member', { p_admin_id: me().id, p_team: t.id, p_target_id: Number(p.id), p_role: 'staff' }, { quiet: true })); }) });
  }
  const outTeam = async l => { if (!await A.confirm({ title: `${l.length}명을 팀에서 뺄까요?`, text: X.OUT, ok: '빼기', danger: true })) return; await each(l, p => A.api.rpc('admin_set_member', { p_admin_id: me().id, p_team: A.teamId(), p_target_id: Number(p.id), p_role: 'none', p_keep_today: true }, { quiet: true })); };
  // 쉬는 중에서 고른 사람 내보내기: 종합 관리자는 퇴사 처리, 팀 관리자는 팀에서 빼기. 한 명이면 한 사람 창과 같은 창으로
  async function outMany(l) {
    if (l.length === 1) { await (A.isSuper() ? X.quit : X.leave)(l[0]); return; }
    if (!A.isSuper()) { await outTeam(l); return; }
    if (!await A.confirm({ title: `${l.length}명을 퇴사 처리할까요?`, text: '로그인이 막혀요.\n지난 근무는 남고, 다시 넣을 수 있어요.', ok: '퇴사 처리', danger: true })) return;
    await each(l, p => A.api.rpc('admin_leave_staff', { p_admin_id: me().id, p_target_id: Number(p.id), p_keep_today: true }, { quiet: true }));
  }
  Object.assign(D, { notice, outMany });
  function excel() { const c = v => { v = String(v ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }, rows = [['이름', ...(D.isAll() ? ['팀'] : []), '역할', ...(subOn() ? ['근무 제출'] : []), '메이트유', '로그인', ...(hasInfo() ? ['가입일'] : []), ...(D.isAll() ? [] : ['이달 근무일'])], ...list().map(s => [s.name, ...(D.isAll() ? [teamsOf(s)] : []), role(s) || '직원', ...(subOn() ? [subText(s)] : []), s.mateyou ? '연결' : '미연결', login(s), ...(hasInfo() ? [X.dateOf(s.joined_at)] : []), ...(D.isAll() ? [] : [n(s)])])]; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(c).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })); a.download = '직원.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); A.toast('엑셀 파일을 받았어요'); }
  function staffPane(p) {
    if (!D.wide()) { X.openStaff(p, everyone()); return; }
    const m = X.staffMenu(p); D.mark('st|' + p.id);
    D.panel('st|' + p.id, m.title, (box, api) => {
      const now = everyone().find(x => x.id === p.id); if (!now) { api.close(); return; }
      box.innerHTML = X.staffMenu(now).html; box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => X.act(b.dataset.act, now, everyone()));
    }, { actions: m.actions.map(a => ({ ...a, onClick: () => a.onClick(() => {}) })) });
  }

  // ── 매장 ──
  D.pages.stores = {
    async render(box) {
      const list = A.FLOORS.map(f => f[0]);
      box.innerHTML = `<div class="ad-sc" data-keep="stores"><header class="ad-h"><h1>매장</h1></header>${list.map(w => { const s = A.storeInfo(w) || {}; return `<div class="lrow ad-str"><button class="ad-hit" data-store="${esc(w)}" aria-label="${esc(w)} 고치기"></button><img class="ad-lg" src="${A.logo(w)}" alt=""><span class="lm"><span class="lt">${esc(w)}</span><span class="ls">${[s.floor, s.night ? '야간 있음' : '', A.isHidden(w) ? '손님에게 가림' : ''].filter(Boolean).map(esc).join(', ')}</span></span>${A.storesLive ? `<button class="btn sm hit ad-up" data-hide="${esc(w)}">${A.isHidden(w) ? '보이기' : '가리기'}</button>` : ''}${I.chev}</div>`; }).join('')}<button class="lrow ad-str" data-img><span class="lm"><span class="lt">출근표 이미지</span><span class="ls">인스타그램</span></span>${I.chev}</button></div>`;
      box.querySelectorAll('[data-store]').forEach(b => b.onclick = () => X.openStore(b.dataset.store));
      box.querySelector('[data-img]').onclick = () => A.exportImg.open();
      box.querySelectorAll('[data-hide]').forEach(b => b.onclick = async () => { const w = b.dataset.hide, hide = !A.isHidden(w); if (!await A.confirm({ title: `${w}${A.josa(w, '을', '를')} ${hide ? '가릴까요?' : '손님에게 보일까요?'}`, text: hide ? '손님 화면에서 사라져요.\n근무는 그대로 남아요.' : '', ok: hide ? '가리기' : '보이기' })) return; await X.withBusy(b, async () => { if (await A.api.rpc('admin_set_store_hidden', { p_admin_id: me().id, p_name: w, p_hidden: hide }) === false) return; await X.after(hide ? `${w}${A.josa(w, '을', '를')} 가렸어요` : `${w} 가리기를 풀었어요`); }); });
    },
  };

  // ── 기록 (admin_log) ── 서버는 종류와 값만 줘요. 모르는 종류는 종류 그대로
  const T = b => { const md = b.d ? `${+b.d.slice(5, 7)}월 ${+b.d.slice(8, 10)}일` : '', ym = b.to ? A.unit.span(b.from, b.to) : b.ym ? `${+b.ym.slice(5)}월` : '', at = [md, b.wp].filter(Boolean).join(' '), who = b.s || b.n ? `${A.store.nameOf(b.s, b.n) || '지운 직원'}님` : '빈자리', on = (y, n) => b.on ? y : n; return {
    shift_put: `${at}에 ${who} 넣음`, shift_out: `${at}에서 ${who} 뺌`, shift_move: `${md} ${who} ${b.from}에서 ${b.wp}${b.wp ? A.ro(b.wp) : ''}`, shift_edit: `${at} ${b.from ? b.from + '님' : '빈자리'}${(b.n || '') === (b.from || '') ? ' 시간 바꿈' : `, ${who}로 바꿈`}`,
    night_put: `${at} 야간에 ${b.n === '부족' && !b.s ? '부족 자리' : who} 넣음`, night_out: `${at} 야간에서 ${b.n === '부족' && !b.s ? '부족 자리' : who} 뺌`, night_on: `${at} 야간 열기`, night_off: `${at} 야간 닫기`, nq_add: `${at} 야간 일정 추가`, nq_del: `${at} 야간 일정 지움`,
    day_off: `${at} 휴무로`, day_on: `${at} 휴무 풀기`, event: b.e ? `${at} 이벤트 ${b.e}` : `${at} 이벤트 지움`, short: `${at} 부족 표시 ${on('켬', '끔')}`, day_need: `${at} 그날 인원 바꿈`, guest_label: `${at} ${who} 게스트 표시 ${on('켬', '끔')}`,
    grid: `${ym} 근무 ${b.c}칸 바꿈`, grid_undo: `${ym} 근무 ${b.c}칸 되돌림`, app_ok: `${at} ${who} 신청 수락`, app_no: `${at} ${who} 신청 거절`, swap_del: `${at} ${who} 대타 글 내림`, comment_del: `${at} ${who} 댓글 지움`,
    publish: `${ym} 근무표 공개`, unpublish: `${ym} 근무표 비공개로`, submit_on: `${ym} 희망 받기`, submit_off: `${ym} 희망 마감`, submit_until: b.d ? `${ym} 희망 마감일 ${md}` : `${ym} 희망 마감일 지움`, remind: `${ym} 희망 미제출 ${b.c}명에게 알림`, remind_link: `메이트유 미연결 ${b.c}명에게 알림`, notice: `${b.c}명에게 공지: ${b.b || ''}`,
    staff_add: `${who} 추가`, staff_merge: `${who} 근무 ${b.c}개를 같은 이름의 원래 계정으로`, staff_del: `${who} 삭제`, rename: `${b.from}님 이름을 ${b.n}으로`, ig: `${who} 인스타그램 바꿈`, unlock: `${who} 잠금 풀기`, pin_reset: `${who} 임시 PIN 만듦`, pin_set: `${who} PIN 정함`, default_pin: `PIN 없는 ${b.c}명 임시 PIN`,
    submits_on: `${b.s ? who : `${b.c}명`} 근무 제출 켬`, submits_off: `${b.s ? who : `${b.c}명`} 근무 제출 끔`, member_in: `${who} 팀에 넣음`, member_out: `${who} 팀에서 뺌`, leave: `${who} 퇴사 처리`, member_admin: `${who} 팀 관리자로`, member_staff: `${who} 직원으로`, super_on: `${who} 종합 관리자로`, super_off: `${who} 종합 관리자에서 뺌`,
    store_add: `${b.wp} 매장 만듦`, store_del: `${b.wp} 매장 지움`, store_in: `${b.wp} 매장 들어옴`, store_gone: `${b.wp} 매장 나감`, store_hide: `${b.wp} 가리기`, store_show: `${b.wp} 보이기`, store_edit: `${b.wp} 정보 고침`, store_week: `${b.wp} 기본 인원 바꿈`, submit_rule: +b.c ? `${md}부터 ${b.c}주씩 받기, 마감 ${b.b}일 전` : `${md}부터 한 달씩 받기`, team_add: '팀 만듦', team_edit: '팀 정보 고침' }; };
  let logs = [], logEnd = false;
  D.pages.log = {
    async render(box, { keep } = {}) {
      const s = me(), all = D.isAll(), get = before => A.api.direct('admin_log', { p_admin_id: s.id, p_pin: s.pin, p_team: all ? 0 : A.teamId(), p_before: before, p_limit: 60 });
      const r = await get(null); if (!keep || !logs.length) logs = []; logs = r.data || []; logEnd = logs.length < 60;
      const hm = t => { const d = new Date(t); return `${A.pad(d.getHours())}:${A.pad(d.getMinutes())}`; };
      const draw = () => { const day = {}; logs.forEach(l => { const d = A.ymd(new Date(l.at)); (day[d] = day[d] || []).push(l); });
        box.innerHTML = `<div class="ad-sc" data-keep="log"><header class="ad-h"><h1>기록</h1></header>${Object.keys(day).sort().reverse().map(d => `<section class="ad-s"><div class="ad-sh"><h2>${d === A.today() ? '오늘' : A.fmt(d)}</h2></div>${day[d].map(l => `<div class="ad-log"><time>${hm(l.at)}</time><b>${esc(l.who || '')}</b><span>${all && l.team_id ? `<i>${esc((A.teamRow(l.team_id) || {}).name || '')}</i>` : ''}${esc(T(l.body || {})[l.kind] || l.kind)}</span></div>`).join('')}</section>`).join('') || '<p class="tl-none">기록이 없어요</p>'}${logEnd ? '' : '<button class="btn ad-more" data-older>더 보기</button>'}</div>`;
        const o = box.querySelector('[data-older]'); if (o) o.onclick = () => X.withBusy(o, async () => { const n = await get(logs[logs.length - 1].id); if (n.error) { A.toast(n.text, true); return; } logs.push(...(n.data || [])); logEnd = (n.data || []).length < 60; const y = box.querySelector('.ad-sc').scrollTop; draw(); box.querySelector('.ad-sc').scrollTop = y; }); };
      draw();
    },
  };
}
