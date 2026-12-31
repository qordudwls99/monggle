// 스케줄의 주간 · 월간 · 야간 보기 + 야간 멤버 넣기/빼기 (A.night).
// 틀(보기 전환·매장 칩·날짜 바)은 10-day.js 가 그리고, 여기 render(listEl, {ds, wp, admin, edit}) 를 불러요.
// 운영 staff.html: 야간 시트 1232-1301, 야간 1853-1912, 월간 1913-1998, 주간 2000-2049. 생김새·문구는 시안 proto/js/views.js
{
  const A = window.App;
  const esc = s => A.esc(s);
  const I = A.ICON;
  // 야간 보기에 띄울 매장: 야간이 있는 매장 (stores.night). 둘 이상이면 위에서 골라요
  let NIGHT_WP = '데빌';
  const DEFAULT_HOURS = '주간 16:00~23:00 · 야간 23:00~익일 05:00';   // 운영 기본값 (ensureNightOn, 2131)
  const floorsOf = wp => wp === '전체' ? [...A.FLOORS.map(f => f[0]), ...A.lookStores()] : [wp];   // 내 팀 매장 먼저, 그다음 다른 팀 매장 (보기만)
  const NO_LOOK = (ds, wp) => ({ ds, wp, look: true, draft: true, closed: false, event: null, shifts: [], slots: [], night: null });   // 못 읽었으면 비공개처럼 비워 둬요
  const info = (ds, wp) => A.looking(wp) ? A.store.look(ds, wp) || NO_LOOK(ds, wp) : A.store.day(ds, wp);
  const load = (from, to) => Promise.all([A.store.ensure(from, to), A.store.ensureLook(from, to)]).then(r => r[0]);
  const dowCls = d => d.getDay() === 0 ? ' sun' : d.getDay() === 6 ? ' sat' : '';
  const stepMonth = (d, dir) => new Date(d.getFullYear(), d.getMonth() + dir, 1);   // setMonth 는 31일에 달을 건너뛰어요
  const sameYM = (d, ds) => A.ymd(d).slice(0, 7) === String(ds).slice(0, 7);
  const sundayOf = d => new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
  const isMe = p => !!(A.session && p && p.staffId != null && Number(p.staffId) === Number(A.session.id));
  const meMark = '<span class="sr">(나)</span>';
  const locked = () => (A.lockedMonth && A.lockedMonth()) || A.emptyBox('lock', '스케줄 공개 전이에요');
  const failBox = () => A.emptyBox('cal', '불러오지 못했어요', '당겨서 새로고침해 주세요');
  const draftBar = ds => (A.draftBar && A.draftBar(ds)) || '';
  const sid = () => (A.session ? A.session.id : null);
  const vw = () => Math.min(window.innerWidth || 390, 480);

  // 이름을 한 줄에: 칸 너비(px)에 맞춰 긴 이름만 글자를 줄임 (한글 1em, 영문·기호 약 0.55em)
  const fitName = (name, base, avail) => {
    let u = 0; for (const ch of String(name)) u += /[ㄱ-힣]/.test(ch) ? 1 : 0.55;
    const fs = Math.max(7, Math.min(base, Math.floor(avail / Math.max(u, 1) * 10) / 10));
    return fs < base ? ` style="font-size:${fs}px"` : '';
  };
  // div 칸(안에 버튼·링크가 있어서 button 으로 못 씀): 누르기 + Enter/Space
  function bindTap(root, sel, fn) {
    root.querySelectorAll(sel).forEach(c => {
      c.addEventListener('click', e => { if (e.target.closest('[data-act], a')) return; fn(c); });
      c.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === c) { e.preventDefault(); fn(c); } });
    });
  }
  const act = (root, name, fn) => root.querySelectorAll(`[data-act="${name}"]`).forEach(b => {
    b.addEventListener('click', e => { e.stopPropagation(); fn(b); });
    if (b.tagName !== 'BUTTON') b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); fn(b); } });
  });
  // 관리자: 이름을 누르면 그 사람 메뉴 (일별 ⋯ 와 같음)
  const memAttrs = (p, o) => o.admin ? ` data-act="mem" data-mk="${o.night ? 'n' : 's'}" data-id="${p.id}" data-ds="${esc(o.ds)}" role="button" tabindex="0" aria-label="${esc(p.name)} 근무 바꾸기"` : '';
  const toolAttrs = (act, ds, wp) => `data-act="${act}" data-ds="${ds}" data-wp="${esc(wp)}"`;
  // 관리자 칸의 희망자 수: 희망자 시트·일별 희망 칩과 같은 기준 (A.hopeData). 제출을 먼저 불러 두고 일정이 온 뒤에 세요
  const warmHopes = dss => (A.hopeData ? Promise.all([...new Set(dss.map(A.ymOf))].map(ym => A.hopeData(`${ym}-01`))) : null);
  async function hopeCounts(dss) {
    const out = {};
    if (!A.hopeData) return out;
    for (const ds of dss) { const h = await A.hopeData(ds); A.FLOORS.forEach(([w]) => { const x = h(w); out[`${ds}|${w}`] = x.p.length + x.any.length; }); }
    return out;
  }
  const hopeBtn = (cls, ds, wp, n, base, avail) => { const t = `희망 ${n}`;
    return `<button class="${cls} hp${n ? ' on' : ''}" ${toolAttrs('hope', ds, wp)} aria-label="희망자 ${n}명"${fitName(t, base, avail)}>${t}</button>`; };
  // 주간·월간 관리자 칸: 이벤트 · 이름 · ＋근무 · ＋희망
  function bindEdit(root) {
    act(root, 'event', b => editEvent(b.dataset.ds, b.dataset.wp));
    act(root, 'hope', b => (A.adminTools && A.adminTools.openHopes) ? A.adminTools.openHopes(b.dataset.ds, b.dataset.wp) : A.toast('희망자 넣기는 준비 중이에요'));
    act(root, 'addp', b => A.addShift(b.dataset.ds, b.dataset.wp));
    act(root, 'mem', b => A.memberMenu(b.dataset.mk, b.dataset.ds, b.dataset.id));
  }
  // 쓰기 뒤: 읽기 버림 → 다시 그림 → 알림
  async function after(ds, msg) {
    if (ds) A.store.invalidate(ds, ds); else A.store.invalidateAll();
    await A.render({ keep: true });
    if (msg) A.toast(msg);
  }
  // 공개 전 달 띠 (관리자): 보이는 날짜 중 공개 전인 달마다 하나
  function draftBars(dss) {
    const seen = new Set(), out = [];
    dss.forEach(ds => { const p = A.unit.at(ds), ym = p ? p.starts : A.ymOf(ds); if (!seen.has(ym) && A.store.isDraft(ds)) { seen.add(ym); out.push(draftBar(ds)); } });
    return out.join('');
  }
  // 월간 · 야간: 주 단위 팀은 공개할 차례인 기간 하나만 (한 달에 셋이 걸치기도 해요)
  const draftNext = dss => { const l = dss.filter(ds => A.unit.at(ds) && A.store.isDraft(ds)), ds = l.find(x => A.unit.at(x).ends >= A.today()) || l[0]; return ds ? draftBar(ds) : ''; };

  // ───────────────────────── 주간 ─────────────────────────
  function person(p, o) {
    const me = isMe(p);
    const attrs = o.look ? '' : o.night ? ` data-night-id="${p.id}"` : ` data-shift-id="${p.id}" data-date="${esc(p.date)}" data-wp="${esc(p.wp)}"${A.dragName(p)}`;
    return `<span class="n vw-p${p.guest ? ' g' : ''}${me ? ' me' : ''}"${attrs}${memAttrs(p, o)}>${A.avatar(p.guest ? p.name : { name: p.name, avatar: p.avatar, id: p.staffId }, 'wav')}<span class="vw-nm"${fitName(p.cell ?? p.name, 11.5, o.avail)}>${A.cellNm(p)}</span>${me ? meMark : ''}</span>`;
  }
  // 칸 안 이름: 게스트를 위에 모아 작은 '게스트' 글자로 묶고, 선 아래에 직원
  function weekNames(list, o) {
    const gs = list.filter(p => p.guest), st = list.filter(p => !p.guest);
    return (gs.length ? `<span class="gl">게스트</span>${gs.map(p => person(p, o)).join('')}${st.length ? '<span class="gsep"></span>' : ''}` : '') + st.map(p => person(p, o)).join('');
  }
  function weekCell(info, { avail, admin, hopes }) {
    if (info.look) admin = false;
    const ds = info.ds, wp = info.wp, o = { avail, admin, ds, look: info.look };
    const open = info.slots.length ? `<span class="vw-op">모집중 ${info.slots.length}</span>` : '';
    const day = weekNames(info.shifts, o) + open;
    const evFit = info.event ? fitName(info.event, admin ? 13 : 10, avail + 14) : '';
    const ev = info.event
      ? (admin ? `<button class="ev evb" ${toolAttrs('event', ds, wp)} aria-label="이벤트 ${esc(info.event)} 바꾸기"${evFit}>${esc(info.event)}</button>` : `<span class="ev"${evFit}>${esc(info.event)}</span>`)
      : (admin ? `<button class="vw-tb evb" ${toolAttrs('event', ds, wp)} aria-label="이벤트 넣기">＋데이</button>` : '');
    let html = ev + (day || '<span class="no">없음</span>');
    if (info.night) {
      const ms = info.night.members.filter(m => !m.short), sh = info.night.members.length - ms.length;
      const nm = weekNames(ms, { ...o, night: true }) + (sh ? `<span class="vw-op">부족 ${sh}</span>` : '');
      html += `<span class="nsep"></span><span class="ntl">${I.moon}야간</span>${nm || '<span class="no">미정</span>'}`;
    }
    if (admin) html += `<span class="vw-tools"><button class="vw-tb" ${toolAttrs('addp', ds, wp)} aria-label="근무 넣기">＋근무</button>${hopeBtn('vw-tb', ds, wp, (hopes || {})[`${ds}|${wp}`] || 0, 13, avail + 14)}</span>`;
    return html;
  }
  function weekTitle(d) {
    const a = sundayOf(d), b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6);
    return `${a.getMonth() + 1}월 ${a.getDate()}일 – ${b.getMonth() !== a.getMonth() ? `${b.getMonth() + 1}월 ` : ''}${b.getDate()}일`;
  }
  async function renderWeek(listEl, { ds, wp, admin }) {
    const sun = sundayOf(A.parse(ds));
    const dates = [...Array(7)].map((_, i) => new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + i));
    const dss = dates.map(A.ymd);
    if (!(await Promise.all([load(dss[0], dss[6]), admin ? warmHopes(dss) : null]))[0]) { listEl.innerHTML = failBox(); return; }
    const hopes = admin ? await hopeCounts(dss) : null;
    const groups = floorsOf(wp), today = A.today();
    const avail = (vw() - 20) / 7 - 20;   // 칸 너비 - 사진(14) - 틈
    const days = dates.map((day, i) => {
      const d = dss[i], per = {}, mine = groups.filter(g => !A.looking(g));
      groups.forEach(g => { per[g] = info(d, g); });
      const draft = mine.length ? A.store.isDraft(d) : per[wp].draft, shut = g => A.looking(g) ? per[g].draft : draft && !admin;   // 공개 전인지는 매장의 팀마다 달라요
      return { day, ds: d, draft, shut, hide: groups.every(shut), per, off: groups.every(g => !shut(g) && per[g].closed) };
    });
    if (days.every(x => x.hide)) { listEl.innerHTML = locked(); return; }
    const head = days.map(x => `<button class="wt-h${dowCls(x.day)}${x.ds === today ? ' today' : ''}" data-goday="${x.ds}" aria-label="${A.fmt(x.ds)} 일별로 보기"><span class="dow">${A.DAYS[x.day.getDay()]}</span><span class="dn">${x.day.getDate()}</span>${x.draft ? '<span class="st">미공개</span>' : x.off ? '<span class="st">휴무</span>' : ''}</button>`).join('');
    const bands = groups.map(g => {
      const cells = days.map(x => {
        const info = x.per[g];
        let inner, label;
        if (x.shut(g)) { inner = '<span class="no">비공개</span>'; label = '비공개'; }
        else if (info.closed) { inner = '<span class="no">휴무</span>'; label = '휴무'; }
        else {
          inner = weekCell(info, { avail, admin, hopes });
          const nightN = info.night ? info.night.members.filter(m => !m.short).length : 0;
          const mine = info.shifts.some(isMe) || (info.night && info.night.members.some(isMe));
          label = `${info.shifts.length}명${info.slots.length ? ` · 모집중 ${info.slots.length}` : ''}${info.night ? ` · 야간 ${nightN}명` : ''}${info.event ? ` · ${info.event}` : ''}${mine ? ' · 내 근무' : ''}`;
        }
        return `<div class="wt-c" role="button" tabindex="0" data-goday="${x.ds}" ${A.looking(g) ? `data-look="${esc(g)}"` : `data-drop-wp="${esc(g)}"`} data-date="${x.ds}" aria-label="${esc(`${A.fmt(x.ds)} ${A.storeName(g)} ${label}`)}">${inner}</div>`;
      }).join('');
      return `<div class="wt-band" data-theme="${A.themeKey(g)}"><div class="wt-label"><i></i>${esc(A.floorName(g))}${A.hidTag(g)}</div><div class="wt-row">${cells}</div></div>`;
    }).join('');
    const bar = admin && !A.looking(wp) ? draftBars(dss) : '';
    listEl.innerHTML = `${bar}<div class="wt vw"><div class="wt-row wt-head">${head}</div>${bands}</div>`;
    listEl.querySelectorAll('.wt-h[data-goday]').forEach(b => b.onclick = () => A.goDay(b.dataset.goday, wp, A.looking(wp)));
    bindTap(listEl, '.wt-c[data-goday]', c => admin && !c.dataset.look ? A.dayEdit(c.dataset.goday, c.dataset.dropWp) : A.goDay(c.dataset.goday, c.dataset.look && admin ? c.dataset.look : wp, !!c.dataset.look));
    if (admin) bindEdit(listEl);
    if (bar && A.bindDraft) A.bindDraft(listEl);
    if (A.drag && A.drag.bind) A.drag.bind(listEl);
  }
  A.view('week', {
    title: weekTitle,
    isNow: d => A.ymd(sundayOf(d)) === A.ymd(sundayOf(A.parse(A.today()))),
    now: ['이번 주', '이번 주로'],
    step: (d, dir) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + dir * 7),
    render: renderWeek,
  });

  // ───────────────────────── 월간 (층마다 달력) ─────────────────────────
  function monthNames(list, o) {
    const nm = p => {
      const me = isMe(p);
      const attrs = o.look ? '' : o.night ? ` data-night-id="${p.id}"` : ` data-shift-id="${p.id}" data-date="${esc(p.date)}" data-wp="${esc(p.wp)}"${A.dragName(p)}`;
      return `<span class="mnm${p.guest ? ' g' : ''}${me ? ' me' : ''}"${attrs}${memAttrs(p, o)}${fitName(p.cell ?? p.name, 13, o.avail)}>${A.cellNm(p)}${me ? meMark : ''}</span>`;
    };
    const gs = list.filter(p => p.guest), st = list.filter(p => !p.guest);
    return (gs.length ? `<span class="vm-gl">게스트</span>${gs.map(nm).join('')}${st.length ? '<span class="vm-gsep"></span>' : ''}` : '') + st.map(nm).join('');
  }
  const shortTag = (admin, act, id, ds, wp) => admin && !String(id).startsWith('v')
    ? `<button class="vm-short" data-act="${act}" data-id="${id}" data-ds="${ds}" data-wp="${esc(wp)}" aria-label="부족 자리 빼기">부족</button>`
    : '<span class="vm-short">부족</span>';
  // 기본 인원에서 모자란 수는 한 칸에 모아서. 누르면 칸과 같이 그날이 열려요
  const openTag = list => { const n = list.filter(x => x.virtual).length; return n ? `<span class="vm-short">부족 ${n}</span>` : ''; };
  function monthCell(info, day, o) {
    if (info.look) o = { ...o, admin: false, look: true };
    const ds = info.ds, wp = info.wp;
    const night = !info.closed && info.night;
    const num = `<span class="mn">${day.getDate()}${night ? `<span class="vm-moon" aria-hidden="true">${I.moon}</span>` : ''}</span>`;
    let body, label;
    if (info.closed) { body = '<span class="moff">휴무</span>'; label = '휴무'; }
    else if (info.draft && !o.admin) { body = '<span class="moff">공개 전</span>'; label = '공개 전'; }
    else {
      const ev = info.event
        ? (o.admin ? `<button class="mev vm-ev evb" data-act="event" data-ds="${ds}" data-wp="${esc(wp)}" aria-label="이벤트 ${esc(info.event)} 바꾸기"${fitName(info.event, 12.5, o.avail)}>${esc(info.event)}</button>` : `<span class="mev">${esc(info.event)}</span>`)
        : (o.admin ? `<button class="vm-ev add evb" data-act="event" data-ds="${ds}" data-wp="${esc(wp)}" aria-label="이벤트 넣기">＋데이</button>` : '');
      let ns = '';
      if (night) {
        const ms = info.night.members.filter(m => !m.short), sh = info.night.members.filter(m => m.short);
        ns = `<span class="vm-nsep"></span><span class="vm-ntl">${I.moon}야간</span>${monthNames(ms, { avail: o.avail, night: true, admin: o.admin, ds, look: o.look })}${sh.filter(m => !m.virtual).map(m => shortTag(o.admin, 'nshort', m.id, ds, wp)).join('')}${openTag(sh)}`;
      }
      const tools = o.admin ? `<span class="vm-tools"><button class="vm-tb" ${toolAttrs('addp', ds, wp)} aria-label="근무 넣기">＋근무</button>${hopeBtn('vm-tb', ds, wp, (o.hopes || {})[`${ds}|${wp}`] || 0, 12.5, o.avail)}</span>` : '';
      body = ev + monthNames(info.shifts, { avail: o.avail, admin: o.admin, ds, look: o.look }) + info.slots.filter(s => !s.virtual).map(s => shortTag(o.admin, 'short', s.id, ds, wp)).join('') + openTag(info.slots) + ns + tools;
      const mine = info.shifts.some(isMe) || (night && info.night.members.some(isMe));
      label = `${info.shifts.length}명${info.slots.length ? ` 부족 ${info.slots.length}` : ''}${night ? ` 야간 ${info.night.members.filter(m => !m.short).length}명` : ''}${info.event ? `, ${info.event}` : ''}${mine ? ', 내 근무' : ''}`;
    }
    return `<div class="mc vm-c${dowCls(day)}${ds === o.today ? ' today' : ''}" role="button" tabindex="0" data-goday="${ds}" ${o.look ? `data-look="${esc(wp)}"` : `data-drop-wp="${esc(wp)}"`} data-date="${ds}" aria-label="${esc(`${A.fmt(ds)} ${A.storeName(wp)} ${label}`)}">${num}${body}</div>`;
  }
  async function renderMonth(listEl, { ds, wp, admin }) {
    const d0 = A.parse(ds), y = d0.getFullYear(), m = d0.getMonth(), N = new Date(y, m + 1, 0).getDate();
    const ym = A.ymOf(ds), first = `${ym}-01`, last = `${ym}-${A.pad(N)}`;
    const mds = Array.from({ length: N }, (_, i) => `${ym}-${A.pad(i + 1)}`);
    if (!(await Promise.all([load(first, last), admin ? warmHopes(mds) : null]))[0]) { listEl.innerHTML = failBox(); return; }
    // 한 달 팀은 달이 통째로 공개거나 공개 전. 주 단위 팀은 하루라도 공개했으면 그 달을 보여요 (공개 전인 날은 칸에)
    const per = A.unit.list().length > 0, draft = !A.looking(wp) && (per ? mds.every(x => A.store.isDraft(x)) : A.store.isDraft(first));
    const groups = floorsOf(wp).filter(g => A.looking(g) ? mds.some(x => !info(x, g).draft) : admin || !draft);   // 공개 전인 팀의 매장은 빼요
    if (!groups.length) { listEl.innerHTML = locked(); return; }
    const hopes = admin ? await hopeCounts(mds) : null, today = A.today(), lead = new Date(y, m, 1).getDay();
    const avail = (vw() - 50) / 7 - 6;
    const dow = `<div class="mdow" aria-hidden="true">${A.DAYS.map((x, i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${x}</span>`).join('')}</div>`;
    const grids = groups.map(g => {
      let cells = '<span class="mc blank" aria-hidden="true"></span>'.repeat(lead);
      for (let d = 1; d <= N; d++) {
        const day = new Date(y, m, d);
        cells += monthCell(info(A.ymd(day), g), day, { admin, avail, today, hopes });
      }
      return `<section class="vm-floor" data-theme="${A.themeKey(g)}"><div class="vm-h">${A.storeTag(g)}</div>${dow}<div class="mgrid">${cells}</div></section>`;
    }).join('');
    const bar = admin && per && !A.looking(wp) ? draftNext(mds) : admin && draft ? draftBar(first) : '';
    listEl.innerHTML = `${bar}${groups.every(A.looking) ? '' : '<button class="btn vm-capture" data-act="capture">출근표 이미지</button>'}${grids}`;
    bindTap(listEl, '.vm-c[data-goday]', c => admin && !c.dataset.look ? A.dayEdit(c.dataset.goday, c.dataset.dropWp) : A.goDay(c.dataset.goday, c.dataset.look && admin ? c.dataset.look : wp, !!c.dataset.look));
    act(listEl, 'capture', () => A.exportImg.open({ wp, ds: ym === A.ymOf(today) ? today : first }));
    if (admin) {
      bindEdit(listEl);
      act(listEl, 'short', b => deleteShort(Number(b.dataset.id), b.dataset.ds, b.dataset.wp));
      act(listEl, 'nshort', b => {
        const ds2 = b.dataset.ds, wp2 = b.dataset.wp, info = A.store.day(ds2, wp2);
        const mem = info.night && info.night.members.find(x => x.id === Number(b.dataset.id));
        remove(mem || { id: Number(b.dataset.id), date: ds2, wp: wp2, name: '부족', short: true });
      });
    }
    if (bar && A.bindDraft) A.bindDraft(listEl);
    if (A.drag && A.drag.bind) A.drag.bind(listEl);
  }
  async function editEvent(ds, wp) {
    const cur = A.store.day(ds, wp).event || '';
    const v = await A.prompt({ title: cur ? '이벤트 바꾸기' : '이벤트 넣기', text: `${A.fmt(ds)} ${wp}`, label: '이벤트 이름', value: cur, placeholder: cur ? '비우면 삭제' : '예: 할로윈', ok: '저장' });
    if (v === null || v === cur) return;
    const r = await A.api.rpc('admin_set_day_event', { p_admin_id: sid(), p_date: ds, p_workplace: wp, p_event: v });
    if (r === false) return;
    await after(ds, v ? '이벤트를 저장했어요' : '이벤트를 지웠어요');
  }
  async function deleteShort(id, ds, wp) {
    if (!await A.confirm({ title: '이 부족 자리를 뺄까요?', text: `${A.fmt(ds)} ${wp}`, ok: '빼기', danger: true })) return;
    const r = await A.api.rpc('admin_delete_shift', { p_admin_id: sid(), p_shift_id: Number(id) });
    if (r === false) return;
    await after(ds, '부족 자리를 뺐어요');
  }
  A.view('month', {
    title: d => `${d.getFullYear()}년 ${d.getMonth() + 1}월`,
    isNow: d => sameYM(d, A.today()),
    now: ['이번 달', '이번 달로'],
    step: stepMonth,
    render: renderMonth,
  });

  // ───────────────────────── 야간 ─────────────────────────
  function pill(m, admin) {
    if (m.short && m.virtual) return m.left ? `<span class="nt-p short">부족 ${m.left}</span>` : '';
    if (m.short) {
      return admin
        ? `<button class="nt-p short" data-act="rm" data-id="${m.id}" data-night-id="${m.id}" aria-label="부족 자리 빼기">부족</button>`
        : `<span class="nt-p short" data-night-id="${m.id}">부족</span>`;
    }
    const me = isMe(m);
    const inner = `${A.avatar(m.guest ? m.name : { name: m.name, avatar: m.avatar, id: m.staffId }, 'nt-av')}<span class="nt-nm">${A.cellNm(m)}</span>${m.guest ? '<span class="nt-g">게스트</span>' : ''}${me ? '<span class="nt-me">나</span>' : ''}`;
    const main = admin
      ? `<button class="nt-pb" data-act="rm" data-id="${m.id}" aria-label="${esc(m.name)}님을 야간에서 빼기">${inner}</button>`
      : `<span class="nt-pb">${inner}</span>`;
    const url = A.igUrl(m.insta);
    const ig = url ? `<a class="ig-mini nt-ig" href="${esc(url)}" target="_blank" rel="noopener" aria-label="${esc(m.name)} 인스타그램">${I.ig}</a>` : '';
    return `<span class="nt-p${url ? ' has-ig' : ''}" data-night-id="${m.id}">${main}${ig}</span>`;
  }
  async function renderNight(listEl, { ds, admin }) {
    const nw = [...A.nightStores(), ...A.lookStores().filter(A.hasNight)];
    if (A.state.wp !== '전체' && nw.includes(A.state.wp)) NIGHT_WP = A.state.wp; else if (!nw.includes(NIGHT_WP)) NIGHT_WP = nw[0] || A.FLOORS[0][0];
    const looks = A.looking(NIGHT_WP); if (looks) admin = false;
    listEl.dataset.theme = A.themeKey(NIGHT_WP);
    const d0 = A.parse(ds), y = d0.getFullYear(), m = d0.getMonth(), N = new Date(y, m + 1, 0).getDate();
    const ym = A.ymOf(ds), first = `${ym}-01`;
    if (!await load(first, `${ym}-${A.pad(N)}`)) { listEl.innerHTML = failBox(); return; }
    const mds = Array.from({ length: N }, (_, i) => `${ym}-${A.pad(i + 1)}`), per = !looks && A.unit.list().length > 0;
    const draft = looks ? mds.every(x => info(x, NIGHT_WP).draft) : per ? mds.every(x => A.store.isDraft(x)) : A.store.isDraft(first), pick = nw.length > 1 ? `<div class="seg nt-pick" role="group" aria-label="매장">${nw.map(w => `<button data-nw="${esc(w)}" class="${w === NIGHT_WP ? 'on' : ''}" aria-pressed="${w === NIGHT_WP}">${esc(w)}${A.hidTag(w)}</button>`).join('')}</div>` : '';
    const bindPick = () => listEl.querySelectorAll('[data-nw]').forEach(b => b.onclick = () => { if (b.dataset.nw === NIGHT_WP) return; NIGHT_WP = b.dataset.nw; if (nw.includes(A.state.wp)) A.state.wp = NIGHT_WP; A.state.dir = 0; A.render(); });
    if (draft && !admin) { listEl.innerHTML = pick + locked(); bindPick(); return; }
    const today = A.today();
    // 야간 날짜는 제출 받은 야간 문항대로 (2026-11-25 사장님: 금 · 토로 늘었는데 토요일만 보이던 것).
    // 문항이 없는 달은 예전처럼 토요일. 야간이 잡힌 날은 언제나 보여요
    const asked = new Set((await A.store.nightQuestions(ym)).filter(n => n.wp === NIGHT_WP && n.date).map(n => n.date));
    const items = [];
    for (let d = 1; d <= N; d++) {
      const day = new Date(y, m, d), one = info(A.ymd(day), NIGHT_WP); if (one.draft && !admin) continue;
      if (!looks && (asked.size ? asked.has(one.ds) : day.getDay() === 6) || one.night) items.push(one);
    }
    // 야간 희망 (관리자): 그날 야간 일정에 '가능'이라고 낸 사람을 줄마다 보여 주고 눌러서 넣어요 (2026-11-25 사장님 "여기도 없고")
    const hope = {};
    if (admin && A.hopeData) for (const info of items) if (!info.closed) hope[info.ds] = (await A.hopeData(info.ds))(NIGHT_WP).n;
    const rows = items.map(info => {
      const x = info.ds, isToday = x === today, members = info.night ? info.night.members : [];
      const hours = info.night ? info.night.hours : '';
      const acts = admin
        ? `<span class="nt-acts">${info.night && !info.closed ? `<button class="btn sm" data-act="hours" data-ds="${x}" aria-label="${A.fmt(x)} 야간 시간 바꾸기">시간</button>` : ''}${!info.night && !info.closed ? `<button class="btn sm" data-act="open" data-ds="${x}" aria-label="${A.fmt(x)} 야간 열기">야간 열기</button>` : ''}${info.closed ? '' : `<button class="btn sm" data-act="add" data-ds="${x}" aria-label="${A.fmt(x)} 야간에 멤버 넣기">＋ 멤버</button>`}<button class="btn sm nt-day" data-act="day" data-ds="${x}" aria-label="${A.fmt(x)} ${NIGHT_WP} 근무 고치기">${I.more}</button></span>` : '';
      // 부족 자리는 − 숫자 ＋ 로 (2026-11-25 사장님 "부족 + 부족 - 부족 0"). 관리자 화면에서는 부족 이름표 대신 이 숫자로 보여요
      const shorts = members.filter(p => p.short), none = members.filter(p => p.virtual || (admin && p.short && info.nightNeed != null)).length;
      const shown = [...(admin ? members.filter(p => !p.short) : members.filter(p => !p.virtual)), ...(none ? [{ short: true, virtual: true, left: none }] : [])];
      const need = info.nightNeed, shortBtn = admin && !info.closed && need != null ? `<div class="nt-step" role="group" aria-label="${A.fmt(x)} 야간 인원"><b>야간 인원</b><button data-act="need" data-v="${need - 1}" data-ds="${x}" aria-label="야간 인원 하나 줄이기"${need ? '' : ' disabled'}>−</button><output>${need}</output><button data-act="need" data-v="${need + 1}" data-ds="${x}" aria-label="야간 인원 하나 늘리기">＋</button></div>` : admin && !info.closed ? `<div class="nt-step" role="group" aria-label="${A.fmt(x)} 부족 자리"><button class="nt-tog" data-act="shorttog" data-ds="${x}" aria-pressed="${shorts.length > 0}" aria-label="부족 상태 ${shorts.length ? '끄기' : '켜기'}">부족</button><button data-act="shortdn" data-ds="${x}" aria-label="부족 자리 하나 빼기"${shorts.length ? '' : ' disabled'}>−</button><output>${shorts.length}</output><button data-act="short" data-ds="${x}" aria-label="부족 자리 하나 넣기">＋</button></div>` : '';
      const body = shown.length
        ? `<div class="nt-m">${shown.map(p => pill(p, admin)).join('')}</div>${shortBtn}`
        : `<div class="nt-none${info.night ? ' wait' : ''}">${info.closed ? '휴무일이에요' : info.night ? '멤버 미정' : '야간 없음'}</div>${shortBtn}`;
      return `<li class="nt-i${isToday ? ' today' : ''}" data-ds="${x}"><div class="nt-h"><span class="nt-d">${A.fmtShort(x)}</span>${isToday ? '<span class="tag">오늘</span>' : ''}${acts}</div>${hours ? `<div class="nt-hrs">${I.moon}<span>${esc(hours)}</span></div>` : ''}${body}${(hope[x] || []).length ? `<div class="hope"><div class="hope-h"><b>희망</b></div><div class="hchips">${hope[x].map(a => `<button class="hchip" data-nhope="${esc(a.staffId)}" data-ds="${x}" data-hn="${esc(a.staffName)}" aria-label="${esc(a.staffName)}님을 ${A.fmt(x)} 야간에 넣기">${A.nm(a.staffName)}${I.plus}</button>`).join('')}</div></div>` : ''}</li>`;
    }).join('');
    const bar = admin && per ? draftNext(mds) : admin && draft ? draftBar(first) : '';
    listEl.innerHTML = `${bar}${pick}<div class="nt-cap">${A.storeTag(NIGHT_WP)}<span>야간 멤버</span></div>${rows ? `<ol class="nt-list">${rows}</ol>` : '<div class="none">야간 없음</div>'}`;
    bindPick();
    if (admin) {
      act(listEl, 'add', b => openAdd(b.dataset.ds, NIGHT_WP));
      act(listEl, 'short', b => addMember(b.dataset.ds, NIGHT_WP, { staffId: null, name: '부족' }, null));
      act(listEl, 'need', async b => {
        if (addBusy) return;
        addBusy = true;
        try { if (await A.setNeed(b.dataset.ds, NIGHT_WP, 'night', +b.dataset.v)) await after(b.dataset.ds, `야간 ${b.dataset.v}명으로 바꿨어요`); }
        finally { addBusy = false; }
      });
      act(listEl, 'shorttog', async b => {
        if (addBusy) return;
        const x = b.dataset.ds, info = A.store.day(x, NIGHT_WP), list = info.night ? info.night.members.filter(p => p.short) : [];
        if (!list.length) return void addMember(x, NIGHT_WP, { staffId: null, name: '부족' }, null);
        addBusy = true;
        try { for (const m of list) if (await A.api.rpc('admin_remove_night_member', { p_admin_id: sid(), p_id: Number(m.id) }, { quiet: true }) === false) break; await after(x, '부족 표시를 껐어요'); }
        finally { addBusy = false; }
      });
      act(listEl, 'shortdn', async b => {
        if (addBusy) return;
        const x = b.dataset.ds, info = A.store.day(x, NIGHT_WP), m = info.night && info.night.members.filter(p => p.short).pop();
        if (!m) return;
        addBusy = true;
        try { if (await A.api.rpc('admin_remove_night_member', { p_admin_id: sid(), p_id: Number(m.id) }) !== false) await after(x, '부족 자리를 뺐어요'); }
        finally { addBusy = false; }
      });
      listEl.querySelectorAll('[data-nhope]').forEach(b => b.onclick = () => { b.disabled = true; addMember(b.dataset.ds, NIGHT_WP, { staffId: Number(b.dataset.nhope), name: null }, b.dataset.hn).then(ok => { if (!ok && b.isConnected) b.disabled = false; }); });
      act(listEl, 'hours', b => editHours(b.dataset.ds, NIGHT_WP));
      // 멤버를 넣기 전에도 야간만 먼저 열 수 있게 (2026-11-25 사장님 "야간열기 있어야")
      act(listEl, 'open', async b => {
        if (b.getAttribute('aria-busy')) return;
        b.setAttribute('aria-busy', 'true');
        const x = b.dataset.ds, r = await A.api.rpc('admin_set_night', { p_admin_id: sid(), p_date: x, p_workplace: NIGHT_WP, p_on: true, p_hours: DEFAULT_HOURS });
        if (r === false) { b.removeAttribute('aria-busy'); return; }
        await after(x, '야간을 열었어요');
      });
      act(listEl, 'day', b => A.dayEdit(b.dataset.ds, NIGHT_WP));
      act(listEl, 'rm', b => {
        const x = b.closest('[data-ds]').dataset.ds, info = A.store.day(x, NIGHT_WP);
        const mem = info.night && info.night.members.find(p => p.id === Number(b.dataset.id));
        if (mem) remove(mem);
      });
    }
    if (bar && A.bindDraft) A.bindDraft(listEl);
  }
  // 야간 시간은 글 그대로 (ARCH "Night hours are free text"). 비우면 운영 기본값
  async function editHours(ds, wp) {
    const info = A.store.day(ds, wp), cur = info.night ? info.night.hours : '';
    const v = await A.prompt({ title: '야간 시간', text: `${A.fmt(ds)} ${wp} · 손님 페이지에 그대로 표시돼요`, label: '영업시간 (시작한 날 기준)', value: cur || DEFAULT_HOURS, ok: '저장' });
    if (v === null) return;
    const hrs = v || DEFAULT_HOURS;
    if (hrs === cur) return;
    const r = await A.api.rpc('admin_set_night', { p_admin_id: sid(), p_date: ds, p_workplace: wp, p_on: true, p_hours: hrs });
    if (r === false) return;
    await after(ds, '야간 시간을 바꿨어요');
  }
  A.view('night', {
    title: d => `${d.getFullYear()}년 ${d.getMonth() + 1}월`,
    isNow: d => sameYM(d, A.today()),
    now: ['이번 달', '이번 달로'],
    step: stepMonth,
    chips: false,
    render: renderNight,
  });

  // ───────────────────────── 야간 멤버 넣기 · 빼기 (A.night) ─────────────────────────
  // 야간 문항 라벨의 날짜(예: "8/1-8/2 ...")가 대상 날짜를 포함하는지 (운영 nightCovers)
  function nightCovers(label, year, target) {
    const mt = String(label).match(/(\d{1,2})\/(\d{1,2})(?:\s*[-~]\s*(\d{1,2})\/(\d{1,2}))?/);
    if (!mt) return false;
    const ymd2 = (mo, d) => `${year}-${A.pad(mo)}-${A.pad(d)}`;
    const start = ymd2(+mt[1], +mt[2]), end = mt[3] ? ymd2(+mt[3], +mt[4]) : start;
    return target >= start && target <= end;
  }
  let addBusy = false;
  // 넣기 전에 그날 야간이 꺼져 있으면 켜요. 켜기에 실패하면 멈춰요 (운영 ensureNightOn 은 결과를 안 봐서 고침)
  // quiet: 명단에 없는 이름이지만 손님 페이지에 '게스트'로 표시하지 않기 (supabase-v2-guest-label.sql 적용 뒤에만)
  async function addMember(ds, wp, { staffId = null, name = null, quiet = false }, who, close) {
    if (addBusy) return false;
    if (!A.session) { if (A.auth && A.auth.openLogin) A.auth.openLogin(); return false; }
    addBusy = true;
    try {
      await A.store.ensure(ds, ds);
      let opened = false;
      const cur = A.store.day(ds, wp).night;
      if (!cur || cur.auto) {
        if (!await ensureOn(ds, wp)) return false;
        opened = !cur;
      }
      const r = await A.api.rpc('admin_add_night_member', { p_admin_id: sid(), p_date: ds, p_workplace: wp, p_staff_id: staffId == null ? null : Number(staffId), p_name: name });
      const lr = r !== false && quiet ? await A.api.rpc('admin_set_guest_label', { p_admin_id: sid(), p_date: ds, p_workplace: wp, p_name: name, p_show: false }) : null;
      if (r !== false && close) close();
      A.store.invalidate(ds, ds);
      await A.render({ keep: true });
      if (r === false) return false;
      A.toast((who ? (opened ? `야간을 열고 ${who}님을 넣었어요` : `${who}님을 야간에 넣었어요`) : (opened ? '야간을 열고 부족 자리를 넣었어요' : '부족 자리를 넣었어요')) + (quiet && lr !== false ? ' · 게스트 표시 없이' : ''));
      return true;
    } finally { addBusy = false; }
  }
  async function openAdd(ds, wp = NIGHT_WP) {
    if (!A.session) { if (A.auth && A.auth.openLogin) A.auth.openLogin(); return; }
    const [, busy] = await Promise.all([A.store.ensure(ds, ds), A.store.busy(ds)]);
    const info = A.store.day(ds, wp);
    const members = info.night ? info.night.members : [];
    const taken = new Set(members.filter(x => x.staffId != null).map(x => Number(x.staffId)));
    const takenGuests = new Set(members.filter(x => x.staffId == null && !x.short).map(x => x.name));
    const staff = (A.store.staff() || []).filter(s => !taken.has(Number(s.id)));
    const listHtml = qv => {
      const q = qv.toLowerCase();
      const rows = staff.filter(s => q ? String(s.name || '').toLowerCase().includes(q) : !A.store.quiet(s)).map(s =>
        `<button class="lrow" data-staff="${s.id}" data-name="${esc(s.name)}">${A.avatar(s)}<span class="lm"><span class="lt">${A.nm(s.name)}</span></span>${busy.has(Number(s.id)) ? '<span class="spk-n">다른 근무</span>' : ''}${I.plus}</button>`).join('');
      const exact = (A.store.staff() || []).some(s => s.raw === qv);
      const fresh = qv && !exact && !takenGuests.has(qv)
        ? `<button class="lrow" data-guest="${esc(qv)}">${A.avatar(qv)}<span class="lm"><span class="lt">'${esc(qv)}' 게스트로 넣기</span></span>${I.plus}</button>`
          + (A.guestLabel ? `<button class="lrow" data-guest="${esc(qv)}" data-quiet>${A.avatar(qv)}<span class="lm"><span class="lt">'${esc(qv)}' 게스트 표시 없이 넣기</span></span>${I.plus}</button>` : '') : '';
      return (rows + fresh) || '<div class="none">넣을 수 있는 사람이 없어요</div>';
    };
    const note = info.night ? '' : `<br>야간이 함께 열려요 (${esc(DEFAULT_HOURS)})`;
    A.sheet({
      title: '야간에 멤버 넣기',
      html: `<p class="sheet-p">${esc(A.fmt(ds))} ${esc(wp)}${note}</p>
        <div class="nm-cands" data-cands><span class="spin"></span></div>
        <input class="fld" data-q maxlength="20" placeholder="이름 검색 또는 게스트 이름" autocomplete="off" aria-label="이름 찾기">
        <div class="pick-list" data-pl>${listHtml('')}</div>`,
      actions: [{ label: '부족 자리 넣기', onClick: close => addMember(ds, wp, { staffId: null, name: '부족' }, null, close) }],
      onOpen: (el, close) => {
        const q = el.querySelector('[data-q]'), pl = el.querySelector('[data-pl]');
        const bind = () => pl.querySelectorAll('[data-staff],[data-guest]').forEach(b => b.onclick = () => {
          if (b.dataset.staff) addMember(ds, wp, { staffId: Number(b.dataset.staff), name: null }, b.dataset.name, close);
          else addMember(ds, wp, { staffId: null, name: b.dataset.guest, quiet: 'quiet' in b.dataset }, b.dataset.guest, close);
        });
        q.oninput = () => { pl.innerHTML = listHtml(q.value.trim()); bind(); };
        bind();
        loadCands(el.querySelector('[data-cands]'), ds, wp, taken, close);
      },
    });
  }
  // '가능'이라고 낸 사람 (그날을 덮는 야간 문항 기준, 운영 loadNmCands)
  async function loadCands(box, ds, wp, taken, close) {
    const ym = A.ymOf(ds);
    const [qs, ans] = await Promise.all([A.store.nightQuestions(ym), A.store.answers(ym)]);
    if (!box.isConnected) return;
    if (!qs.length) { box.innerHTML = '<p class="nm-note">이 달 야간 문항이 없어요</p>'; return; }
    const byq = {};
    ans.forEach(a => { if (a.qkey && a.qkey.indexOf('n:') === 0) (byq[a.qkey.slice(2)] = byq[a.qkey.slice(2)] || []).push(a); });
    const yr = Number(ym.split('-')[0]);
    const covering = qs.find(n => n.date === ds && (!n.wp || n.wp === wp)) || qs.find(n => nightCovers(n.label, yr, ds));
    const defId = String((covering || qs[0]).id);
    const sel = qs.length > 1
      ? `<select class="fld" data-qsel aria-label="야간 문항">${qs.map(n => `<option value="${n.id}"${String(n.id) === defId ? ' selected' : ''}>${esc(n.label)}</option>`).join('')}</select>`
      : `<p class="nm-note">${esc(qs[0].label)}</p>`;
    box.innerHTML = `<div class="nm-t">야간 가능</div>${sel}<div data-chips></div>`;
    const chipsEl = box.querySelector('[data-chips]'), qsel = box.querySelector('[data-qsel]');
    const draw = () => {
      const qid = qsel ? qsel.value : defId, seen = new Set(), list = [];
      (byq[qid] || []).forEach(r => {
        const id = Number(r.staffId);
        if (r.choice === '가능' && r.staffId != null && !taken.has(id) && !seen.has(id)) { seen.add(id); list.push({ id, name: r.staffName }); }
      });
      list.sort((x, y) => String(x.name).localeCompare(String(y.name), 'ko'));
      chipsEl.innerHTML = list.length
        ? `<div class="nm-chips">${list.map(c => `<button class="nm-chip" data-pick="${c.id}" data-name="${esc(c.name)}">${A.nm(c.name)}</button>`).join('')}</div>`
        : '<p class="nm-note">가능한 사람이 없어요</p>';
      chipsEl.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => addMember(ds, wp, { staffId: Number(b.dataset.pick), name: null }, b.dataset.name, close));
    };
    if (qsel) qsel.onchange = draw;
    draw();
  }
  // member: store 의 Night ({id, date, wp, name, short})
  async function remove(member) {
    if (!member || member.id == null) return false;
    const short = !!member.short, name = member.name || '';
    const where = member.date ? `${A.fmt(member.date)} ${member.wp || NIGHT_WP}` : '';
    if (!await A.confirm({ title: short ? '이 부족 자리를 뺄까요?' : `${name}님을 야간에서 뺄까요?`, text: where, ok: '빼기', danger: true })) return false;
    const r = await A.api.rpc('admin_remove_night_member', { p_admin_id: sid(), p_id: Number(member.id) });
    if (r === false) return false;
    await after(member.date || null, short ? '부족 자리를 뺐어요' : `${name}님을 야간에서 뺐어요`);
    return true;
  }
  // 야간이 DB 에 아직 안 열렸으면(없거나, 문항만 있어 화면에만 보이는 날) 기본 시간으로 열어요
  async function ensureOn(ds, wp) {
    const n = A.store.day(ds, wp).night;
    if (n && !n.auto) return true;
    return await A.api.rpc('admin_set_night', { p_admin_id: sid(), p_date: ds, p_workplace: wp, p_on: true, p_hours: DEFAULT_HOURS }) !== false;
  }
  A.night = { openAdd, remove, add: addMember, ensureOn, DEFAULT_HOURS };
}
