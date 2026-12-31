// 관리 화면 (관리자만, 운영 staff.html 1403-1665 · 2460-2547): 달 단계(제출 열기·마감·공개), 제출 현황, 야간 문항,
// 편성 도구(32-admin-tools.js), 근무 추가, 직원 목록·추가, PIN 없는 직원 임시 PIN. 엑셀 가져오기는 옮기지 않아요.
{
  const A = window.App;
  const esc = A.esc, I = A.ICON;
  const STORES = () => A.FLOORS.map(f => f[0]);
  const NIGHT_DEFAULT = '23:00-05:00';
  let admYM = null;                                   // 고른 달 (처음엔 다음 달)
  let query = '', filt = 'all', expanded = false;     // 직원 목록 상태
  const SHOW = 8;

  const me = () => A.session;
  const tm = () => A.teamsLive ? { team: A.teamId() } : {};                                  // 알림을 받을 팀
  const nextYM = () => A.ymShift(A.ymOf(A.today()), 1);
  const ymLabel = ym => { const [y, m] = ym.split('-').map(Number); return `${y}년 ${m}월`; };
  const monOf = ym => +ym.slice(5);
  const hrs = h => String(h || '').replace('-', '~');
  const daysOf = ym => { const [y, m] = ym.split('-').map(Number), out = []; for (let d = new Date(y, m - 1, 1); d.getMonth() === m - 1; d.setDate(d.getDate() + 1)) out.push(A.ymd(d)); return out; };
  const mrow = (attr, t, d) => `<button class="menu-row mr2" ${attr}><span class="mr-t"><b>${t}</b>${d ? `<small>${d}</small>` : ''}</span>${I.chev}</button>`;
  const tool = (kind, ym) => { if (A.adminTools && A.adminTools.open) A.adminTools.open(kind, ym); else A.toast('준비 중이에요'); };
  // 쓰기 뒤: 캐시 비우기 → 다시 그리기 → 알림
  const after = async (msg, inv = 'all') => {
    if (inv === 'all') A.store.invalidateAll(); else if (inv) A.store.invalidate(inv, inv);
    await A.render({ keep: true });
    if (msg) A.toast(msg);
  };
  // 바쁜 동안 버튼 막기
  const withBusy = async (btn, fn) => {
    if (btn && btn.getAttribute('aria-busy') === 'true') return;
    if (btn) btn.setAttribute('aria-busy', 'true');
    try { return await fn(); } finally { if (btn) btn.removeAttribute('aria-busy'); }
  };
  // v2 DB 기능이 있는지 (22-bell.js 가 알아봐요). 오래 걸리면 기다리지 않아요
  async function v2db() {
    if (A.featuresReady) await Promise.race([Promise.resolve(A.featuresReady).catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
    return !!(A.features && A.features.v2db);
  }

  // 칸 막대: 30명까지는 한 사람 한 칸, 넘으면 10% 한 칸. 색은 40% 미만 빨강, 80% 미만 주황, 그 위 초록 (프로토타입 그대로)
  function segbar(n, total) {
    const r = total ? n / total : 0, few = total <= 30, cells = few ? total : 10, on = few ? n : Math.floor(r * 10);
    const lvl = r >= .8 ? 'hi' : r >= .4 ? 'mid' : 'lo';
    return `<div class="segbar ${lvl}" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${n}" aria-label="제출 ${n}/${total}명">${Array.from({ length: cells }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</div>`;
  }

  // ── 1. 달 스케줄: 공개 전 → 제출 받는 중 → 마감 → 공개됨. 아무도 안 낸 달은 아직 연 적 없는 달로 봐요 ──
  function scheduleSec(ym, st, staff, answers, hasV2) {
    const m = monOf(ym), open = st.submit_open, pub = st.published;
    const done = new Set(answers.map(a => a.staffId)), fresh = !open && !pub && !done.size;
    const doneList = staff.filter(s => done.has(s.id)), missing = staff.filter(s => !done.has(s.id));
    const tags = [open ? '<span class="tag green">제출 받는 중</span>' : '', pub ? '<span class="tag">공개됨</span>' : !open ? `<span class="tag soft">${fresh ? '공개 전' : '마감'}</span>` : ''].join('');
    // 낸 사람은 접어 둬요 (사람이 많아요). 이름을 누르면 그 사람이 낸 내용
    const doneBox = doneList.length ? `<details class="ad-det"><summary class="ad-lbl">제출 ${doneList.length}명</summary>
      <div class="ad-tags">${doneList.map(s => `<button class="tag soft ad-pb" data-person="${s.id}" aria-label="${esc(s.name)}님 제출 내용">${A.nm(s.name)}</button>`).join('')}</div></details>` : '';
    // 공개 뒤 닫힌 달은 안 낸 사람 이름을 감춰요 (프로토타입과 같음)
    const missBox = fresh || (!open && pub) ? '' : missing.length ? `<div class="ad-miss"><span class="ad-lbl">미제출 ${missing.length}명</span>
      <div class="ad-tags">${missing.map(s => `<span class="tag soft">${A.nm(s.name)}</span>`).join('')}</div>
      ${open && hasV2 ? '<button class="btn t44" id="adRemind">다시 알림 보내기</button>' : ''}</div>`
      : staff.length ? '<p class="ad-done">전원 제출</p>' : '';
    // 주 버튼은 하나: 받는 중 → 마감하기, 마감·비공개 → 공개하기. 나머지는 보조 버튼
    const main = open ? '<button class="btn lg primary" id="adMain" data-do="close">제출 마감하기</button>'
      : !pub ? `<button class="btn lg primary" id="adMain" data-do="publish">${m}월 공개하기</button>`
      : '';
    const sub = [
      !open ? `<button class="btn lg" data-do="open">${pub ? '직원 제출 열기' : fresh ? '제출 열기' : '제출 다시 열기'}</button>` : '',
      pub ? '<button class="btn lg" data-do="unpublish">비공개로 돌리기</button>' : '',
    ].join('');
    return `<section class="sec ad-sec"><div class="sec-h"><h2>${m}월 스케줄</h2><span class="ad-tags">${tags}</span></div>
      <div class="ad-cnt"><b>제출 ${done.size}/${staff.length}명</b></div>
      ${segbar(done.size, staff.length)}
      ${doneBox}${missBox}${main}${sub ? `<div class="ad-sub">${sub}</div>` : ''}</section>`;
  }
  async function setStage(btn, ym, what, more = '') {
    const s = me(), m = monOf(ym);
    if (A.unit.isP(ym)) {                                                       // 주 단위 팀의 기간 (supabase-v2-periods.sql)
      const n = A.unit.name(ym, undefined, true), [title, text, ok, set, said] = { close: ['제출을 마감할까요?', '마감 후에는 직원이 수정할 수 없어요.', '마감하기', { open: false }, '제출을 마감했어요'], open: [`${n} 제출을 열까요?`, '', '열기', { open: true }, '제출을 열었어요'],
        publish: [`${n} 스케줄을 공개할까요?`, `${more}직원과 손님에게 공개돼요.`, '공개하기', { published: true }, '스케줄을 공개했어요'], unpublish: [`${n} 스케줄을 비공개로 돌릴까요?`, '직원과 손님에게 보이지 않아요.', '비공개로 돌리기', { published: false }, '비공개로 돌렸어요'] }[what];
      if (!await A.confirm({ title, text, ok })) return;
      await withBusy(btn, async () => { if (await A.api.rpc('admin_set_period', { p_admin_id: s.id, p_team: A.teamId(), p_starts: ym, p_set: set }) === false) return; if (what === 'publish' && A.features && A.features.v2db) A.api.notify({ event: 'published', from: ym, ...tm() }); await after(said); });
      return;
    }
    if (what === 'close') {
      if (!await A.confirm({ title: '제출을 마감할까요?', text: '마감 후에는 직원이 수정할 수 없어요.', ok: '마감하기' })) return;
      await withBusy(btn, async () => {
        if (await A.api.rpc('admin_set_submit_open', { p_admin_id: s.id, p_ym: ym, p_open: false, ...A.teamArg() }) === false) return;
        await after('제출을 마감했어요');
      });
    } else if (what === 'open') {
      // 줄이 없는 달에 처음 열면 서버가 published=true 로 만들어요 → 먼저 비공개로 두고 열어요
      if (await A.store.loadStatus() === false) return;
      const fresh = !A.store.hasMonth(ym);
      if (!await A.confirm({ title: `${m}월 제출을 열까요?`, text: fresh ? '스케줄은 비공개로 유지돼요.' : '', ok: '열기' })) return;
      await withBusy(btn, async () => {
        if (fresh && await A.api.rpc('admin_set_published', { p_admin_id: s.id, p_ym: ym, p_pub: false, ...A.teamArg() }) === false) return;
        if (await A.api.rpc('admin_set_submit_open', { p_admin_id: s.id, p_ym: ym, p_open: true, ...A.teamArg() }) === false) { if (fresh) await after(); return; }
        await after('제출을 열었어요');
      });
    } else if (what === 'publish') {
      if (!await A.confirm({ title: `${m}월 스케줄을 공개할까요?`, text: `${more}직원과 손님에게 공개돼요.`, ok: '공개하기' })) return;
      await withBusy(btn, async () => {
        if (await A.api.rpc('admin_set_published', { p_admin_id: s.id, p_ym: ym, p_pub: true, ...A.teamArg() }) === false) return;
        if (A.features && A.features.v2db) A.api.notify({ event: 'published', ym, ...tm() });   // 직원들에게 (v2 DB 가 있을 때만)
        await after(`${m}월 스케줄을 공개했어요`);
      });
    } else if (what === 'unpublish') {
      if (!await A.confirm({ title: `${m}월 스케줄을 비공개로 돌릴까요?`, text: '직원과 손님에게 보이지 않아요.', ok: '비공개로 돌리기' })) return;
      await withBusy(btn, async () => {
        if (await A.api.rpc('admin_set_published', { p_admin_id: s.id, p_ym: ym, p_pub: false, ...A.teamArg() }) === false) return;
        await after('비공개로 돌렸어요');
      });
    }
  }
  function bindSchedule(el, ym, missing) {
    el.querySelectorAll('[data-do]').forEach(b => b.onclick = () => setStage(b, ym, b.dataset.do));
    el.querySelectorAll('[data-person]').forEach(b => b.onclick = () => tool('person:' + b.dataset.person, ym));
    const rm = el.querySelector('#adRemind');
    if (rm) rm.onclick = () => withBusy(rm, async () => {
      const n = await A.api.rpc('admin_remind_submission', { p_admin_id: me().id, p_ym: ym, ...A.teamArg() });
      if (n === false) return;
      A.api.notify({ event: 'remind_submission', ym, ...tm() });   // 이 버튼은 v2 DB 가 있을 때만 보여요
      A.toast(`미제출 ${typeof n === 'number' ? n : missing}명에게 알림을 보냈어요`);
    });
  }

  // ── 2. 야간 일정 (화면 이름, 2026-11-09 사장님: 야간 문항 → 야간 가능 조사 → 야간 일정). 코드·DB 이름은 night_q 그대로 ──
  const nightLabel = (wp, ds, h) => { const d = A.parse(ds); return `${d.getMonth() + 1}/${d.getDate()}(${A.DAYS[d.getDay()]}) ${wp} 야간${h ? ' ' + h : ''}`; };   // 운영 1405
  const remind = async (ym, team) => {                                         // 미제출에게 알림. 보낸 수를 돌려줘요
    const per = A.unit.isP(ym), n = await A.api.rpc(per ? 'admin_remind_period' : 'admin_remind_submission', { p_admin_id: me().id, ...(per ? { p_starts: ym } : { p_ym: ym }), ...(A.teamsLive ? { p_team: team } : {}) }); if (n === false) return false;
    A.api.notify({ event: 'remind_submission', ...(per ? { from: ym } : { ym }), ...(A.teamsLive ? { team } : {}) }); return n;
  };
  const addNightQ = (ym, wp, ds, h, quiet) => A.api.rpc('admin_add_night_q',
    { p_admin_id: me().id, p_ym: ym, p_workplace: wp, p_work_date: ds, p_hours: h || null, p_label: nightLabel(wp, ds, h) }, { quiet });
  // night_q id → { yes: 가능 이름들, no: 불가능 수 }
  const nightTally = answers => {
    const t = {};
    answers.forEach(a => {
      if (!String(a.qkey || '').startsWith('n:')) return;
      const k = a.qkey.slice(2), o = t[k] = t[k] || { yes: [], ids: [], no: 0 };
      if (a.choice === '가능') { o.yes.push(a.staffName); o.ids.push(a.staffId); } else if (a.choice === '불가능') o.no++;
    });
    return t;
  };
  function nightsSec(nights, answers) {
    const byq = nightTally(answers);
    const rows = nights.map(n => {
      const { yes, no } = byq[String(n.id)] || { yes: [], no: 0 };
      const title = n.date ? A.fmt(n.date) : esc(n.label);
      return `<div class="lrow ad-q"><span class="lm"><span class="lt">${title}</span><span class="ls">${esc(n.wp || '')} 야간 ${esc(hrs(n.hours))}</span>
        <span class="ls ad-yes">가능 <b>${yes.length}</b>${yes.length ? ' · ' + yes.map(esc).join(', ') : ''} · 불가능 ${no}</span></span>
        <span class="la">${n.date && yes.length ? `<button class="btn sm hit" data-fix="${n.id}" aria-label="${title} ${esc(n.wp || '')} 야간 확정">확정</button>` : ''}<button class="btn sm danger hit" data-del="${n.id}" aria-label="${title} ${esc(n.wp || '')} 야간 일정 지우기">지우기</button></span></div>`;
    }).join('');
    return `<section class="sec ad-sec"><div class="sec-h"><h2>야간 일정</h2><span class="aside">${nights.length}건</span></div>
      ${rows || '<p class="sb-quiet">야간 일정이 없어요</p>'}
      <div class="ad-sub"><button class="btn lg" id="adNightAdd">날짜 추가</button><button class="btn lg" id="adNightDow">요일로 추가</button></div></section>`;
  }
  // 지우기 전에 몇 명의 답이 지워지는지 짧게 (2026-11-09 사장님 "한 번 더 정확하게" → "줄바꿈 많음": 이름 목록·부연 빼고 두 줄 안)
  function bindNights(el, ym, nights, answers) {
    const byq = nightTally(answers);
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const n = nights.find(x => String(x.id) === b.dataset.del);
      if (!n) return;
      const { yes, no } = byq[String(n.id)] || { yes: [], no: 0 };
      const what = `${n.date ? A.fmt(n.date) : n.label} ${n.wp || ''} 야간`.replace(/\s+/g, ' ');
      const ans = yes.length + no ? `가능 ${yes.length}명 · 불가능 ${no}명의 답도 지워져요.\n` : '';
      if (!await A.confirm({ title: `${what} 일정을 지울까요?`, text: `${ans}되돌릴 수 없어요.`, ok: '지우기', danger: true })) return;
      if (await A.api.rpc('admin_del_night_q', { p_admin_id: me().id, p_id: Number(n.id) }) === false) return;
      await after(`${what} 일정을 지웠어요`, null);
    });
    el.querySelectorAll('[data-fix]').forEach(b => b.onclick = () => {
      const n = nights.find(x => String(x.id) === b.dataset.fix);
      if (n) openNightFix(n, byq[String(n.id)]);
    });
    el.querySelector('#adNightAdd').onclick = () => openNightAdd(ym);
    el.querySelector('#adNightDow').onclick = () => openNightDow(ym, nights);
  }
  // 요일로 추가 (2026-11-21 사장님: 토요일 데빌만 되던 것을 매장 · 요일을 골라서). 이미 있는 날은 빼고 넣어요
  async function openNightDow(ym, nights) {
    const rest = await A.store.restDays(ym), days = A.unit.days(ym), dows = new Set([6]);
    let busy = false;
    const md = ds => { const d = A.parse(ds); return `${d.getMonth() + 1}/${d.getDate()}`; };
    A.sheet({
      title: '요일로 추가',
      html: `<label class="fld-l">매장<select class="fld" data-wp>${STORES().map(w => `<option value="${esc(w)}">${A.optName(w)}</option>`).join('')}</select></label>
        <div class="ad-dow" role="group" aria-label="요일">${A.DAYS.map((d, i) => `<button type="button" data-dow="${i}" aria-pressed="${dows.has(i)}" class="${dows.has(i) ? 'on' : ''}">${d}</button>`).join('')}</div>
        <p class="ad-dowp" data-pv aria-live="polite"></p>
        <label class="fld-l">시간<input class="fld" data-h value="${NIGHT_DEFAULT}" placeholder="예: ${NIGHT_DEFAULT}" autocomplete="off"></label><p class="sheet-err" hidden></p>`,
      onOpen: el => {
        const targets = () => {
          const wp = el.querySelector('[data-wp]').value, taken = new Set(nights.filter(n => n.wp === wp).map(n => n.date));
          return days.filter(ds => dows.has(A.parse(ds).getDay()) && !taken.has(ds) && !rest.has(ds + '|' + wp));
        };
        const draw = () => {
          const t = targets(), all = days.filter(ds => dows.has(A.parse(ds).getDay())).length;
          el.querySelector('[data-pv]').textContent = !dows.size ? '요일을 골라 주세요' : t.length ? `${t.map(md).join(', ')} · ${t.length}일` : all ? '추가할 날이 없어요' : '';
          el.querySelector('.sheet-err').hidden = true;
        };
        el._targets = targets;
        el.querySelectorAll('[data-dow]').forEach(b => b.onclick = () => {
          const i = +b.dataset.dow, on = !dows.has(i);
          if (on) dows.add(i); else dows.delete(i);
          b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); draw();
        });
        el.querySelector('[data-wp]').onchange = draw;
        draw();
      },
      actions: [{ label: '취소' }, { label: '추가', kind: 'primary', onClick: async (close, el) => {
        if (busy) return;
        const wp = el.querySelector('[data-wp]').value, h = el.querySelector('[data-h]').value.trim() || NIGHT_DEFAULT, err = el.querySelector('.sheet-err'), t = el._targets();
        if (!t.length) { err.hidden = false; err.textContent = dows.size ? '추가할 날이 없어요' : '요일을 골라 주세요'; return; }
        const btn = el.querySelector('.sheet-a .primary');
        busy = true; btn.setAttribute('aria-busy', 'true');
        let cnt = 0, bad = 0;
        for (const ds of t) { if (await addNightQ(A.ymOf(ds), wp, ds, h, true) === false) { bad++; if (!A.session) break; } else cnt++; }
        busy = false; btn.removeAttribute('aria-busy');
        if (!A.session) return;
        close();
        await after(null, null);
        A.toast(bad ? `${cnt}일 추가하고 ${bad}일은 못 넣었어요` : `${wp} 야간 ${cnt}일을 추가했어요`, !!bad);
      } }],
    });
  }
  // 야간 일정에서 바로 확정 (2026-11-25 사장님): '가능'이라고 낸 사람을 골라 그날 야간 멤버로 넣어요. 야간이 꺼져 있으면 켜요
  async function openNightFix(n, tally) {
    const ds = n.date, wp = n.wp;
    A.store.invalidate(ds, ds); if (!await A.store.ensure(ds, ds)) return;
    const night = A.store.day(ds, wp).night, inIds = new Set((night ? night.members : []).filter(m => m.staffId != null).map(m => Number(m.staffId)));
    const cands = tally.ids.map((id, i) => ({ id: Number(id), name: tally.yes[i] })).filter(c => !inIds.has(c.id));
    if (!cands.length) { A.toast('가능한 사람이 모두 들어가 있어요'); return; }
    const on = new Set(cands.map(c => c.id));
    let busy = false;
    A.sheet({
      title: '야간 확정',
      html: `<p class="sheet-p">${esc(A.fmt(ds))} ${esc(wp)}</p>
        <div class="ad-pick" role="group" aria-label="멤버">${cands.map(c => `<button type="button" class="on" data-id="${c.id}" aria-pressed="true">${A.nm(c.name)}</button>`).join('')}</div>
        <p class="sheet-err" hidden></p>`,
      onOpen: el => el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => {
        const id = Number(b.dataset.id), v = !on.has(id);
        if (v) on.add(id); else on.delete(id);
        b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v)); el.querySelector('.sheet-err').hidden = true;
      }),
      actions: [{ label: '취소' }, { label: '확정', kind: 'primary', onClick: async (close, el) => {
        if (busy) return;
        const err = el.querySelector('.sheet-err'), pick = cands.filter(c => on.has(c.id));
        if (!pick.length) { err.hidden = false; err.textContent = '멤버를 골라 주세요'; return; }
        const btn = el.querySelector('.sheet-a .primary');
        busy = true; btn.setAttribute('aria-busy', 'true');
        let cnt = 0, bad = 0;
        if (!await A.night.ensureOn(ds, wp)) bad = pick.length;
        else for (const c of pick) {
          if (await A.api.rpc('admin_add_night_member', { p_admin_id: me().id, p_date: ds, p_workplace: wp, p_staff_id: c.id, p_name: null }, { quiet: true }) === false) { bad++; if (!A.session) break; } else cnt++;
        }
        busy = false; btn.removeAttribute('aria-busy');
        if (!A.session) return;
        close(); if (A.adm) A.adm.forget(); await after(null, ds);               // 숫자와 「확정」 단추가 바로 바뀌게
        const d = A.parse(ds), md = `${d.getMonth() + 1}/${d.getDate()}`;
        if (bad) A.toast(cnt ? `${cnt}명 넣고 ${bad}명은 못 넣었어요` : '야간에 넣지 못했어요', true); else A.toast(`${md} ${wp} 야간에 ${cnt}명을 넣었어요`);
      } }],
    });
  }
  function openNightAdd(ym) {
    const days = A.unit.days(ym), sat = days.find(ds => A.parse(ds).getDay() === 6) || days[0];
    let busy = false;
    A.sheet({
      title: '날짜 추가',
      html: `<div class="fld-row"><label class="fld-l">매장<select class="fld" data-wp>${STORES().map(w => `<option value="${esc(w)}">${A.optName(w)}</option>`).join('')}</select></label>
        <label class="fld-l">날짜<input class="fld" type="date" data-ds value="${sat}" min="${days[0]}" max="${days[days.length - 1]}"></label></div>
        <label class="fld-l">시간<input class="fld" data-h value="${NIGHT_DEFAULT}" placeholder="예: ${NIGHT_DEFAULT}" autocomplete="off"></label><p class="sheet-err" hidden></p>`,
      actions: [{ label: '취소' }, { label: '추가', kind: 'primary', onClick: async (close, el) => {
        if (busy) return;
        const wp = el.querySelector('[data-wp]').value, ds = el.querySelector('[data-ds]').value, h = el.querySelector('[data-h]').value.trim(), err = el.querySelector('.sheet-err');
        const bad = !ds ? '날짜를 골라 주세요' : !days.includes(ds) ? (A.unit.isP(ym) ? '이 기간 안의 날짜를 골라 주세요' : '이 달 안의 날짜를 골라 주세요') : '';
        if (bad) { err.hidden = false; err.textContent = bad; return; }
        busy = true;
        const r = await addNightQ(A.ymOf(ds), wp, ds, h, false);
        busy = false;
        if (r === false) return;
        close();
        await after('날짜를 추가했어요', null);
      } }],
    });
  }

  // ── 3. 편성 도구 (32-admin-tools.js) · 짜기는 스케줄 편집으로 (2026-10-28 합침) ──
  // 짜기(바꾸는 것)와 살펴보기(읽기만)를 나눠요. 줄마다 붙던 설명은 뺐어요 (2026-12-29)
  function toolsSec(ym) {
    const m = +ym.slice(5), t = k => `data-tool="${k}"`;
    return `<section class="sec ad-sec"><div class="sec-h"><h2>${m}월 출근표 짜기</h2></div><div class="menu-list">
      ${mrow('id="adEdit"', '스케줄에서 짜기')}
      ${mrow(t('builder'), '표로 한 번에 짜기')}</div></section>
    <section class="sec ad-sec"><div class="sec-h"><h2>${m}월 현황</h2></div><div class="menu-list">
      ${mrow(t('matrix'), '제출 표')}
      ${mrow(t('hopecal'), '매장별 희망 달력')}
      ${mrow(t('counts'), '근무일수')}
      ${mrow(t('nights'), `${A.nightStores().length === 1 ? esc(A.nightStores()[0]) + ' ' : ''}야간 목록`)}</div></section>
    <section class="sec ad-sec"><div class="sec-h"><h2>인스타 올리기</h2></div><div class="menu-list">
      ${mrow('id="adExport"', '출근표 이미지')}</div></section>`;
  }
  function bindTools(el, ym, staff) {
    el.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => tool(b.dataset.tool, ym));
    el.querySelector('#adExport').onclick = () => { if (A.exportImg && A.exportImg.open) A.exportImg.open(); else A.toast('준비 중이에요'); };
    el.querySelector('#adEdit').onclick = () => {
      const t = A.today();
      A.go('schedule', { view: 'day', date: A.ymOf(t) === ym ? t : ym + '-01' });
    };
  }

  // ── 매장: 가리기 · 보이기, 로고 · 층 · 야간 · 인스타그램 · 색 고치기 (admin_set_store_hidden, admin_update_store) ──
  // 색은 아무거나 (25-color.js). 원래 세 매장은 화면 색만 바뀌고 출근표 이미지의 배경 그림은 그대로예요
  function storesSec() {
    if (!A.storesLive) return '';
    const hid = A.FLOORS.some(([w]) => A.isHidden(w));
    return `<section class="sec ad-sec" id="adStores"><div class="sec-h"><h2>매장</h2></div>${A.FLOORS.map(([w, fl]) => `<div class="lrow ad-st"><button class="ad-main" data-store="${esc(w)}" aria-label="${esc(w)} 고치기"><img class="ad-lg" src="${A.logo(w)}" alt=""><span class="lt">${esc(w)}</span>${fl ? `<span class="ad-fl">${esc(fl)}</span>` : ''}${A.hidTag(w)}</button><button class="btn sm hit" data-hide="${esc(w)}" aria-label="${esc(w)} ${A.isHidden(w) ? '보이기' : '가리기'}">${A.isHidden(w) ? '보이기' : '가리기'}</button>${I.chev}</div>`).join('')}${hid && !A.teamsLive ? '<p class="tl-note">새 직원 이름은 근무를 넣기 전까지 손님에게도 보여요</p>' : ''}</section>`;
  }
  function bindStores(el) {
    el.querySelectorAll('[data-hide]').forEach(b => b.onclick = async () => {
      const w = b.dataset.hide, hide = !A.isHidden(w);
      if (!await A.confirm({ title: `${w}${A.josa(w, '을', '를')} ${hide ? '가릴까요?' : '손님과 직원에게 보일까요?'}`, text: hide ? '손님과 직원 화면에서 사라져요.\n근무는 그대로 남아요.' : '', ok: hide ? '가리기' : '보이기' })) return;
      await withBusy(b, async () => {
        if (await A.api.rpc('admin_set_store_hidden', { p_admin_id: me().id, p_name: w, p_hidden: hide }) === false) return;
        await after(hide ? `${w}${A.josa(w, '을', '를')} 가렸어요` : `${w} 가리기를 풀었어요`);
      });
    });
    el.querySelectorAll('[data-store]').forEach(b => b.onclick = () => openStore(b.dataset.store));
  }
  function openStore(w) {
    const s = A.storeInfo(w), built = A.isBuilt(w);
    let night = !!s.night, color = s.color, busy = false, shut = false;
    // 로고: undefined 그대로 · null 지우기 · Blob 새 그림. 저장을 눌러야 올려요. sent 는 저장이 실패했을 때 다시 올리지 않게 기억한 주소
    let pic, picUrl = '', sent = '';
    const setPic = v => { if (picUrl) URL.revokeObjectURL(picUrl); pic = v; sent = ''; picUrl = v ? URL.createObjectURL(v) : ''; };
    let cp = null, wk = null;
    A.sheet({
      title: w,
      html: `<div class="fld-l">로고<div class="ad-logo"><button type="button" class="ad-lgb" data-pic aria-label="로고 사진 고르기"><img alt=""></button><button type="button" class="btn sm hit" data-pic data-pict></button><button type="button" class="btn sm hit danger" data-picx>${built ? '원래 로고로' : '지우기'}</button></div></div>
        <label class="fld-l">층 (선택)<input class="fld" data-fl maxlength="6" autocomplete="off" value="${esc(s.floor || '')}" placeholder="예: 3층"></label>
        <label class="fld-l">인스타그램 (선택)<input class="fld" data-ig maxlength="200" autocomplete="off" autocapitalize="none" value="${esc(s.instagram || '')}" placeholder="아이디 또는 링크"></label>
        <div class="fld-l">야간<div class="seg" role="group" aria-label="야간"><button type="button" data-n="0">없음</button><button type="button" data-n="1">있음</button></div></div>
        ${A.weekEdit.html()}
        ${A.colorPick.html()}
        <p class="sheet-err" hidden></p>`,
      onClose: () => { shut = true; if (picUrl) URL.revokeObjectURL(picUrl); },
      onOpen: el => {
        const ownNow = () => pic === undefined ? A.ownLogo(w) : picUrl, logoNow = () => esc(ownNow()) || A.baseLogo(w, color);
        const paint = () => {
          const own = ownNow();
          el.querySelector('.ad-lgb img').src = logoNow();
          el.querySelector('[data-pict]').textContent = own ? '사진 바꾸기' : '사진 올리기';
          el.querySelector('[data-picx]').hidden = !own;
          el.querySelectorAll('[data-n]').forEach(b => { const on = (b.dataset.n === '1') === night; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        };
        el.querySelectorAll('[data-pic]').forEach(b => b.onclick = () => { if (!busy) A.account.pickLogo({ color: A.contrast(color, '#ffffff') < 2 ? '#17151a' : color, onBlob: v => { if (!busy && !shut) { setPic(v); paint(); cp.logoChanged(); } } }); });
        el.querySelector('[data-picx]').onclick = () => { if (!busy) { setPic(null); paint(); cp.logoChanged(); el.querySelector('[data-pict]').focus(); } };
        el.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { night = b.dataset.n === '1'; paint(); wk.paint(); });
        paint();
        wk = A.weekEdit.bind(el, { name: w, night: () => night });
        cp = A.colorPick.bind(el, { name: w, color, logo: logoNow, own: () => ownNow() || (built ? A.baseLogo(w) : ''), onChange: c => { color = c; if (!ownNow()) paint(); } });
      },
      actions: [{ label: '취소' }, { label: '저장', kind: 'primary', onClick: async (close, el) => {
        if (busy) return;
        const fl = el.querySelector('[data-fl]').value.trim(), ig = el.querySelector('[data-ig]').value.trim(), patch = {};
        // 바꾼 칸만 보내요. 다른 관리자가 같은 때 고친 칸을 덮지 않게
        if (fl !== (s.floor || '')) patch.floor = fl;
        if (ig !== (s.instagram || '')) patch.instagram = ig;
        if (night !== !!s.night) patch.night = night;
        if (color !== s.color) patch.color = color;
        if (pic === null && s.logo_url) patch.logo_url = null;
        const week = wk.changed();
        if (!pic && !week && !Object.keys(patch).length) { close(); return; }
        const btn = el.querySelector('.sheet-a .primary');
        busy = true; btn.setAttribute('aria-busy', 'true');
        try {
          if (pic) {
            sent = sent || await A.api.uploadPhoto(pic) || '';
            if (!sent || shut) return;
            patch.logo_url = sent;
          }
          if (Object.keys(patch).length && await A.api.rpc('admin_update_store', { p_admin_id: me().id, p_name: w, p_patch: patch }) === false) return;
          if (week && await A.api.rpc('admin_set_store_week', { p_admin_id: me().id, p_name: w, p_days: week }) === false) return;
        } finally { busy = false; btn.removeAttribute('aria-busy'); }
        close();
        await after(null);
        // 로고를 모르는 옛 함수는 오류 없이 넘어가요. 다시 읽은 목록에 없으면 저장되지 않은 것
        const lost = 'logo_url' in patch && await A.store.loadStores() && ((A.storeInfo(w) || {}).logo_url || null) !== patch.logo_url;
        A.toast(lost ? '로고를 저장하지 못했어요' : '매장을 고쳤어요', !!lost);
      } }],
    });
  }

  // ── 메이트유 연결: 연결 · 미연결 수, 미연결 먼저 보이는 목록, 미연결 전체에게 알림 (2026-12-10 사장님: 연결을 더 세게) ──
  // 직원만 세요. 이름만 적힌 게스트는 직원이 아니라 여기 없어요 (admin_staff_directory 는 staff 표)
  let linkOpen = false;
  const LINK_SHOW = 6;
  const linkSplit = staff => {
    const known = staff.filter(s => typeof s.mateyou === 'boolean');
    const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'ko');
    return { no: known.filter(s => !s.mateyou).sort(byName), yes: known.filter(s => s.mateyou).sort(byName), total: known.length };
  };
  function linkSec(staff, hasV2) {
    const { no, yes, total } = linkSplit(staff);
    if (!total) return '';
    const rows = [...no, ...yes], cut = rows.length > LINK_SHOW + 2, shown = cut && !linkOpen ? rows.slice(0, LINK_SHOW) : rows;
    const row = s => `<div class="lrow ad-st"><div class="ad-main">${A.avatar(s)}<span class="lt">${A.nm(s.name)}</span></div>${s.mateyou ? '<img class="ad-my" src="/v2/assets/mateyou.png" alt="연결됨" width="22" height="22">' : '<span class="tag soft">미연결</span>'}</div>`;
    return `<section class="sec ad-sec" id="adLinkSec"><div class="sec-h"><h2>메이트유 연결</h2></div>
      <div class="ad-lk"><div><b>${yes.length}</b><span>연결</span></div><div><b>${no.length}</b><span>미연결</span></div></div>
      ${no.length && hasV2 ? `<button class="btn lg primary" id="adLinkRemind">미연결 ${no.length}명에게 알림 보내기</button>` : ''}
      <div class="ad-lklist">${shown.map(row).join('')}${cut ? `<button class="btn ad-more" id="adLinkMore" aria-expanded="${linkOpen}">${linkOpen ? '접기' : `나머지 ${rows.length - LINK_SHOW}명 보기`}</button>` : ''}</div></section>`;
  }
  function bindLink(el, staff) {
    const more = el.querySelector('#adLinkMore');
    if (more) more.onclick = () => {
      linkOpen = !linkOpen;
      const sec = el.querySelector('#adLinkSec'), tmp = document.createElement('div');
      tmp.innerHTML = linkSec(staff, !!el.querySelector('#adLinkRemind'));
      sec.replaceWith(tmp.firstElementChild); bindLink(el, staff);
      if (!linkOpen) el.querySelector('#adLinkSec').scrollIntoView({ block: 'start' });
    };
    const rm = el.querySelector('#adLinkRemind');
    if (rm) rm.onclick = async () => {
      const n = linkSplit(staff).no.length;
      if (!await A.confirm({ title: `미연결 ${n}명에게 알림을 보낼까요?`, text: '앱 알림과 푸시로 보내요.', ok: '보내기' })) return;
      await withBusy(rm, async () => {
        const sent = await A.api.rpc('admin_remind_mateyou_link', { p_admin_id: me().id, ...A.teamArg() });
        if (sent === false) return;
        A.api.notify({ event: 'remind_mateyou_link', ...tm() });
        A.toast(`미연결 ${typeof sent === 'number' ? sent : n}명에게 알림을 보냈어요`);
      });
    };
  }

  // ── 4. 직원: 확인할 사람 먼저, 처음엔 8명만, 초성으로도 찾기 ──
  const cho = A.cho;
  // 확인 필요 = 관리자가 풀어 줘야 하는 사람: 잠겼거나, PIN 도 메이트유도 없거나, 파트너+ 가 풀려 로그인이 막혔음(pp_off). 메이트유로 가입한 사람은 원래 PIN 이 없어요 (사장님 2026-12-31)
  // 임시 PIN 은 대부분이라 빼요 (사용자 2026-10-28).
  const noPinNoMy = s => s.has_pin === false && !s.mateyou;
  const need = s => !!(s.locked || s.pp_off || noPinNoMy(s));
  const loginTag = s => s.locked ? '잠김' : s.pp_off ? '파트너+ 해제' : noPinNoMy(s) ? 'PIN 없음' : s.has_pin === false ? '메이트유' : '';
  // 날짜: 오늘 · 올해면 12/31 · 다른 해면 2025/11/3 (한국 날짜)
  const kst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }), dateOf = t => t ? kst.format(new Date(t)) : '';
  const dayText = t => { const d = dateOf(t), n = dateOf(Date.now()); if (!d) return ''; const [y, m, x] = d.split('-').map(Number); return d === n ? '오늘' : `${y === +n.slice(0, 4) ? '' : y + '/'}${m}/${x}`; };
  const FILTERS = [['all', '전체', () => true], ['need', '확인 필요', need], ['nomy', '미연결', s => s.mateyou === false], ['admin', '관리자', s => !!roleTag(s)]];
  const roleTag = s => s.is_admin ? (A.teamsLive ? '종합 관리자' : '관리자') : A.store.roleIn(s) === 'admin' ? '관리자' : '';
  const stTags = s => [roleTag(s) ? `<span class="ad-fl">${roleTag(s)}</span>` : '', s.locked ? '<span class="tag red">잠김</span>' : loginTag(s) ? `<span class="tag soft">${loginTag(s)}</span>` : ''].join('');

  function staffSec(staff) {
    // 메이트유 연결률 (90% 넘으면 이름 · PIN 로그인을 닫아요, 2026-11-09). 내림해서 90% 를 일찍 보여 주지 않아요
    // 직원 추가: 2026-11-09 에 뺐다가 2026-11-19 사장님 요청으로 되살렸어요 (메이트유 '새로 가입'과 같이 써요)
    const known = staff.filter(s => typeof s.mateyou === 'boolean'), linked = known.filter(s => s.mateyou).length;
    const myRate = known.length ? `<span class="ad-myr">메이트유 연결 ${Math.floor(linked * 100 / known.length)}%</span>` : '';
    return `<section class="sec ad-sec" id="adStaffSec"><div class="sec-h"><h2>직원 ${staff.length}명${myRate}</h2><button class="btn sm ad-addb" id="adStaffAdd">${I.plus}직원 추가</button></div>${A.teamsLive && A.isSuper() && A.teams().length > 1 ? '<button class="btn ad-more ad-pull" id="adPull">다른 팀 직원 넣기</button>' : ''}
      <input class="fld" id="adQ" type="search" placeholder="이름, 초성 검색" aria-label="직원 이름 찾기" autocomplete="off" value="${esc(query)}">
      <div class="seg ad-filt" role="group" aria-label="직원 거르기" id="adFilt"></div>
      <p class="ad-found" id="adFound" aria-live="polite"></p>
      <div id="adStaff"></div>
      ${A.isSuper() ? `<div class="menu-list ad-links"><button class="menu-row" id="adBulkPin">PIN 없는 직원에게 임시 PIN 정하기${staff.some(noPinNoMy) ? `<small>${staff.filter(noPinNoMy).length}명</small>` : I.chev}</button></div>` : ''}</section>`;
  }
  function staffFilters(el, staff) {
    const cnt = k => staff.filter(FILTERS.find(f => f[0] === k)[2]).length;
    if (filt !== 'all' && !cnt(filt)) filt = 'all';
    const box = el.querySelector('#adFilt');
    box.innerHTML = FILTERS.filter(([k]) => k === 'all' || cnt(k)).map(([k, l]) => `<button type="button" data-f="${k}" class="${filt === k ? 'on' : ''}" aria-pressed="${filt === k}">${l} <b>${cnt(k)}</b></button>`).join('');
    box.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filt = b.dataset.f; expanded = false; staffFilters(el, staff); staffRows(el, staff); });
  }
  function staffRows(el, staff) {
    const box = el.querySelector('#adStaff');
    const q = query.trim(), qc = cho(q), f = FILTERS.find(x => x[0] === filt)[2];
    const list = staff.filter(s => f(s) && (!q || String(s.name).includes(q) || cho(s.name).includes(qc)))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));   // 이름순만 (사용자 2026-10-28)
    const cut = !q && filt === 'all' && list.length > SHOW + 2, shown = cut && !expanded ? list.slice(0, SHOW) : list;
    el.querySelector('#adFound').textContent = q ? `${list.length}명` : '';
    box.innerHTML = shown.map(s => `<div class="lrow ad-st"><button class="ad-main" data-st="${s.id}" aria-label="${esc(s.name)}님 관리">${A.avatar(s)}<span class="lt">${A.nm(s.name)}</span>${stTags(s)}${s.mateyou ? '<img class="ad-my" src="/v2/assets/mateyou.png" alt="메이트유 연결됨" width="22" height="22">' : ''}</button>${s.locked ? `<button class="btn sm hit" data-unlock="${s.id}" aria-label="${esc(s.name)}님 잠금 풀기">잠금 풀기</button>` : ''}${I.chev}</div>`).join('')
      + (cut ? `<button class="btn ad-more" id="adMore" aria-expanded="${expanded}">${expanded ? '접기' : `나머지 ${list.length - SHOW}명 보기`}</button>` : '')
      || '<div class="none">검색 결과가 없어요</div>';
    const more = box.querySelector('#adMore');
    if (more) more.onclick = () => { expanded = !expanded; staffRows(el, staff); if (!expanded) el.querySelector('#adQ').scrollIntoView({ block: 'center' }); };
    box.querySelectorAll('[data-st]').forEach(b => b.onclick = () => openStaff(staff.find(x => String(x.id) === b.dataset.st), staff));
    box.querySelectorAll('[data-unlock]').forEach(b => b.onclick = () => unlock(staff.find(x => String(x.id) === b.dataset.unlock)));
  }
  function bindStaff(el, staff) {
    staffFilters(el, staff); staffRows(el, staff);
    el.querySelector('#adQ').oninput = e => { query = e.target.value; staffRows(el, staff); };
    const bulk = el.querySelector('#adBulkPin'); if (bulk) bulk.onclick = bulkPin;
    el.querySelector('#adStaffAdd').onclick = () => openStaffAdd(staff);
    const pull = el.querySelector('#adPull'); if (pull) pull.onclick = openPull;
  }
  function openStaffAdd(staff) {
    let admin = false, busy = false;
    A.sheet({
      title: '직원 추가',
      html: `<label class="fld-l">이름<input class="fld" data-nm maxlength="30" autocomplete="off" placeholder="예: 하나"></label>
        <label class="fld-l">PIN (선택)<input class="fld" data-pin inputmode="numeric" maxlength="6" autocomplete="off" placeholder="숫자 6자리"></label>
        ${A.isSuper() ? '<div class="seg" role="group" aria-label="권한"><button type="button" class="on" data-r="0" aria-pressed="true">직원</button><button type="button" data-r="1" aria-pressed="false">관리자</button></div>' : ''}
        <p class="sheet-err" hidden></p>`,
      onOpen: el => {
        el.querySelector('[data-nm]').focus();
        el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
          admin = b.dataset.r === '1';
          el.querySelectorAll('[data-r]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        });
      },
      actions: [{ label: '취소' }, { label: '추가', kind: 'primary', onClick: async (close, el) => {
        if (busy) return;
        const name = el.querySelector('[data-nm]').value.trim(), pin = el.querySelector('[data-pin]').value.trim(), err = el.querySelector('.sheet-err');
        const bad = !name ? '이름을 입력해 주세요' : staff.some(x => x.raw === name) ? '이미 있는 이름이에요' : pin && pinCheck(pin) ? pinCheck(pin) : '';
        if (bad) { err.hidden = false; err.textContent = bad; return; }
        busy = true;
        const r = await A.api.rpc('admin_add_staff', { p_admin_id: me().id, p_name: name, p_new_pin: pin, p_is_admin: admin && !A.teamsLive, ...A.teamArg() });
        busy = false;
        if (r === false) return;
        let done = true;
        if (admin && A.teamsLive) {                                             // 팀 관리자: 만든 뒤 역할만 바꿔요. 적은 PIN 은 그대로예요
          await A.store.directory({ fresh: true });
          const n = A.store.staff().filter(x => x.raw === name).sort((a, b) => b.id - a.id)[0];
          done = !!n && await setMember(A.teamId(), n.id, 'admin') !== false;
        }
        query = ''; close();
        await after(done ? `${name}님을 추가했어요` : `${name}님을 직원으로 추가했어요`, null);
      } }],
    });
  }

  function pinCheck(v) { return /^\d{6}$/.test(v) ? '' : '숫자 6자리를 입력해 주세요'; }
  async function unlock(s) {
    if (!s) return;
    if (!await A.confirm({ title: `${s.name}님의 잠금을 풀까요?`, text: 'PIN을 여러 번 틀려 잠겼어요.', ok: '잠금 풀기' })) return;
    if (await A.api.rpc('admin_unlock_staff', { p_admin_id: me().id, p_target_id: Number(s.id) }) === false) return;
    await after(`${s.name}님의 잠금을 풀었어요`, null);
  }
  // 한 사람: 창(휴대폰)과 오른쪽 칸(넓은 화면, 43-adm-people.js)이 같이 써요
  function staffMenu(s) {
    const self = me() && s.id === me().id, admin = !!s.is_admin, v2 = !!(A.features && A.features.v2db);
    const head = `<div class="me-card">${A.avatar(s, 'me-av lg')}<div><b>${A.nm(s.name)}</b><span class="ad-tags">${stTags(s) || '<span class="tag soft">직원</span>'}</span></div></div>`;
    const row = (k, t, d) => mrow(`data-act="${k}"`, t, d), noPin = s.has_pin === false;
    const when = s.joined_at ? `<dl class="ad-when"><div><dt>가입일</dt><dd>${dayText(s.joined_at)}</dd></div><div><dt>마지막 로그인</dt><dd>${dayText(s.login_at) || '없음'}</dd></div></dl>` : '';
    // PIN 은 한 줄만: v2 DB 가 있으면 임시 PIN(본인이 다음 로그인 때 바꿈), 없으면 관리자가 직접 정하기
    const pinRow = v2 ? row('temp', noPin ? 'PIN 만들기' : 'PIN 초기화')
      : row('pin', noPin ? 'PIN 만들기' : 'PIN 다시 정하기');
    const body = `<div class="menu-list">${row('person', `${admYM ? +admYM.slice(5) + '월 ' : ''}제출 내용`)}
      ${s.locked ? row('unlock', '잠금 풀기') : ''}
      ${self ? '' : pinRow}${!self && A.isSuper() && firstOf(s) ? row('merge', '같은 사람 계정 합치기') : ''}
      ${subRows(s)}${row('rename', '이름 바꾸기')}${row('ig', '인스타그램', '손님 출근표에 공개')}
      ${A.teamsLive ? (A.isSuper() ? row('teams', '팀과 관리자') : '') : self ? '' : row('role', admin ? '직원으로 바꾸기' : '관리자로 바꾸기')}</div>
      ${self ? '<p class="sheet-p">내 PIN은 내 정보에서 바꿀 수 있어요.</p>' : ''}`;
    const actions = self ? [] : A.teamsLive && !A.isSuper() ? (roleTag(s) ? [] : [{ label: '팀에서 빼기', kind: 'danger', onClick: c => { c(); leave(s); } }]) : A.teamsLive ? [{ label: '퇴사 처리', kind: 'danger', onClick: c => { c(); quit(s); } }] : [{ label: '직원 삭제', kind: 'danger', onClick: c => { c(); del(s); } }];
    return { title: `${s.name}님`, html: head + when + body, actions };
  }
  // 근무 제출 켜고 끄기: 팀마다 한 줄 (모든 팀에서 보면 팀 이름을 붙여요)
  function subRows(s) {
    if (!A.teamsLive || !A.store.hasSubmits()) return '';
    const all = A.adm.isAll(), ts = (all ? A.teams() : [A.teamRow()]).filter(t => t && t.can_edit && A.store.roleIn(s, t.id));
    return ts.map(t => { const on = A.store.submits(s, t.id); return `<button class="menu-row" data-act="sub:${t.id}" role="switch" aria-checked="${on}">${all ? `${esc(t.name)} ` : ''}근무 제출<small>${on ? '켜짐' : '꺼짐'}</small></button>`; }).join('');
  }
  // 여러 명을 한 번에. 되돌리기는 이번에 바뀐 사람만 앞의 값으로
  async function setSubmits(team, l, on) {
    const who = l.filter(p => A.store.submits(p, team) !== on), ids = who.map(p => Number(p.id)), word = on ? '켰어요' : '껐어요', put = v => A.api.rpc('admin_set_submits', { p_admin_id: me().id, p_team: team, p_staff_ids: ids, p_on: v });
    if (!ids.length) { A.toast(`이미 모두 ${on ? '켜져' : '꺼져'} 있어요`); return true; }
    if (await put(on) === false) return false;
    await after(null);
    A.adm.say(`${who.length === 1 ? `${who[0].name}님` : `${who.length}명`}의 근무 제출을 ${word}`, async () => { if (await put(!on) === false) return; await after('되돌렸어요'); });
    return true;
  }
  function openStaff(s, staff) {
    if (!s) return;
    const m = staffMenu(s);
    return A.sheet({ ...m, onOpen: (el, close) => el.querySelectorAll('[data-act]').forEach(b => b.onclick = () => { close(); act(b.dataset.act, s, staff); }) });
  }
  async function act(k, s, staff) {
    const sid = Number(s.id), aid = me().id;
    if (k === 'person') { tool('person:' + s.id, admYM); return; }
    if (k === 'unlock') { unlock(s); return; }
    if (k === 'merge') { merge(s); return; }
    if (k === 'teams') { openTeams(s); return; }
    if (k.startsWith('sub:')) { const t = +k.slice(4); await setSubmits(t, [s], !A.store.submits(s, t)); return; }
    if (k === 'rename') {
      const nm = await A.prompt({ title: '이름 바꾸기', label: '새 이름', value: s.raw ?? s.name, maxlength: 30, validate: v => v ? '' : '이름을 입력해 주세요' });
      if (nm === null || nm === (s.raw ?? s.name)) return;
      const args = { p_admin_id: aid, p_target_id: sid, p_name: nm }, first = await A.api.direct('admin_rename_same', { ...args, p_pin: me().pin });
      if (first.error && first.error.code === 'PGRST202') { if (await A.api.rpc('admin_rename_staff', args) === false) return; }   // 같은 이름 받기 SQL 이 아직 없는 DB
      else if (first.error) { A.toast(first.text, true); return; }
      else if (first.data === false) {
        if (!await A.confirm({ title: '같은 이름이 있어요', text: `${nm}${A.ro(nm)} 바꿀까요?`, ok: '바꾸기' })) return;
        if (await A.api.rpc('admin_rename_same', { ...args, p_same: true }) === false) return;
      }
      if (s.id === aid) A.auth.update({ name: nm });
      await after('이름을 바꿨어요');
    } else if (k === 'ig') {
      const ig = await A.prompt({ title: `${s.name}님 인스타그램`, label: '아이디 또는 링크 (비우면 삭제)', maxlength: 100, placeholder: '예: hana_moe' });
      if (ig === null) return;
      if (await A.api.rpc('admin_set_instagram', { p_admin_id: aid, p_target_id: sid, p_insta: ig }) === false) return;
      await after(ig ? '인스타그램을 저장했어요' : '인스타그램을 지웠어요');
    } else if (k === 'role') {
      const to = s.is_admin ? '직원으로' : '관리자로';
      if (!await A.confirm({ title: `${s.name}님을 ${to} 바꿀까요?`, text: s.is_admin ? '관리 탭과 출근표 편집 권한이 없어져요.' : '관리 탭과 출근표 편집 권한이 생겨요.', ok: '바꾸기' })) return;
      if (await A.api.rpc('admin_set_role', { p_admin_id: aid, p_target_id: sid, p_is_admin: !s.is_admin }) === false) return;
      await after(`${s.name}님을 ${to} 바꿨어요`, null);
    } else if (k === 'pin') {
      const np = await A.prompt({ title: `${s.name}님 PIN 정하기`, text: '모든 기기에서 로그아웃돼요.', label: '새 PIN (숫자 6자리)', inputmode: 'numeric', maxlength: 6, validate: pinCheck, ok: '정하기' });
      if (np === null) return;
      if (await A.api.rpc('admin_set_pin', { p_admin_id: aid, p_target_id: sid, p_new_pin: np }) === false) return;
      await after('PIN을 정했어요', null);
    } else if (k === 'temp') {
      if (!await A.confirm({ title: `${s.name}님의 임시 PIN을 만들까요?`, text: '지금 PIN은 바로 쓸 수 없게 돼요.', ok: '만들기' })) return;
      const pin = await A.api.rpc('admin_reset_pin', { p_admin_id: aid, p_target_id: sid });
      if (pin === false) return;
      await after(null, null);
      // 한 번만 보여 줘요. 어디에도 남기지 않아요
      A.sheet({ title: `${s.name}님 임시 PIN`, html: `<p class="sheet-p">창을 닫으면 다시 볼 수 없어요.</p><div class="ad-pin">${esc(String(pin))}</div>`,
        actions: [{ label: '확인', kind: 'primary' }] });
    }
  }
  // ── 팀 (종합 관리자): 사람마다 팀별 역할, 팀 정보 · 주소 ──
  // keep: 뺄 때 오늘 근무는 남기기
  const setMember = (team, id, role, keep) => A.api.rpc('admin_set_member', { p_admin_id: me().id, p_team: team, p_target_id: Number(id), p_role: role, ...(keep ? { p_keep_today: true } : {}) });
  const OUT = '내일부터의 근무는 빈 자리가 돼요.\n다른 팀이 없으면 로그인도 막혀요.';
  // 오늘과 그 뒤의 근무 수. team 을 주면 그 팀 매장만. bad: 못 읽음
  async function ahead(s, team) {
    const today = A.today(), r = await Promise.all(['shift_view', 'night_member_view'].map(v => A.supa.from(v).select('work_date,workplace').eq('staff_id', Number(s.id)).gte('work_date', today).order('work_date')));
    const bad = r.some(x => x.error), l = r.flatMap(x => x.data || []).filter(x => !team || A.teamOf(x.workplace) === team), n = l.filter(x => x.work_date > today).length;
    return { bad, n, now: bad || l.length > n };
  }
  // 빼기와 퇴사 처리의 창. 오늘 근무가 있을 때만 남길지 물어요. run(keep) 이 false 면 창을 그대로 둬요
  function askOut({ title, lines, now, ok, run, extra = { label: '취소' } }) {
    let keep = true, busy = false;
    A.sheet({ title, html: `<p class="sheet-p">${lines.filter(Boolean).join('<br>')}</p>${now ? '<div class="tm-r"><b>오늘 근무</b><div class="seg" role="group" aria-label="오늘 근무"><button type="button" data-keep="1">남기기</button><button type="button" data-keep="0">비우기</button></div></div>' : ''}`,
      onOpen: el => { const bs = el.querySelectorAll('[data-keep]'), paint = () => bs.forEach(b => { const on = (b.dataset.keep === '1') === keep; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); bs.forEach(b => b.onclick = () => { keep = b.dataset.keep === '1'; paint(); }); paint(); },
      actions: [extra, { label: ok, kind: 'danger', onClick: async close => { if (busy) return; busy = true; const r = await run(keep); busy = false; if (r !== false) close(); } }] });
  }
  async function leave(s) {
    const team = A.teamId(), a = await ahead(s, team);
    askOut({ title: `${s.name}님을 팀에서 뺄까요?`, lines: [a.bad ? '앞으로의 근무가 비어요.' : a.n ? `내일부터의 근무 ${a.n}개가 비어요.` : '', '다른 팀이 없으면 로그인도 막혀요.'], now: a.now, ok: '빼기',
      run: async keep => { if (await setMember(team, s.id, 'none', keep) === false) return false; after(`${s.name}님을 팀에서 뺐어요`); } });
  }
  // 퇴사 처리: 모든 팀에서 빼고 로그인을 막아요. 지난 근무는 남고, 다시 넣으면 예전 PIN 과 메이트유로 들어와요 (supabase-v2-leave.sql)
  async function quit(s) {
    if (s.is_admin) { A.toast('종합 관리자 권한을 먼저 내려 주세요', true); return; }
    const any = v => A.supa.from(v).select('id').eq('staff_id', Number(s.id)).limit(1), [a, ...h] = await Promise.all([ahead(s), any('shift_view'), any('night_member_view')]);
    const run = async keep => { if (await A.api.rpc('admin_leave_staff', { p_admin_id: me().id, p_target_id: Number(s.id), p_keep_today: keep }) === false) return false; after(`${s.name}님을 퇴사 처리했어요`); };
    // 근무가 한 번도 없는 계정은 잘못 만든 것일 때가 많아요. 퇴사 처리하면 그 메이트유가 막혀서 본인의 원래 계정에도 못 이어요
    if (h.every(x => !x.error && !(x.data || []).length)) { askOut({ title: `${s.name}님은 근무 기록이 없어요`, lines: ['잘못 만든 계정이면 지워 주세요.', '퇴사 처리하면 이 메이트유로 다시 가입할 수 없어요.'], ok: '퇴사 처리', run, extra: { label: '계정 지우기', kind: 'danger', onClick: c => { c(); del(s); } } }); return; }
    askOut({ title: `${s.name}님을 퇴사 처리할까요?`, lines: [a.bad ? '앞으로의 근무가 비고 로그인이 막혀요.' : a.n ? `내일부터의 근무 ${a.n}개가 비고 로그인이 막혀요.` : '로그인이 막혀요.', '지난 근무는 남고, 다시 넣을 수 있어요.'], now: a.now, ok: '퇴사 처리', run });
  }
  // 퇴사한 사람. from: 예전에 있던 팀 번호들
  function openGone(s, from) {
    A.sheet({ title: `${s.name}님`, html: `<p class="sheet-p">${from.map(t => esc((A.teamRow(t) || {}).name || '')).filter(Boolean).join(', ') || '팀 없음'}</p>${firstOf(s) ? `<div class="menu-list"><button class="menu-row" data-merge>같은 사람 계정 합치기${I.chev}</button></div>` : ''}`,
      onOpen: (el, close) => { const b = el.querySelector('[data-merge]'); if (b) b.onclick = () => { close(); merge(s); }; },
      actions: [{ label: '계정 지우기', kind: 'danger', onClick: c => { c(); del(s); } }, { label: '다시 넣기', kind: 'primary', onClick: c => { c(); rejoin(s, from); } }] });
  }
  async function rejoin(s, from) {
    if (from.length !== 1) { openTeams(s, Object.fromEntries(from.map(t => [t, 'staff']))); return; }
    if (await setMember(from[0], s.id, 'staff') === false) return;
    await after(`${s.name}님을 다시 넣었어요`);
  }
  // 한 사람의 팀별 역할을 한 번에. 팀이나 역할이 바뀌어도 PIN, 로그인, 메이트유 연결은 그대로예요 (사장님 2026-12-31). 묻는 것은 팀에서 뺄 때뿐
  async function applyRoles(s, want, msg = `${s.name}님의 팀을 바꿨어요`) {
    const now = Object.fromEntries(A.teams().map(t => [t.id, A.store.roleIn(s, t.id) || 'none'])), diff = Object.keys(want).map(Number).filter(t => want[t] !== now[t]);
    if (!diff.length) return null;
    const gone = diff.filter(t => want[t] === 'none'), joins = diff.filter(t => now[t] === 'none');
    if (gone.length && !await A.confirm({ title: `${s.name}님의 팀을 바꿀까요?`, text: '빠지는 팀의 내일부터 근무는 빈 자리가 돼요.', ok: '바꾸기', danger: true })) return false;
    for (const t of [...joins, ...diff.filter(x => !joins.includes(x) && !gone.includes(x)), ...gone]) {   // 넣기부터: 빼는 순간 팀이 없어지지 않게
      if (await setMember(t, s.id, want[t], want[t] === 'none') === false) { await after(null); return false; }
    }
    await after(msg);
    return true;
  }
  function openTeams(s, pre) {
    const self = me() && s.id === me().id, want = { ...Object.fromEntries(A.teams().map(t => [t.id, A.store.roleIn(s, t.id) || 'none'])), ...pre }; let sup = !!s.is_admin, busy = false;
    const R = [['none', '없음'], ['staff', '직원'], ['admin', '관리자']];
    A.sheet({ title: `${s.name}님`, html: `${A.teams().map(t => `<div class="tm-r"><b>${A.nm(t.name)}</b><div class="seg" role="group" aria-label="${esc(t.name)}">${R.map(([k, l]) => `<button type="button" data-t="${t.id}" data-r="${k}">${l}</button>`).join('')}</div></div>`).join('')}
      ${self ? '' : '<div class="tm-r"><b>종합 관리자</b><div class="seg" role="group" aria-label="종합 관리자"><button type="button" data-s="0">아니요</button><button type="button" data-s="1">예</button></div></div>'}`,
      onOpen: el => {
        const paint = () => { el.querySelectorAll('[data-r]').forEach(b => { const on = want[b.dataset.t] === b.dataset.r; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); el.querySelectorAll('[data-s]').forEach(b => { const on = (b.dataset.s === '1') === sup; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); };
        el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { want[b.dataset.t] = b.dataset.r; paint(); }); el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { sup = b.dataset.s === '1'; paint(); }); paint();
      },
      actions: [{ label: '취소' }, { label: '저장', kind: 'primary', onClick: async close => {
        if (busy) return; busy = true;
        try {
          const turned = sup !== !!s.is_admin, none = !Object.values(want).some(r => r !== 'none');
          if (none && !sup) {                                                  // 팀이 하나도 안 남으면 퇴사 처리와 같아요
            if (s.is_admin || s.left) { A.toast('팀을 하나는 골라 주세요', true); return; }
            close(); if (A.teams().some(t => A.store.roleIn(s, t.id))) await quit(s); return;
          }
          if (turned && !sup) {                                                // 내리기 전에 팀부터. 팀이 없으면 내리는 순간 로그인이 막혀요
            for (const t of Object.keys(want)) if (want[t] !== 'none' && !A.store.roleIn(s, +t) && await setMember(+t, s.id, want[t]) === false) return;
          }
          if (turned) {
            if (!await A.confirm({ title: sup ? `${s.name}님을 종합 관리자로 할까요?` : `${s.name}님을 종합 관리자에서 뺄까요?`, text: sup ? '모든 팀을 보고 바꿀 수 있게 돼요.' : '', ok: sup ? '종합 관리자로' : '빼기' })) return;
            if (await A.api.rpc('admin_set_role', { p_admin_id: me().id, p_target_id: Number(s.id), p_is_admin: sup }) === false) return;
            s.is_admin = sup;
          }
          close();
          const r = await applyRoles(s, want);
          if (!r) await after(r === null && turned ? `${s.name}님을 종합 관리자${sup ? '로 바꿨어요' : '에서 뺐어요'}` : null);
        } finally { busy = false; }
      } }] });
  }
  function openPull() {
    const list = A.store.everyone().filter(s => !A.store.roleIn(s)), names = s => A.teams().filter(t => A.store.roleIn(s, t.id)).map(t => t.name).join(', ') || '팀 없음';
    if (!list.length) { A.toast('넣을 사람이 없어요'); return; }
    A.sheet({ title: `${(A.teamRow() || {}).name}에 넣기`, html: A.staffPick({ staff: list, attr: 'data-f="who"', note: names }) + '<p class="sheet-err" hidden></p>', onOpen: el => A.bindStaffPick(el),
      actions: [{ label: '취소' }, { label: '넣기', kind: 'primary', onClick: async (close, el) => {
        const id = Number(el.querySelector('[data-f="who"]').value), s = list.find(x => x.id === id), err = el.querySelector('.sheet-err');
        if (!s) { err.hidden = false; err.textContent = '직원을 골라 주세요'; return; }
        close(); await applyRoles(s, { ...Object.fromEntries(A.teams().map(t => [t.id, A.store.roleIn(s, t.id) || 'none'])), [A.teamId()]: 'staff' }, `${s.name}님을 넣었어요`);
      } }] });
  }
  // 스스로 가입해 팀을 기다리는 사람: 이름만 보여요
  const waitSec = list => list.length ? `<section class="sec ad-sec" id="adWait"><div class="sec-h"><h2>팀 없음</h2><span class="aside">${list.length}명</span></div>${list.map(s => `<div class="lrow ad-st"><span class="ad-main">${A.avatar(s.name)}<span class="lt">${A.nm(s.name)}</span></span><button class="btn sm hit" data-join="${s.id}" aria-label="${esc(s.name)}님을 팀에 넣기">넣기</button></div>`).join('')}</section>` : '';
  function bindWait(el, list) {
    el.querySelectorAll('[data-join]').forEach(b => b.onclick = () => withBusy(b, async () => {
      const s = list.find(x => String(x.id) === b.dataset.join);
      if (await setMember(A.teamId(), s.id, 'staff') === false) return;
      await after(`${s.name}님을 넣었어요`);
    }));
  }
  const teamsSec = list => list.length ? `<section class="sec ad-sec" id="adTeams"><div class="sec-h"><h2>팀</h2></div><div class="menu-list">${list.map(t => mrow(`data-tm="${t.id}"`, esc(t.name), `${(t.stores || []).map(esc).join(', ') || '매장 없음'}<br>직원 ${t.members} · 관리자 ${t.admins}<br>${t.is_home ? 'moetable.com' : t.slug ? 'moetable.com/' + esc(t.slug) : '주소 없음'}`)).join('')}</div></section>` : '';
  function bindTeams(el, list) { el.querySelectorAll('[data-tm]').forEach(b => b.onclick = () => openTeam(list.find(t => String(t.id) === b.dataset.tm))); }
  function openTeam(t) {
    let busy = false, home = !!t.on_home;
    const F = [['name', '이름', 20, ''], ...(t.is_home ? [] : [['slug', '손님 주소 moetable.com/', 20, '영어 소문자, 숫자'], ['title', '링크 제목', 40, ''], ['og_text', '링크 설명', 120, ''], ['og_image', '링크 그림 주소', 300, 'https://'], ['icon_url', '아이콘 주소', 300, 'https://']])];
    A.sheet({ title: t.name, html: F.map(([k, l, n, p]) => `<label class="fld-l">${l}<input class="fld" data-k="${k}" maxlength="${n}" autocomplete="off" autocapitalize="none" value="${esc(t[k] || '')}" placeholder="${p}"></label>`).join('') + (t.is_home ? '' : '<div class="fld-l">본점 주소에도 보이기<div class="seg" role="group" aria-label="본점 주소에도 보이기"><button type="button" data-h="0">아니요</button><button type="button" data-h="1">예</button></div></div>') + '<p class="sheet-err" hidden></p>',
      onOpen: el => { const bs = el.querySelectorAll('[data-h]'), paint = () => bs.forEach(b => { const on = (b.dataset.h === '1') === home; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); bs.forEach(b => b.onclick = () => { home = b.dataset.h === '1'; paint(); }); paint(); },
      actions: [{ label: '취소' }, { label: '저장', kind: 'primary', onClick: async (close, el) => {
        if (busy) return;
        const patch = {}; F.forEach(([k]) => { const v = el.querySelector(`[data-k="${k}"]`).value.trim(); if (v !== (t[k] || '')) patch[k] = v; });
        if (home !== !!t.on_home) patch.on_home = home;
        if (!Object.keys(patch).length) { close(); return; }
        busy = true; const r = await A.api.rpc('admin_update_team', { p_admin_id: me().id, p_team: t.id, p_patch: patch }); busy = false;
        if (r === false) return;
        close(); await after('팀을 고쳤어요');
      } }] });
  }
  // 지우면 무엇이 없어지는지 먼저 세어 보여요. 같은 이름의 먼저 있던 사람이 있으면 (실수로 만든 새 계정) 근무를 옮기고 지울 수 있어요
  async function del(s) {
    const id = Number(s.id), n = v => A.supa.from(v).select('*', { count: 'exact', head: true }).eq('staff_id', id).then(r => r.error ? 0 : r.count, () => 0);
    const [d, k, h] = await Promise.all([n('shift_view'), n('night_member_view'), n('submission_answer_view')]), to = firstOf(s), has = [d ? `근무 ${d}개` : '', k ? `야간 ${k}개` : '', h ? `희망 ${h}개` : ''].filter(Boolean).join(', ');
    // 근무 기록이 있으면 서버가 지우지 않아요 (supabase-v2-leave.sql). 같은 이름의 먼저 있던 사람이 있으면 옮기고 지울 수 있어요
    if (A.teamsLive && (d || k)) {
      if (!to) { A.toast(`${has}가 있어 지울 수 없어요`, true); return; }
      A.sheet({ title: `${s.name}님 계정을 지울까요?`, html: `<p class="sheet-p">${esc(has)}가 있어요.</p><div class="menu-list"><button class="menu-row" data-merge>${A.esc(to.name)}님에게 옮기고 지우기${I.chev}</button></div>`, actions: [{ label: '취소' }],
        onOpen: (el, close) => { el.querySelector('[data-merge]').onclick = () => { close(); merge(s, to); }; } });
      return;
    }
    if (!await A.confirm(A.teamsLive ? { title: `${s.name}님 계정을 지울까요?`, text: `${h ? `희망 ${h}개도 지워져요. ` : ''}되돌릴 수 없어요.`, ok: '지우기', danger: true } : { title: `${s.name}님을 삭제할까요?`, text: '배정된 근무는 빈 자리가 돼요. 되돌릴 수 없어요.', ok: '삭제', danger: true })) return;
    if (await A.api.rpc('admin_delete_staff', { p_admin_id: me().id, p_target_id: id }) === false) return;
    await after(`${s.name}님을 ${A.teamsLive ? '지웠어요' : '삭제했어요'}`);
  }
  // 실수로 하나 더 만든 계정: 근무와 희망을 같은 이름의 먼저 있던 사람에게 옮기고 지워요. 먼저 있던 사람이 퇴사했으면 다시 들어와요
  const firstOf = s => A.store.isTwin(s.id) ? [...A.store.everyone(), ...A.store.gone()].filter(x => x.raw === s.raw && Number(x.id) < Number(s.id)).sort((a, b) => a.id - b.id)[0] : null;
  async function merge(s, to = firstOf(s)) {
    if (!to || !await A.confirm({ title: '같은 사람인가요?', text: `${s.name}님의 근무와 희망을 ${to.name}님에게 옮기고 계정을 지워요.\n겹치는 날은 지난 것도 근무는 빈 자리가 되고 야간은 지워져요.`, ok: '옮기고 지우기', danger: true })) return;
    const r = await A.api.rpc('admin_merge_staff', { p_admin_id: me().id, p_target_id: Number(s.id), p_to_id: Number(to.id) }); if (r === false) return;
    await after(`근무 ${r && r.n || 0}개를 옮겼어요${r && r.left ? `. 겹친 ${r.left}개는 옮기지 않았어요` : ''}`);
  }
  async function bulkPin() {
    const np = await A.prompt({ title: '임시 PIN 한 번에 정하기', text: 'PIN도 메이트유도 없는 직원에게 같은 PIN이 적용돼요.', label: '임시 PIN (숫자 6자리)', inputmode: 'numeric', maxlength: 6, validate: pinCheck, ok: '정하기' });
    if (np === null) return;
    const n = await A.api.rpc('admin_set_default_pin', { p_admin_id: me().id, p_new_pin: np });
    if (n === false) return;
    await after(`임시 PIN을 ${typeof n === 'number' ? n : 0}명에게 정했어요`, null);
  }

  // 화면은 40-adm.js 부터가 그려요. 여기는 창과 쓰기만
  A.adminActs = {
    setStage, addNightQ, nightTally, openNightDow, openNightFix, openNightAdd, openStore, staffMenu, openStaff, openStaffAdd, openPull, openTeam, openTeams, bulkPin, unlock, leave, quit, setSubmits, OUT, openGone, rejoin, del, setMember, applyRoles, act, need, loginTag, dateOf, dayText, roleTag, after, withBusy, v2db,
    remind,
    setMonth: ym => { admYM = ym; },
  };
}
