// 스케줄 화면 틀(보기 전환·편집·매장 칩·날짜 줄·달력 시트) + 일별 보기 + 관리자 편집 도구
// 주간·월간·야간은 11-views.js 가 App.view() 로 등록해요. 끌어 옮기기는 13-drag.js (App.drag.bind).
// 운영 staff.html: 렌더 2052-2147, 근무 카드 2170-2220, 근무 시트 2223-2310, 달력 1732-1753
{
  const A = window.App;
  const S = A.state, I = A.ICON, esc = A.esc;
  const VIEWS = [['day', '일별'], ['week', '주간'], ['month', '월간'], ['night', '야간'], ['glance', '한눈에']];
  const NIGHT_DEFAULT = '주간 16:00~23:00 · 야간 23:00~익일 05:00';
  const me = () => A.session;
  const isMine = p => !!(me() && p.staffId != null && p.staffId === me().id);
  const where = (ds, wp) => `${A.fmt(ds)} ${A.storeName(wp)}`;
  const v2db = () => !!(A.features && A.features.v2db);
  const rpc = (fn, args, opt) => A.api.rpc(fn, args, opt);
  const adminId = () => (me() ? me().id : null);
  // 쓰기 성공 뒤: 캐시 비우기 → 다시 그리기 → 알림
  async function done(ds, msg, all = false) {
    if (all) A.store.invalidateAll(); else A.store.invalidate(ds, ds);
    await A.render({ keep: true });
    if (msg) A.toast(msg);
  }

  // ── 모든 보기가 같이 쓰는 도우미 (공개 전 달) ──
  // 주 단위 팀은 그 날이 든 기간을, 아니면 그 달을 공개해요
  A.draftBar = ds => { const p = A.unit.at(ds); return `<div class="draft-bar">${I.lock}<span><b>${p ? A.unit.name(p.starts) : `${+String(ds).slice(5, 7)}월`} 작성 중</b> · 관리자에게만 공개</span><button class="btn sm primary" data-publish="${p ? p.starts : A.ymOf(ds)}">공개하기</button></div>`; };
  A.lockedMonth = () => A.emptyBox('lock', '스케줄 공개 전이에요');
  A.bindDraft = root => root.querySelectorAll('[data-publish]').forEach(b => b.onclick = async () => {
    const ym = b.dataset.publish, m = +ym.slice(5); if (A.unit.isP(ym)) return void A.adminActs.setStage(b, ym, 'publish');
    if (!await A.confirm({ title: `${m}월 스케줄을 공개할까요?`, text: '직원과 손님에게 공개돼요.', ok: '공개하기' })) return;
    const r = await rpc('admin_set_published', { p_admin_id: adminId(), p_ym: ym, p_pub: true, ...A.teamArg() });
    if (r === false) return;
    if (v2db()) A.api.notify({ event: 'published', ym, ...(A.teamsLive ? { team: A.teamId() } : {}) });   // 직원들에게 (v2 DB 가 있을 때만)
    await done(`${ym}-01`, `${m}월 스케줄을 공개했어요`, true);
  });

  // ── 스케줄 화면 ──
  function chipsHtml() {
    const looks = S.view === 'glance' ? [] : A.lookStores(), list = [...A.FLOORS, ...looks.map(w => [w, A.floorOf(w)])];   // 내 팀 매장 먼저, 다른 팀 매장은 보기만
    const chip = (wp, inner, cls = '') => { const t = A.THEMES[wp];
      return `<button class="chip${cls}${S.wp === wp ? ' on' : ''}" data-chip="${wp}" aria-pressed="${S.wp === wp}" style="--c:${t.cl || t.c};--cs:${t.cs};--ci:${t.ci}">${inner}</button>`; };
    const n = list.length;
    if (n < 2) return '';                                  // 매장이 하나면 고를 것이 없어요
    return `<div class="chips${n > 3 ? ' many' : ''}" style="--n:${n}" role="group" aria-label="매장">${chip('전체', '<b>전체</b>', ' all')}${list.map(([wp, fl]) =>
      chip(wp, `<img src="${A.logo(wp)}" alt=""><span class="ct"><b>${esc(wp)}</b>${fl || A.isHidden(wp) ? `<small>${[esc(fl), A.isHidden(wp) ? '가림' : ''].filter(Boolean).join(' ')}</small>` : ''}</span>`)).join('')}</div>`;
  }

  A.screen('schedule', { async render(el) {
    const admin = A.isAdmin();
    const v = A.views[S.view];
    const nav = v || A.views.day;                         // 아직 등록 안 된 보기: 날짜 줄은 일별 규칙으로
    el.dataset.theme = A.themeKey(S.wp);
    el.innerHTML = `<div class="sched-h"><div class="seg" role="tablist" aria-label="보기">${VIEWS.map(([k, l]) => `<button data-v="${k}" role="tab" aria-selected="${S.view === k}" class="${S.view === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      ${v && v.chips === false ? '' : chipsHtml()}
      <div class="datebar sched-date"><button class="nav" data-step="-1" aria-label="이전">${I.prev}</button><button class="dlabel" data-cal></button><button class="nav" data-step="1" aria-label="다음">${I.next}</button></div>
      <div class="subline"><span class="today-tag" data-today-tag hidden></span><button class="today-btn" data-today hidden></button></div>
      <div id="list"></div>`;
    const q = s => el.querySelector(s);
    const title = nav.title(S.date), now = nav.isNow(S.date), [tagT, btnT] = nav.now || ['오늘', '오늘로'];
    q('[data-cal]').textContent = title;
    q('[data-cal]').setAttribute('aria-label', `${title} · 눌러서 날짜 고르기`);
    q('[data-today-tag]').textContent = tagT; q('[data-today-tag]').hidden = !now;
    q('[data-today]').textContent = btnT; q('[data-today]').hidden = now;
    el.querySelectorAll('.sched-h [data-v]').forEach(b => b.onclick = () => { if (S.view === b.dataset.v) return; S.view = b.dataset.v; S.dir = 0; if (S.view === 'glance' && A.looking(S.wp)) S.wp = '전체'; A.render(); });
    el.querySelectorAll('.chips [data-chip]').forEach(b => b.onclick = () => { if (S.wp === b.dataset.chip) return; S.wp = b.dataset.chip; S.dir = 0; A.render(); });
    el.querySelectorAll('.datebar [data-step]').forEach(b => b.onclick = () => { const dir = +b.dataset.step; S.date = nav.step(S.date, dir); S.dir = dir; A.render(); });
    q('[data-today]').onclick = () => { const t = A.today(); S.dir = A.ymd(S.date) < t ? 1 : -1; S.date = A.parse(t); A.render(); };
    q('[data-cal]').onclick = () => openCalendar();
    const list = q('#list');
    if (!v) list.innerHTML = A.emptyBox('cal', '준비 중인 보기예요', '다른 보기를 골라 주세요');
    else await v.render(list, { ds: A.ymd(S.date), wp: S.wp, admin, edit: admin });
    if (!S.quiet) list.classList.add(S.dir > 0 ? 'anim-r' : S.dir < 0 ? 'anim-l' : 'anim-f');
    A.bindDraft(list);
    if (panel) await paintPanel();
  } });

  // ── 달력 시트 (운영 openCalendar/renderCal) ──
  function openCalendar() {
    const sel = A.ymd(S.date);
    let y = S.date.getFullYear(), m = S.date.getMonth();
    const grid = () => {
      const t = A.today(), first = new Date(y, m, 1).getDay(), n = new Date(y, m + 1, 0).getDate();
      let h = '';
      for (let i = 0; i < first; i++) h += '<span class="calp-c blank" aria-hidden="true"></span>';
      for (let d = 1; d <= n; d++) {
        const ds = A.ymd(new Date(y, m, d)), dow = new Date(y, m, d).getDay();
        h += `<button class="calp-c${dow === 0 ? ' sun' : dow === 6 ? ' sat' : ''}${ds === t ? ' today' : ''}${ds === sel ? ' sel' : ''}" data-d="${ds}" aria-label="${A.fmt(ds)}"${ds === sel ? ' aria-current="date"' : ''}>${d}</button>`;
      }
      return h;
    };
    const html = `<div class="calp"><div class="calp-h"><button class="nav" data-cm="-1" aria-label="이전 달">${I.prev}</button><b data-ct></b><button class="nav" data-cm="1" aria-label="다음 달">${I.next}</button></div>
      <div class="calp-dow">${A.DAYS.map((x, i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${x}</span>`).join('')}</div><div class="calp-g" data-cg></div></div>`;
    A.sheet({ title: '날짜 고르기', html, onOpen: (wrap, close) => {
      const paint = () => {
        wrap.querySelector('[data-ct]').textContent = `${y}년 ${m + 1}월`;
        const g = wrap.querySelector('[data-cg]');
        g.innerHTML = grid();
        g.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { close(); S.date = A.parse(b.dataset.d); S.dir = 0; A.render(); });
      };
      wrap.querySelectorAll('[data-cm]').forEach(b => b.onclick = () => { const d = new Date(y, m + +b.dataset.cm, 1); y = d.getFullYear(); m = d.getMonth(); paint(); });
      paint();
    } });
  }

  // ── 일별 보기 ──
  const igBtn = p => { const u = !p.guest ? A.igUrl(p.insta) : null;
    return u ? `<a class="ig" href="${esc(u)}" target="_blank" rel="noopener" aria-label="${esc(p.name)} 인스타그램"><span>${I.ig}</span></a>` : ''; };
  const itemAttrs = (p, night) => night
    ? ` data-night-id="${p.id}" data-date="${esc(p.date)}" data-wp="${esc(p.wp)}" data-name="${esc(p.name)}"`
    : ` data-shift-id="${p.id}" data-date="${esc(p.date)}" data-wp="${esc(p.wp)}" data-name="${esc(p.empty ? '빈 자리' : p.name)}"`;
  const moreBtn = (p, night, label) => `<button class="more" data-more="${night ? 'n' : 's'}:${p.id}" aria-label="${esc(label)} 근무 바꾸기">${I.more}</button>`;

  const fillBtn = (p, k) => `<button class="btn sm" data-fill="${k}" data-fwp="${esc(p.wp)}" aria-label="${esc(where(p.date, p.wp))} ${k === 'nadd' ? '야간' : '빈 자리'}에 넣기">넣기</button>`;
  function memberRow(p, ctx, night, sm) {
    if (night && p.short && p.virtual) return `<div class="row short${sm ? ' sm' : ''}"><span class="av empty">${I.plus}</span><span class="nm">부족</span>${ctx.edit ? fillBtn(p, 'nadd') : ''}</div>`;
    if (night && p.short) {
      return `<div class="row short${sm ? ' sm' : ''}"${itemAttrs(p, true)}><span class="av empty">${I.plus}</span><span class="nm">부족</span>${ctx.edit ? moreBtn(p, true, '부족') : ''}</div>`;
    }
    const mine = isMine(p);
    const seek = !night && p.status === 'seeking_sub' ? '<span class="seek">대타 구하는 중</span>' : '';
    let tail, hasSub = false;
    if (ctx.edit) tail = igBtn(p) + moreBtn(p, night, p.name);
    else {
      const sub = !night && mine && !ctx.look && !ctx.admin && p.status === 'confirmed'
        ? `<button class="btn sm sub-btn" data-sub="${p.id}" aria-label="${esc(where(p.date, p.wp))} 대타 구하기">${sm ? '대타' : '대타 구하기'}</button>` : '';
      hasSub = !!sub;
      tail = sub && sm ? sub : sub + igBtn(p);   // 좁은 칸: 내 줄은 대타 버튼만
    }
    return `<div class="row${sm ? ' sm' : ''}${mine ? ' me' : ''}"${ctx.look ? '' : itemAttrs(p, night)}>${A.avatar(p.guest ? p.name : { name: p.name, avatar: p.avatar, id: p.staffId })}<span class="nm">${A.cellNm(p)}</span>${p.guest ? '<span class="gbadge">게스트</span>' : ''}${mine && !(sm && hasSub) ? '<span class="mybadge">나</span>' : ''}${seek}${tail}</div>`;
  }
  function slotRow(s, ctx) {
    let side = '', sub = '';
    const apps = s.applicants || [];
    if (s.virtual) return `<div class="row slot"><span class="av empty">${I.plus}</span><span class="nm">빈 자리</span>${ctx.admin ? fillBtn(s, 'add') : `<button class="btn sm" data-slot-apply="${esc(s.id)}">신청하기</button>`}</div>`;
    if (ctx.admin) {
      if (apps.length === 1) { sub = `${esc(apps[0].name)}님 신청`;
        side = `<div class="slot-a"><button class="btn sm ghost" data-app-no="${apps[0].appId}" data-slot="${s.id}">거절</button><button class="btn sm" data-app-ok="${apps[0].appId}" data-slot="${s.id}">수락</button></div>`; }
      else if (apps.length > 1) { sub = `신청 ${apps.length}명`; side = `<button class="btn sm" data-slot-pick="${s.id}">고르기</button>`; }
      else sub = '신청 없음';
      if (ctx.edit) side += moreBtn(s, false, '빈 자리');
    } else {
      const mine = !!me() && apps.some(a => a.staffId === me().id);
      sub = mine ? '수락 대기 중' : '';
      side = mine ? `<button class="btn sm ghost" data-slot-cancel="${s.id}">신청 취소</button>` : `<button class="btn sm" data-slot-apply="${s.id}">신청하기</button>`;
    }
    return `<div class="row slot"${itemAttrs(s, false)}><span class="av empty">${I.plus}</span><span class="nm">빈 자리${sub ? `<span class="ap">${sub}</span>` : ''}</span>${side}</div>`;
  }
  function floorTools(info) {
    const b = (k, l) => `<button class="btn sm" data-tool="${k}" data-twp="${info.wp}">${l}</button>`;
    if (info.closed) return `<div class="ftools">${b('closed', info.rest ? '이 날만 열기' : '휴무 풀기')}</div>`;
    const add = info.night ? b('add', '+ 주간에 넣기') + b('nadd', '+ 야간에 넣기') : b('add', '+ 근무 넣기');
    return `<div class="ftools">${add}${b('event', info.event ? '이벤트 바꾸기' : '이벤트')}${A.hasNight(info.wp) || info.night ? b('night', info.night ? '야간 시간' : '야간 열기') : ''}${b('closed', '휴무로')}</div>`;
  }
  // 영업시간 글은 그대로 보여 줘요. '주간 … · 야간 …' 모양이면 칸 머리에 나눠 싣고, 아니면 한 줄로 (손님 페이지와 같음)
  function dnHtml(info, ctx) {
    const hrs = info.night.hours;
    const pick = k => ((String(hrs).match(new RegExp(k + '\\s*([^·]+)')) || [])[1] || '').trim();
    const dh = pick('주간'), nh = pick('야간');
    const sm = !ctx.edit;                                  // 편집 중에는 이름이 잘리지 않게 위아래로 쌓음
    const people = info.night.members.filter(p => !p.short);
    const col = (cls, head, h, count, html, empty) => `<div class="dn-col${cls}"><div class="dn-h">${head}<span>${count}명</span>${h ? `<small>${esc(h)}</small>` : ''}</div>${html || `<div class="none">${empty}</div>`}</div>`;
    const dayHtml = info.shifts.map(p => memberRow(p, ctx, false, sm)).join('') + info.slots.map(s => slotRow(s, ctx)).join('');
    const nightHtml = info.night.members.map(p => memberRow(p, ctx, true, sm)).join('');
    return `${(!dh && !nh) ? `<div class="hrs-line">${esc(hrs)}</div>` : ''}<div class="dn${sm ? '' : ' stack'}">${col('', '<b>주간</b>', dh, info.shifts.length, dayHtml, '없음')}${col(' night', `${I.moon}<b>야간</b>`, nh, people.length, nightHtml, '미정')}</div>`;
  }

  // ── 편집 중 희망자 (출근표 짜기를 스케줄에 합침, 2026-10-28) ──
  // 이 매장을 고른 사람(이 매장에 아직 없을 때) + 상관없음(그날 아무 데도 없을 때). 운영 희망자 넣기와 같은 기준
  const ansCache = {};
  async function hopeData(ds) {
    const ym = `${A.teamId()}|${A.ymOf(ds)}`, c = ansCache[ym], [busy] = await Promise.all([A.store.busy(ds), A.store.ensureLook(ds)]);
    if (!c || Date.now() - c.at > 60000) { const [list, nq] = await Promise.all([A.store.answers(A.ymOf(ds)), A.store.nightQuestions(A.ymOf(ds))]); ansCache[ym] = { at: Date.now(), list, nq }; }
    const placed = {};
    A.FLOORS.forEach(([w]) => A.store.day(ds, w).shifts.forEach(x => { if (x.staffId != null) (placed[x.staffId] = placed[x.staffId] || new Set()).add(w); }));
    const day = ansCache[ym].list.filter(a => a.qkey === 'd:' + ds), byName = (a, b) => String(a.staffName).localeCompare(String(b.staffName), 'ko');
    // 다른 매장에 이미 있으면 칩에 그 매장을 작게 적어서 겹치는 걸 알 수 있게
    const elsewhere = (a, w) => A.twice.where(ds, a.staffId, w, busy).join('·');
    // 야간 희망: 그날 그 매장 야간 일정에 '가능'이라고 낸 사람 중 아직 야간에 없는 사람 (2026-11-25 사장님 "희망에 왜 야간은 없냐")
    const nightOf = w => {
      const q = ansCache[ym].nq.find(n => n.date === ds && n.wp === w);
      if (!q) return [];
      const nt = A.store.day(ds, w).night, inIds = new Set((nt ? nt.members : []).filter(m => m.staffId != null).map(m => Number(m.staffId)));
      return ansCache[ym].list.filter(a => a.qkey === 'n:' + q.id && a.choice === '가능' && !inIds.has(Number(a.staffId))).sort(byName);
    };
    return w => ({
      n: nightOf(w),
      p: day.filter(a => a.choice === w && !(placed[a.staffId] && placed[a.staffId].has(w))).map(a => ({ ...a, also: elsewhere(a, w) })).sort(byName),
      any: day.filter(a => a.choice === '상관없음' && !placed[a.staffId]).map(a => ({ ...a, also: elsewhere(a, w) })).sort(byName),
    });
  }
  A.hopeData = hopeData;   // 주간·월간 '희망 N' 도 같은 기준으로 세요
  function hopeHtml(h, w) {
    const chip = (a, any) => `<button class="hchip${any ? ' any' : ''}" data-hope="${esc(a.staffId)}" data-hwp="${esc(w)}" data-hn="${esc(a.staffName)}" aria-label="${esc(a.staffName)}님을 ${esc(w)}에 넣기${a.also ? ` (${esc(a.also)})` : ''}">${A.nm(a.staffName)}${a.also ? `<small>${esc(a.also)}</small>` : ''}${I.plus}</button>`;
    const night = h.n.length ? `<div class="hope"><div class="hope-h"><b>야간 희망</b></div><div class="hchips">${h.n.map(a => `<button class="hchip" data-nhope="${esc(a.staffId)}" data-hwp="${esc(w)}" data-hn="${esc(a.staffName)}" aria-label="${esc(a.staffName)}님을 ${esc(w)} 야간에 넣기">${A.nm(a.staffName)}${I.plus}</button>`).join('')}</div></div>` : '';
    if (!h.p.length && !h.any.length) return night;           // 넣을 사람이 있을 때만 (관리자는 늘 이 화면이라서)
    return `<div class="hope"><div class="hope-h"><b>희망</b>${h.any.length ? '<span>흐린 이름은 상관없음</span>' : ''}</div><div class="hchips">${h.p.map(a => chip(a, false)).join('')}${h.any.map(a => chip(a, true)).join('')}</div></div>` + night;
  }
  // 부족 상태와 빈 자리 (2026-11-25 사장님: "부족 상태" 는 빈 자리와 별개)
  //   부족: 날짜 · 매장마다 켜고 끄는 표시 (day_short, 직원만 봐요). DB 함수가 있을 때만 보여요 (A.dayShort)
  //   빈 자리: 직원이 신청하는 자리 − 숫자 ＋.  야간 부족: 야간 멤버의 '부족' 자리 − 숫자 ＋
  function stepHtml(info) {
    const wp = esc(info.wp);
    const one = (k, label, n) => `<div class="nt-step" role="group" aria-label="${wp} ${label}"><b>${label}</b><button data-step="${k}-" data-swp="${wp}" aria-label="${label} 하나 빼기"${n ? '' : ' disabled'}>−</button><output>${n}</output><button data-step="${k}+" data-swp="${wp}" aria-label="${label} 하나 넣기">＋</button></div>`;
    const flag = A.dayShort ? `<div class="nt-step"><button class="nt-tog" data-step="s!" data-swp="${wp}" aria-pressed="${info.short}" aria-label="${wp} 부족 상태 ${info.short ? '끄기' : '켜기'}">부족</button></div>` : '';
    // 기본 인원이 있는 날은 빈 자리를 셈해서 보여 주니, 자리 수가 아니라 이 날의 인원을 고쳐요
    const need = (k, label, n, base) => `<div class="nt-step" role="group" aria-label="${wp} ${label}"><b>${label}</b><button data-step="${k}-" data-swp="${wp}" aria-label="${label} 하나 줄이기"${n ? '' : ' disabled'}>−</button><output>${n}</output><button data-step="${k}+" data-swp="${wp}" aria-label="${label} 하나 늘리기">＋</button>${base != null && base !== n ? `<button class="nt-tog" data-step="${k}0" data-swp="${wp}">기본 ${base}명으로</button>` : ''}</div>`;
    return flag + (info.dayNeed != null ? need('D', info.nightNeed != null ? '주간 인원' : '이 날 인원', info.dayNeed, info.dayBase) : one('d', '빈 자리', info.slots.length))
      + (info.nightNeed != null ? need('N', '야간 인원', info.nightNeed, info.nightBase) : info.night ? one('n', '야간 부족', info.night.members.filter(m => m.short).length) : '');
  }
  let stepping = false;
  async function step(ds, b) {
    if (stepping) return;
    const wp = b.dataset.swp, k = b.dataset.step, info = A.store.day(ds, wp);
    stepping = true;
    try {
      if (/^[DN]/.test(k)) {
        const f = k[0] === 'D' ? 'day' : 'night', n = info[f + 'Need'], v = k[1] === '0' ? null : n + (k[1] === '+' ? 1 : -1);
        if (await A.setNeed(ds, wp, f, v)) await done(ds, v == null ? '기본 인원으로 돌렸어요' : `${f === 'night' ? '야간' : '주간'} ${v}명으로 바꿨어요`);
      }
      else if (k === 's!') { if (await rpc('admin_set_day_short', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_on: !info.short }) !== false) await done(ds, info.short ? '부족 표시를 껐어요' : '부족으로 표시했어요'); }
      else if (k === 'd+') { if (await rpc('admin_add_shift', { p_admin_id: adminId(), p_work_date: ds, p_workplace: wp, p_start: '', p_end: '', p_assignee: null, p_memo: null, p_guest: null }) !== false) await done(ds, '빈 자리를 넣었어요'); }
      else if (k === 'd-') {
        // 신청한 사람이 없는 자리부터 빼요. 신청이 걸린 자리뿐이면 물어봐요
        const free = info.slots.filter(s => !s.applicants.length), s = free.length ? free[free.length - 1] : info.slots[info.slots.length - 1];
        if (!s) return;
        if (!free.length && !await A.confirm({ title: '신청이 들어온 자리예요. 뺄까요?', text: `${where(ds, wp)} · 신청 ${s.applicants.length}명`, ok: '빼기', danger: true })) return;
        if (await rpc('admin_delete_shift', { p_admin_id: adminId(), p_shift_id: Number(s.id) }) !== false) await done(ds, '빈 자리를 뺐어요');
      }
      else if (k === 'n+') await A.night.add(ds, wp, { staffId: null, name: '부족' }, null);
      else { const m = info.night && info.night.members.filter(x => x.short).pop(); if (m && await rpc('admin_remove_night_member', { p_admin_id: adminId(), p_id: Number(m.id) }) !== false) await done(ds, '부족 자리를 뺐어요'); }
    } finally { stepping = false; }
  }
  let hoping = false;
  async function addHope(ds, b) {
    if (hoping) return;
    hoping = true; b.disabled = true; b.setAttribute('aria-busy', 'true');
    try {
      const wp = b.dataset.hwp, name = b.dataset.hn;
      const x = await A.twice.put({ ds, wp, id: Number(b.dataset.hope), name, write: () => rpc('admin_assign_from_submission', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_staff_ids: [Number(b.dataset.hope)] }) });
      if (!x) { b.disabled = false; b.removeAttribute('aria-busy'); return; }
      await done(ds); A.twice.tell(ds, x, x.r === 0 ? `${name}님은 이미 ${A.storeName(wp)}에 있어요` : A.twice.said(x, name, wp));
    } finally { hoping = false; }
  }

  // 다른 팀 매장 한 곳. 단추와 숫자 없이 손님 화면에 나오는 것만. 전체에서는 쉬는 곳과 빈 곳을 빼요
  const LOOK = { admin: false, edit: false, look: true };
  function lookFloor(info, all) {
    const { wp: w, closed, night } = info, empty = !info.shifts.length && !night;
    if (all && (info.draft || closed || empty)) return '';
    const guests = [...info.shifts, ...(night ? night.members : [])].filter(p => p.guest).length;
    const inner = closed ? A.emptyBox('closed', '휴무일이에요') : (info.event ? `<div class="event"><span class="ev-tag">이벤트</span><span class="ev-name">${esc(info.event)}</span></div>` : '')
      + (night ? dnHtml(info, LOOK) : info.shifts.map(p => memberRow(p, LOOK, false)).join('') || '<div class="none">근무 없음</div>');
    return `<section class="floor" data-theme="${A.themeKey(w)}" data-look="${esc(w)}"><div class="floor-h"><span class="store"><img src="${A.logo(w)}" alt="">${A.floorOf(w) ? `<span class="fl">${esc(A.floorOf(w))}</span>` : ''}<b>${esc(w)}</b></span><span class="cnt">${!closed && guests ? `<span class="gcount">게스트 ${guests}</span>` : ''}${closed ? '휴무' : night ? `주간 ${info.shifts.length} · 야간 ${night.members.length}` : `${info.shifts.length}명`}</span></div>${inner}</section>`;
  }
  const lookOne = info => !info ? A.emptyBox('cal', '불러오지 못했어요', '당겨서 새로고침해 주세요') : info.draft ? A.lockedMonth() : lookFloor(info, false);

  async function renderDayList(list, { ds, wp, admin, edit, inPanel = false }) {
    const looks = inPanel ? [] : wp === '전체' ? A.lookStores() : A.looking(wp) ? [wp] : [];
    const [ok] = await Promise.all([A.store.ensure(ds, ds), looks.length ? A.store.ensureLook(ds, ds) : null]);
    const others = looks.map(w => A.store.look(ds, w)).filter(Boolean);
    if (looks[0] === wp) { list.innerHTML = lookOne(others[0]); return; }
    const seen = others.map(x => lookFloor(x, true)).join('');
    if (A.store.isDraft(ds) && !admin) { list.innerHTML = seen || A.lockedMonth(); return; }
    if (!ok) { list.innerHTML = A.emptyBox('cal', '불러오지 못했어요', '당겨서 새로고침해 주세요'); return; }
    const all = wp === '전체';
    edit = !!(admin && edit);
    const ctx = { admin, edit };
    const hopes = edit ? await hopeData(ds) : null;
    let html = admin && !inPanel && A.store.isDraft(ds) ? A.draftBar(ds) : '', shown = 0, closedAll = true;
    (all ? A.FLOORS.map(f => f[0]) : [wp]).forEach(w => {
      const info = A.store.day(ds, w);
      if (!info.closed) closedAll = false;
      const empty = !info.shifts.length && !info.night && !info.slots.length;
      if (all && !edit && (info.closed || empty)) return;
      shown++;
      let inner = edit ? floorTools(info) : '';
      if (info.closed) inner += all || edit ? '<div class="none">휴무일이에요</div>' : A.emptyBox('closed', '휴무일이에요');
      else {
        if (info.event) inner += `<div class="event"><span class="ev-tag">이벤트</span><span class="ev-name">${esc(info.event)}</span></div>`;
        if (info.night) inner += dnHtml(info, ctx);
        else if (!empty) inner += info.shifts.map(p => memberRow(p, ctx, false)).join('') + info.slots.map(s => slotRow(s, ctx)).join('');
        else inner += '<div class="none">근무 없음</div>';
        if (edit) inner += stepHtml(info);
        if (hopes) inner += hopeHtml(hopes(w), w);
      }
      const nightPeople = info.night ? info.night.members.filter(p => !p.short) : [];
      const guests = info.shifts.filter(p => p.guest).length + nightPeople.filter(p => p.guest).length;
      const cnt = info.closed ? '휴무' : info.night ? `주간 ${info.shifts.length} · 야간 ${nightPeople.length}` : `${info.shifts.length}명`;
      html += `<section class="floor" data-theme="${A.themeKey(w)}" data-drop-wp="${w}" data-date="${ds}"><div class="floor-h"><span class="store"><img src="${A.logo(w)}" alt="">${A.floorOf(w) ? `<span class="fl">${esc(A.floorOf(w))}</span>` : ''}<b>${esc(w)}</b>${A.hidTag(w)}</span><span class="cnt">${!info.closed && info.short ? '<span class="tag red">부족</span>' : ''}${!info.closed && guests ? `<span class="gcount">게스트 ${guests}</span>` : ''}${cnt}</span></div>${inner}</section>`;
    });
    html += seen;
    if (!shown && !seen) html += closedAll ? A.emptyBox('closed', '전 매장 휴무') : A.emptyBox('cal', '등록된 근무가 없어요');
    list.innerHTML = html;
    bindDay(list, ds);
    if (!inPanel) A.drag?.bind?.(list);
  }
  // 주간·월간·야간에서 관리자가 칸을 누르면: 일별과 같은 내용을 시트에 그려요. 고친 뒤 화면을 다시 그릴 때 같이 새로 그려요
  let panel = null;
  const paintPanel = () => renderDayList(panel.body, { ds: panel.ds, wp: panel.wp, admin: true, edit: true, inPanel: true });
  A.dayEdit = (ds, wp) => A.sheet({ title: A.fmt(ds), onClose: () => { panel = null; }, onOpen: el => {
    panel = { ds, wp, body: el.querySelector('.sheet-b') };
    paintPanel();
  } });
  A.view('day', {
    title: d => A.fmt(A.ymd(d)),
    isNow: d => A.ymd(d) === A.today(),
    now: ['오늘', '오늘로'],
    step: (d, dir) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + dir),
    render: renderDayList,
  });

  // ── 일별 동작 ──
  const findShift = (ds, id) => { for (const [w] of A.FLOORS) { const i = A.store.day(ds, w); const s = [...i.shifts, ...i.slots].find(x => String(x.id) === String(id)); if (s) return s; } return null; };
  const findNight = (ds, id) => { for (const [w] of A.FLOORS) { const i = A.store.day(ds, w); const m = i.night && i.night.members.find(x => String(x.id) === String(id)); if (m) return m; } return null; };

  function bindDay(list, ds) {
    list.querySelectorAll('[data-app-ok]').forEach(b => b.onclick = () => { const s = findShift(ds, b.dataset.slot); const a = s && s.applicants.find(x => String(x.appId) === b.dataset.appOk); if (a) approve(s, a); });
    list.querySelectorAll('[data-app-no]').forEach(b => b.onclick = () => { const s = findShift(ds, b.dataset.slot); const a = s && s.applicants.find(x => String(x.appId) === b.dataset.appNo); if (a) reject(s, a); });
    list.querySelectorAll('[data-slot-pick]').forEach(b => b.onclick = () => { const s = findShift(ds, b.dataset.slotPick); if (s) pickApplicant(s); });
    list.querySelectorAll('[data-slot-apply]').forEach(b => b.onclick = () => apply(ds, b.dataset.slotApply, b));
    list.querySelectorAll('[data-slot-cancel]').forEach(b => b.onclick = () => cancelApply(ds, b.dataset.slotCancel));
    list.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { const s = findShift(ds, b.dataset.sub); if (!s) return;
      if (A.swap && A.swap.request) A.swap.request(s); else A.toast('대타 구하기는 준비 중이에요'); });
    list.querySelectorAll('[data-more]').forEach(b => b.onclick = () => { const [k, id] = b.dataset.more.split(':');
      if (k === 'n') { const m = findNight(ds, id); if (m) nightMenu(m); } else { const s = findShift(ds, id); if (s) shiftMenu(s); } });
    list.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => TOOLS[b.dataset.tool](ds, b.dataset.twp));
    list.querySelectorAll('[data-step]').forEach(b => b.onclick = () => step(ds, b));
    list.querySelectorAll('[data-fill]').forEach(b => b.onclick = () => TOOLS[b.dataset.fill](ds, b.dataset.fwp));
    list.querySelectorAll('[data-hope]').forEach(b => b.onclick = () => addHope(ds, b));
    list.querySelectorAll('[data-nhope]').forEach(b => b.onclick = () => { b.disabled = true; A.night.add(ds, b.dataset.hwp, { staffId: Number(b.dataset.nhope), name: null }, b.dataset.hn).then(ok => { if (!ok && b.isConnected) b.disabled = false; }); });
  }

  // 빈 자리 신청 (관리자: 수락·거절 / 직원: 신청·취소)
  let deciding = false;   // 수락·거절 하나 처리 중에는 다른 결정 막기
  async function approve(s, a) {
    if (deciding) return;
    const others = s.applicants.length - 1;
    deciding = true;
    try {
      const x = await A.twice.put({ ds: s.date, wp: s.wp, id: a.staffId, name: a.name, slot: s.id, start: s.start, end: s.end, note: A.twice.rest(others), write: async (st, en, plain) => {
        if (plain && !await A.confirm({ title: `${a.name}님 신청을 수락할까요?`, text: `${where(s.date, s.wp)}${others ? `\n${A.twice.rest(others)}` : ''}`, ok: '수락' })) return false;
        if (await rpc('admin_approve_application', { p_admin_id: adminId(), p_app_id: Number(a.appId) }) === false) return false;
        if (v2db()) A.api.notify({ event: 'application_decided', app_id: Number(a.appId) });   // 신청자들에게 (v2 DB 가 있을 때만)
      } });
      if (!x) return;
      await done(s.date); A.twice.tell(s.date, { ...x, undo: null }, A.twice.said(x, a.name, s.wp));   // 다시 그릴 때까지 막아 둬요
    } finally { deciding = false; }
  }
  async function reject(s, a) {
    if (deciding) return;
    if (!await A.confirm({ title: `${a.name}님 신청을 거절할까요?`, text: v2db() ? `${a.name}님에게 거절 알림이 가요.` : '', ok: '거절하기', danger: true })) return;
    deciding = true;
    try {
      if (await rpc('admin_reject_application', { p_admin_id: adminId(), p_app_id: Number(a.appId) }) === false) return;
      if (v2db()) A.api.notify({ event: 'application_decided', app_id: Number(a.appId) });
      await done(s.date, `${a.name}님 신청을 거절했어요`);
    } finally { deciding = false; }
  }
  function pickApplicant(s) {
    const html = `<p class="sheet-p">${esc(where(s.date, s.wp))}</p><div class="pick-list">${s.applicants.map(a => `<div class="lrow">${A.avatar({ name: a.name, id: a.staffId })}<span class="lm"><span class="lt">${A.nm(a.name)}</span></span><span class="la"><button class="btn sm ghost" data-pno="${a.appId}">거절</button><button class="btn sm" data-pok="${a.appId}">수락</button></span></div>`).join('')}</div>`;
    A.sheet({ title: '빈 자리 신청', html, onOpen: (el, close) => {
      const of = id => s.applicants.find(x => String(x.appId) === id);
      el.querySelectorAll('[data-pok]').forEach(b => b.onclick = () => { close(); approve(s, of(b.dataset.pok)); });
      el.querySelectorAll('[data-pno]').forEach(b => b.onclick = () => { close(); reject(s, of(b.dataset.pno)); });
    } });
  }
  let applying = false;   // 신청 처리 중에는 다시 누르기 막기
  async function apply(ds, id, b) {
    if (!await A.auth.require()) return;
    if (A.isAdmin()) return;                               // 관리자로 로그인했으면 다시 그려진 화면에서 고르기
    if (applying) return;                                  // 로그인을 기다린 뒤에 봐요. 로그인 창을 닫아도 막히지 않게
    const s = me();
    applying = true; b.disabled = true; b.setAttribute('aria-busy', 'true');
    try {
      const slot = findShift(ds, id);
      const sent = slot && slot.virtual ? await rpc('apply_open_slot', { p_staff_id: s.id, p_date: ds, p_workplace: slot.wp }) : await rpc('apply_slot', { p_staff_id: s.id, p_shift_id: Number(id) });
      if (sent === false) { b.disabled = false; b.removeAttribute('aria-busy'); return; }
      A.api.notify({ to: 'admins', title: '빈자리 신청', body: `${s.name}님이 신청했어요`, exclude_id: s.id, shift_id: Number(slot && slot.virtual ? sent : id) });   // 어느 팀 관리자에게 갈지는 서버가 근무 번호로 정해요
      await done(ds, '신청했어요');
    } finally { applying = false; }
  }
  async function cancelApply(ds, id) {
    if (!await A.auth.require()) return;
    if (!await A.confirm({ title: '신청을 취소할까요?', ok: '신청 취소', cancel: '그대로 두기', danger: true })) return;
    if (await rpc('cancel_application', { p_staff_id: me().id, p_shift_id: Number(id) }) === false) return;
    await done(ds, '신청을 취소했어요');
  }

  // 두 번 부르는 옮기기: 넣기가 된 뒤에만 빼요. 하나라도 됐으면 다시 그려요
  async function twoStep(ds, add, remove, msg, afterAdd) {
    if (await rpc(add[0], add[1]) === false) return;
    if (afterAdd) await afterAdd();
    const r = await rpc(remove[0], remove[1]);
    await done(ds, r === false ? '' : msg);
  }
  const nightAddArgs = (ds, wp, p) => ({ p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_staff_id: p.staffId ?? null, p_name: p.staffId != null ? null : (p.short ? '부족' : p.name) });
  // 게스트 표시 (supabase-v2-guest-label.sql 적용 뒤에만 A.guestLabel): 그 날·매장·이름의 게스트 근무(주간·야간) 표시를 켜고 꺼요
  const setGuestLabel = (ds, wp, name, show) => rpc('admin_set_guest_label', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_name: name, p_show: !!show });
  const labelRow = p => A.guestLabel && p.gname ? `<button class="menu-row" data-glabel>${p.showGuest === false ? "손님 페이지에 '게스트' 표시하기" : "'게스트' 표시 끄기"}${I.chev}</button>` : '';
  const bindLabel = (el, close, p) => { const b = el.querySelector('[data-glabel]'); if (!b) return;
    b.onclick = async () => { close(); const on = p.showGuest === false;
      if (await setGuestLabel(p.date, p.wp, p.name, on) === false) return;
      await done(p.date, on ? '게스트 표시를 켰어요' : '게스트 표시를 껐어요'); }; };
  // 주간↔야간 옮기면 새 줄이 생겨서 표시가 기본(켜짐)으로 돌아가요 → 꺼 둔 표시를 새 자리에도 다시 꺼요
  const keepLabel = (p, ds, wp) => A.guestLabel && p.gname && p.showGuest === false ? setGuestLabel(ds, wp, p.name, false) : null;

  // 줄 ⋯ (주간 근무·빈 자리): 수정 · 다른 층으로 · 야간으로 · 게스트→직원 · 빼기
  function shiftMenu(s) {
    const ds = s.date, wp = s.wp, info = A.store.day(ds, wp), label = s.empty ? '빈 자리' : s.name;
    const moves = A.FLOORS.filter(f => f[0] !== wp && !A.store.day(ds, f[0]).closed).map(([w]) => `<button class="menu-row" data-mv="${esc(w)}">${esc(A.storeName(w))}${A.ro(w)} 옮기기${I.chev}</button>`).join('');
    const flip = info.night && !s.empty ? `<button class="menu-row" data-flip>야간으로 옮기기${I.chev}</button>` : '';
    const conv = s.gname && A.guest && A.guest.convert ? `<button class="menu-row" data-conv>직원으로 바꾸기${I.chev}</button>` : '';
    A.sheet({ title: `${label} · 주간`, html: `<p class="sheet-p">${esc(where(ds, wp))}</p><div class="menu-list"><button class="menu-row" data-edit>수정하기${I.chev}</button>${moves}${flip}${labelRow(s)}${conv}</div>`,
      actions: [{ label: '이 날 근무에서 빼기', kind: 'danger', onClick: async c => { c();
        if (!await A.confirm({ title: s.empty ? '빈 자리를 지울까요?' : `${label}님을 뺄까요?`, text: `${where(ds, wp)} 주간`, ok: '빼기', danger: true })) return;
        if (await rpc('admin_delete_shift', { p_admin_id: adminId(), p_shift_id: Number(s.id) }) === false) return;
        await done(ds, s.empty ? '빈 자리를 지웠어요' : `${label}님을 뺐어요`); } }],
      onOpen: (el, close) => {
        el.querySelector('[data-edit]').onclick = () => { close(); A.editShift(s); };
        el.querySelectorAll('[data-mv]').forEach(x => x.onclick = async () => { close(); const to = x.dataset.mv;
          const write = () => rpc('admin_move_shift', { p_admin_id: adminId(), p_shift_id: Number(s.id), p_workplace: to });
          const x = await (s.staffId == null ? write() : A.twice.put({ ds, wp: to, id: s.staffId, name: s.name, start: s.start, end: s.end, except: s.id, after: true, write })); if (x === false) return;
          await done(ds, x && x.left ? A.twice.said(x, s.name, to) : s.empty ? `빈 자리를 ${A.storeName(to)}${A.ro(to)} 옮겼어요` : `${label}님을 ${A.storeName(to)}${A.ro(to)} 옮겼어요`); });
        const f = el.querySelector('[data-flip]');
        if (f) f.onclick = async () => { close();
          if (!await A.night.ensureOn(ds, wp)) return;
          twoStep(ds, ['admin_add_night_member', nightAddArgs(ds, wp, s)], ['admin_delete_shift', { p_admin_id: adminId(), p_shift_id: Number(s.id) }], `${label}님을 야간으로 옮겼어요`, () => keepLabel(s, ds, wp)); };
        bindLabel(el, close, s);
        const cv = el.querySelector('[data-conv]');
        if (cv) cv.onclick = () => { close(); A.guest?.convert?.(s.name); };
      } });
  }
  // 줄 ⋯ (야간 멤버): 다른 층 야간으로 · 주간으로 · 게스트→직원 · 빼기
  function nightMenu(m) {
    const ds = m.date, wp = m.wp, label = m.short ? '부족' : m.name;
    const moves = A.FLOORS.filter(f => f[0] !== wp && A.store.day(ds, f[0]).night).map(([w]) => `<button class="menu-row" data-mv="${w}">${A.storeName(w)} 야간으로 옮기기${I.chev}</button>`).join('');
    const conv = m.gname && A.guest && A.guest.convert ? `<button class="menu-row" data-conv>직원으로 바꾸기${I.chev}</button>` : '';
    A.sheet({ title: `${label} · 야간`, html: `<p class="sheet-p">${esc(where(ds, wp))}</p><div class="menu-list">${moves}<button class="menu-row" data-flip>${m.short ? '주간 빈 자리로 바꾸기' : '주간으로 옮기기'}${I.chev}</button>${labelRow(m)}${conv}</div>`,
      actions: [{ label: '야간에서 빼기', kind: 'danger', onClick: c => { c();
        if (A.night && A.night.remove) A.night.remove(m); else A.toast('야간 멤버 빼기는 준비 중이에요'); } }],
      onOpen: (el, close) => {
        el.querySelectorAll('[data-mv]').forEach(x => x.onclick = async () => { close(); const to = x.dataset.mv;
          if (!await A.night.ensureOn(ds, to)) return;
          twoStep(ds, ['admin_add_night_member', nightAddArgs(ds, to, m)], ['admin_remove_night_member', { p_admin_id: adminId(), p_id: Number(m.id) }], `${label}${m.short ? '' : '님'}을 ${A.storeName(to)} 야간으로 옮겼어요`, () => keepLabel(m, ds, to)); });
        el.querySelector('[data-flip]').onclick = () => { close();
          const add = { p_admin_id: adminId(), p_work_date: ds, p_workplace: wp, p_start: '', p_end: '', p_assignee: m.staffId ?? null, p_memo: null, p_guest: m.staffId != null || m.short ? null : m.name };
          const out = ['admin_remove_night_member', { p_admin_id: adminId(), p_id: Number(m.id) }];
          if (m.staffId == null) { twoStep(ds, ['admin_add_shift', add], out, m.short ? '주간 빈 자리로 바꿨어요' : `${label}님을 주간으로 옮겼어요`, () => keepLabel(m, ds, wp)); return; }
          // 그날 주간에 다른 매장에 있으면 물어요. 주간에 넣은 뒤에 야간에서 빼요
          let kept = false;
          A.twice.put({ ds, wp, id: m.staffId, name: m.name, timed: true, after: true, write: async (st, en) => { if (await rpc('admin_add_shift', { ...add, p_start: st, p_end: en }) === false) return false; kept = await rpc(...out) === false; } })
            .then(x => x && done(ds, kept ? '' : x.left || x.half ? A.twice.said(x, m.name, wp) : `${label}님을 주간으로 옮겼어요`)); };
        bindLabel(el, close, m);
        const cv = el.querySelector('[data-conv]');
        if (cv) cv.onclick = () => { close(); A.guest?.convert?.(m.name); };
      } });
  }

  // 층별 도구 (편집 중)
  const TOOLS = {
    async closed(ds, wp) {
      const info = A.store.day(ds, wp);
      if (info.rest) {
        if (!await A.confirm({ title: `${A.storeName(wp)}${A.josa(wp, '을', '를')} 이 날만 열까요?`, text: A.fmt(ds), ok: '열기' })) return;
        if (await rpc('admin_set_day_off', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_off: false }) === false) return;
        return done(ds, `${A.fmt(ds)} ${wp}${A.josa(wp, '을', '를')} 열었어요`);
      }
      if (info.closed) {
        if (!await A.confirm({ title: `${A.storeName(wp)} 휴무를 풀까요?`, text: `${A.fmt(ds)}${v2db() ? '\n휴무 전 근무가 복구돼요.' : ''}`, ok: '휴무 풀기' })) return;
        if (await rpc('admin_set_day_off', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_off: false }) === false) return;
        return done(ds, '휴무를 풀었어요');
      }
      const n = info.shifts.length, slots = info.slots.length;
      const text = v2db() ? `${A.fmt(ds)}\n휴무를 풀면 근무가 복구돼요.` : `${A.fmt(ds)}.${n ? ` 이 날 근무 ${n}명이 지워져요.` : ''}${slots ? ` 빈 자리 ${slots}개도 지워져요.` : ''}`;
      if (!await A.confirm({ title: `${A.storeName(wp)}${A.josa(wp, '을', '를')} 휴무로 할까요?`, text, ok: '휴무로', danger: !v2db() && n + slots > 0 })) return;
      if (await rpc('admin_set_day_off', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_off: true }) === false) return;
      await done(ds, `${A.fmt(ds)} ${wp}${A.josa(wp, '을', '를')} 휴무로 했어요`);
    },
    async night(ds, wp) {
      const info = A.store.day(ds, wp), cur = info.night && info.night.hours;
      const ask = async () => {
        const v = await A.prompt({ title: cur ? '야간 시간 바꾸기' : '야간 열기', text: `${where(ds, wp)} · 손님 페이지에 그대로 표시돼요`, label: '영업시간 표시', value: cur || NIGHT_DEFAULT, maxlength: 60, ok: cur ? '저장' : '야간 열기' });
        if (v === null) return;
        const hrs = v || cur || NIGHT_DEFAULT;
        if (cur && hrs === cur && !info.night.auto) return;
        if (await rpc('admin_set_night', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_on: true, p_hours: hrs }) === false) return;
        await done(ds, cur ? '야간 시간을 바꿨어요' : '야간을 열었어요');
      };
      if (!cur) return ask();
      A.sheet({ title: '야간', html: `<p class="sheet-p">${esc(where(ds, wp))}</p><div class="box hrs-box">${esc(cur)}</div>`, actions: [
        // 문항만 있어 화면에만 보이는 야간은 닫을 것이 없어요 (문항을 지우면 사라져요)
        ...(info.night.auto && !info.nightNeed ? [] : [{ label: '야간 닫기', kind: 'danger', onClick: async c => { c();
          const ms = info.night.members.filter(m => !m.virtual), k = ms.filter(m => m.short).length, n = ms.length;
          const who = [...ms.filter(m => !m.short).map(m => m.name).filter(Boolean), ...(k ? [`부족 자리 ${k}`] : [])].join(', ');
          if (!await A.confirm({ title: `${where(ds, wp)} 야간을 닫을까요?`, text: n ? `야간 멤버 ${n}명(${who})도 같이 빠져요.` : '', ok: '야간 닫기', danger: true })) return;
          if (!info.night.auto && await rpc('admin_set_night', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_on: false, p_hours: cur }) === false) return;
          if (info.nightNeed && !await A.setNeed(ds, wp, 'night', 0)) return;   // 인원이 남아 있으면 부족으로 다시 보여요
          await done(ds, '야간을 닫았어요'); } }]),
        { label: '시간 바꾸기', kind: 'primary', onClick: c => { c(); ask(); } }] });
    },
    async event(ds, wp) {
      const cur = A.store.day(ds, wp).event || '';
      const v = await A.prompt({ title: cur ? '이벤트 바꾸기' : '이벤트 넣기', text: `${where(ds, wp)}${cur ? ' · 비우면 삭제' : ''}`, label: '이벤트 이름', value: cur, placeholder: '예: 할로윈', maxlength: 30, ok: '저장',
        validate: x => (!x && !cur ? '이벤트 이름을 입력해 주세요' : '') });
      if (v === null || v === cur) return;
      if (await rpc('admin_set_day_event', { p_admin_id: adminId(), p_date: ds, p_workplace: wp, p_event: v }) === false) return;
      await done(ds, v ? '이벤트를 저장했어요' : '이벤트를 지웠어요');
    },
    hopes(ds, wp) { if (A.adminTools && A.adminTools.openHopes) A.adminTools.openHopes(ds, wp); else A.toast('희망자 보기는 준비 중이에요'); },
    add(ds, wp) { A.addShift(ds, wp); },
    nadd(ds, wp) { if (A.night && A.night.openAdd) A.night.openAdd(ds, wp); else A.toast('야간 멤버 넣기는 준비 중이에요'); },
  };
  // 주간·월간에서 관리자가 이름을 누르면: 일별 ⋯ 와 같은 메뉴 (kind 's' 주간 근무 · 'n' 야간 멤버)
  A.memberMenu = (kind, ds, id) => {
    if (kind === 'n') { const m = findNight(ds, id); if (m) nightMenu(m); }
    else { const s = findShift(ds, id); if (s) shiftMenu(s); }
  };

  // ── 근무 시트 (관리자): 직원 / 게스트 / 빈 자리, 시작·끝, 지우기 (운영 2223-2267, 2305-2310) ──
  async function shiftSheet(s, ds, wp) {
    const [, away] = await Promise.all([A.store.directory({ maxAge: 30000 }), A.store.busy(ds), A.store.ensureLook(ds)]);   // 방금 가입한 직원도 고를 수 있게
    const staff = A.store.staff().slice(); if (s && s.staffId != null && !staff.some(x => x.id === s.staffId)) staff.push({ id: s.staffId, name: s.name });   // 그만둔 사람의 지난 근무도 고칠 수 있게
    const edit = !!s;
    let kind = !s ? 'staff' : s.staffId != null ? 'staff' : s.gname ? 'guest' : 'open';
    const KINDS = [['staff', '직원'], ['guest', '게스트'], ['open', '빈 자리']];
    const conv = edit && s.gname && A.guest && A.guest.convert ? `<div class="menu-list"><button class="menu-row" data-conv>직원으로 바꾸기${I.chev}</button></div>` : '';
    const html = `<p class="sheet-p">${esc(where(ds, wp))}</p>
      <div class="seg" role="radiogroup" aria-label="누가 들어가나요">${KINDS.map(([k, l]) => `<button data-k="${k}" role="radio" aria-checked="${kind === k}" class="${kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${A.staffPick({ staff, sel: s ? s.staffId : null, attr: 'data-f="staff"', wrap: 'data-p="staff"', quiet: x => A.store.quiet(x), note: x => A.twice.where(ds, x.id, wp, away).join(', ') })}
      <label class="fld-l" data-p="guest">게스트 이름<input class="fld" data-f="guest" maxlength="30" autocomplete="off" value="${esc(s && s.gname ? s.name : '')}" placeholder="예: 하루"></label>
      ${A.guestLabel ? `<label class="chk-row" data-p="guest"><input type="checkbox" data-f="showGuest"${s && s.gname && s.showGuest === false ? '' : ' checked'}><span class="lm"><span class="lt">손님 페이지에 '게스트'로 표시</span></span></label>` : ''}
      <div class="fld-row"><label class="fld-l">시작 (선택)<input class="fld" data-f="start" maxlength="10" autocomplete="off" value="${esc(s ? s.start : '')}" placeholder="예: 18:00"></label><label class="fld-l">끝 (선택)<input class="fld" data-f="end" maxlength="10" autocomplete="off" value="${esc(s ? s.end : '')}" placeholder="예: 23:00"></label></div>
      ${conv}<p class="sheet-err" hidden></p>`;
    let busy = false;
    const save = async (close, el) => {
      if (busy) return;
      const err = el.querySelector('.sheet-err'), show = m => { err.hidden = false; err.textContent = m; };
      const f = k => el.querySelector(`[data-f="${k}"]`);
      let assignee = null, guest = null;
      if (kind === 'staff') { assignee = f('staff').value ? Number(f('staff').value) : null; if (!assignee) { show('직원을 골라 주세요'); return; } }
      else if (kind === 'guest') { guest = f('guest').value.trim(); if (!guest) { show('게스트 이름을 입력해 주세요'); f('guest').focus(); return; } }
      const start = f('start').value.trim(), end = f('end').value.trim();
      busy = true; err.hidden = true;
      const btn = el.querySelector('.sheet-a .primary'); if (btn) btn.setAttribute('aria-busy', 'true');
      const write = (st, en) => edit
        ? rpc('admin_update_shift', { p_admin_id: adminId(), p_shift_id: Number(s.id), p_start: st, p_end: en, p_assignee: assignee, p_guest: guest })
        : rpc('admin_add_shift', { p_admin_id: adminId(), p_work_date: ds, p_workplace: wp, p_start: st, p_end: en, p_assignee: assignee, p_memo: null, p_guest: guest });
      const who = assignee && (!edit || assignee !== Number(s.staffId)) ? (staff.find(x => Number(x.id) === assignee) || {}).name : null;   // 새로 들어가는 사람
      const r = who ? await A.twice.put({ ds, wp, id: assignee, name: who, start, end, except: edit ? s.id : null, timed: true, after: edit, write }) : await write(start, end);
      // 게스트 표시: 넣을 때 끄거나, 고칠 때 바꿨으면 이름 기준으로 따로 저장 (새 줄은 켜짐으로 시작)
      const lb = kind === 'guest' && A.guestLabel ? f('showGuest') : null, want = lb ? lb.checked : true;
      const was = edit && s.gname ? s.showGuest !== false : true;
      const lr = r !== false && lb && (!want || want !== was) ? await setGuestLabel(ds, wp, guest, want) : null;
      busy = false; if (btn) btn.removeAttribute('aria-busy');
      if (r === false) return;
      close();
      if (r && (r.moved || r.half)) { await done(ds); A.twice.tell(ds, r, A.twice.said(r, who, wp)); return; }
      await done(ds, (edit ? '근무를 고쳤어요' : kind === 'open' ? '빈 자리를 만들었어요' : '근무를 넣었어요') + (lb && !want && lr !== false ? ' · 게스트 표시 없이' : ''));
    };
    const del = async c => { c();
      if (!await A.confirm({ title: '이 근무를 지울까요?', text: `${where(ds, wp)}${s.empty ? ' 빈 자리' : ` ${s.name}님`}`, ok: '지우기', danger: true })) return;
      if (await rpc('admin_delete_shift', { p_admin_id: adminId(), p_shift_id: Number(s.id) }) === false) return;
      await done(ds, '근무를 지웠어요'); };
    A.sheet({ title: edit ? '근무 고치기' : '근무 넣기', html,
      actions: edit ? [{ label: '지우기', kind: 'danger', onClick: del }, { label: '저장', kind: 'primary', onClick: save }]
                    : [{ label: '취소' }, { label: '넣기', kind: 'primary', onClick: save }],
      onOpen: (el, close) => {
        A.bindStaffPick(el);
        const paint = () => {
          el.querySelectorAll('[data-k]').forEach(b => { const on = b.dataset.k === kind; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
          el.querySelectorAll('[data-p]').forEach(p => { p.hidden = p.dataset.p !== kind; });
        };
        el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { kind = b.dataset.k; paint(); });
        const cv = el.querySelector('[data-conv]');
        if (cv) cv.onclick = () => { close(); A.guest?.convert?.(s.name); };
        paint();
      } });
  }
  A.editShift = shift => { if (shift) shiftSheet(shift, shift.date, shift.wp); };
  A.addShift = (ds, wp) => shiftSheet(null, ds, wp);
}
