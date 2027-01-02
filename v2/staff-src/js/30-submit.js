// 시프트 제출 (운영 staff.html 1355-1401): 달 고르기, 날짜마다 한 번 눌러 고르기 + 야간 가능/불가, 낸 뒤 요약과 고치기
// 날은 그 달 모든 날. 안 고른 날은 보내지 않아요 (빈칸으로 남음). 야간은 비워 둬도 돼요.
{
  const A = window.App;
  const esc = A.esc;
  // 팀이 있으면 지금 보는 팀의 매장 모두 (가림은 손님에게만). 없으면 가린 매장을 빼요
  const STORES = () => A.teamsLive ? A.FLOORS.map(f => f[0]) : A.openStores();
  const ANY = '상관없음', NO = '출근불가능';
  const N_OK = '가능', N_NO = '불가능';              // DB 값 (화면 글자는 가능 / 불가)
  let subYM = null;                                  // 고른 달 (처음엔 startYM)
  const picks = {};                                  // '직원id|팀|ym' → {qkey: choice} (다시 그려도 고른 값 유지)
  const editing = {};                                // '직원id|팀|ym' → 고치기를 눌렀음
  // 새로고침(25-fresh.js)이나 앱을 나갔다 와도 고르던 것이 남게 이 창의 저장소에 둬요. 제출하면 지워요
  const KEEP = 'submit_picks';
  try { const k = JSON.parse(sessionStorage.getItem(KEEP) || '{}'); Object.assign(picks, k.picks); Object.assign(editing, k.editing); } catch (e) { /* 저장소를 못 쓰면 메모리만 */ }
  const keep = () => { try { sessionStorage.setItem(KEEP, JSON.stringify({ picks, editing })); } catch (e) { /* 이번만 */ } };
  // 팀이 생기기 전에 고르던 것(팀 0)은 본점팀 것으로 옮겨요. 이제 다른 팀이 된 매장을 고른 칸은 빼요
  function adopt(id, ym, key) {
    const old = `${id}|0|${ym}`;
    if (!A.teamsLive || key === old || !picks[old] || picks[key] || !((A.teamRow() || {}).is_home || A.teams().length === 1)) return;
    const mine = new Set([...STORES(), ANY, NO]);
    picks[key] = Object.fromEntries(Object.entries(picks[old]).filter(([q, v]) => !q.startsWith('d:') || mine.has(v)));
    if (editing[old]) editing[key] = true;
    delete picks[old]; delete editing[old]; keep();
  }
  let busy = false;

  const nextYM = () => A.ymShift(A.ymOf(A.today()), 1);
  // 처음 여는 달: 열린 달 중 다음 달부터 가장 이른 달 → 없으면 이번 달 → 그래도 없으면 가장 늦게 열린 달.
  // 지난 달(10월)이 열린 채 남아 있으면 그 달이 먼저 뜨던 것을 고쳤어요 (2026-11-21)
  const startYM = open => { const cur = A.ymOf(A.today()), nx = nextYM(); return open.find(x => x >= nx) || open.find(x => x >= cur) || open[open.length - 1] || nx; };
  const ymLabel = ym => { const [y, m] = ym.split('-').map(Number); return `${y}년 ${m}월`; };
  const monOf = ym => +ym.slice(5);
  const hrs = h => String(h || '').replace('-', '~');
  const cls = ds => { const d = A.parse(ds).getDay(); return d === 0 ? ' sun' : d === 6 ? ' sat' : ''; };
  const monthDates = ym => {
    const [y, m] = ym.split('-').map(Number), out = [];
    for (let d = new Date(y, m - 1, 1); d.getMonth() === m - 1; d.setDate(d.getDate() + 1)) out.push(A.ymd(d));
    return out;
  };
  const dateLbl = ds => `<span class="sb-date${cls(ds)}" aria-hidden="true"><b>${+ds.slice(8)}</b><small>${A.DAYS[A.parse(ds).getDay()]}</small></span>`;

  function monthBar(ym) {
    return `<div class="datebar sb-mbar"><button class="nav" data-m="-1" aria-label="이전 달">${A.ICON.prev}</button><div class="dlabel">${ymLabel(ym)}</div><button class="nav" data-m="1" aria-label="다음 달">${A.ICON.next}</button></div>`;
  }
  function bindMonthBar(el) {
    el.querySelectorAll('.sb-mbar [data-m]').forEach(b => b.onclick = () => { subYM = A.ymShift(subYM, +b.dataset.m); A.render(); });
  }

  function choiceBtn(ds, v, cur, rest) {
    const on = cur === v, label = A.fmt(ds);
    if (STORES().includes(v)) {
      if (rest.has(ds + '|' + v)) return `<button class="sb-c off" disabled aria-label="${label} ${esc(A.storeName(v))} 휴무"><img src="${A.logo(v)}" alt=""><span>휴무</span></button>`;
      const t = A.THEMES[v];
      return `<button class="sb-c" data-d="${ds}" data-c="${esc(v)}" aria-pressed="${on}" aria-label="${label} ${esc(A.storeName(v))}" style="--c:${t.cl || t.c};--cs:${t.cs};--ci:${t.ci}"><img src="${A.logo(v)}" alt=""><span>${esc(v)}</span></button>`;
    }
    const any = v === ANY;
    return `<button class="sb-c ${any ? 'any' : 'no'}" data-d="${ds}" data-c="${v}" aria-pressed="${on}" aria-label="${label} ${any ? ANY : '출근 불가'}"><span>${any ? ANY : '불가'}</span></button>`;
  }
  function nightRow(n, cur, more = '') {
    const ans = v => `<button class="sb-c ${v === N_OK ? 'any' : 'no'}" data-n="${n.id}" data-a="${v}" aria-pressed="${cur === v}" aria-label="${n.date ? A.fmt(n.date) : esc(n.label)} 야간 ${v === N_OK ? '가능' : '불가'}"><span>${v === N_OK ? '가능' : '불가'}</span></button>`;
    const head = n.date && n.wp
      ? `${dateLbl(n.date)}<div class="sb-nm"><img src="${A.logo(n.wp)}" alt=""><span><b>${esc(n.wp)} 야간</b><small>${esc(hrs(n.hours))}</small></span></div>`
      : `<div class="sb-nm"><span><b>${esc(n.label || '야간')}</b></span></div>`;
    return `<div class="sb-row sb-n${more}" role="group" aria-label="${n.date ? A.fmt(n.date) : esc(n.label)} 야간">${head}<div class="sb-ans">${ans(N_OK)}${ans(N_NO)}</div></div>`;
  }

  function renderForm(el, ym, dates, nights, map, key, rest) {
    const m = monOf(ym);
    dates.forEach(ds => { if (rest.has(ds + '|' + map['d:' + ds])) delete map['d:' + ds]; });   // 고른 뒤에 쉬는 요일이 된 날은 다시 골라요 (서버도 받지 않아요)
    const two = nights.length > 0, nu = A.nightUnit(nights), wk = ds => A.ymd(new Date(A.parse(ds).getTime() - (A.parse(ds).getDay() + 6) % 7 * 864e5)), turn = (l, i) => i && l[i] && l[i - 1] && wk(l[i]) !== wk(l[i - 1]) ? ' sb-wk' : '';   // 주가 바뀌는 줄
    const rows = dates.map((ds, i) => `<div class="sb-row sb-d${turn(dates, i)}" role="group" aria-label="${A.fmt(ds)}">${dateLbl(ds)}<div class="sb-cs" style="--n:${STORES().length + 2}">${[...STORES(), ANY, NO].map(v => choiceBtn(ds, v, map['d:' + ds], rest)).join('')}</div></div>`).join('');
    el.innerHTML = `${A.pageHead(`${m}월 시프트 제출`)}${monthBar(ym)}
      <div class="sb-stat"><span class="tag green">제출 받는 중</span><b data-s="cnt"></b></div>
      <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${dates.length}" aria-label="고른 날"><i></i></div>
      <section class="sec sb-sec"><div class="sec-h"><h2>${two ? '주간' : '날짜별 근무지'}</h2>${two ? '<span class="aside" data-s="day"></span>' : ''}</div>${rows}</section>
      ${two ? `<section class="sec sb-sec"><div class="sec-h"><h2>${A.ICON.moon || ''}야간</h2><span class="aside" data-s="night"></span></div>${nights.map((n, i) => nightRow(n, map['n:' + n.id], turn(nights.map(x => x.date), i))).join('')}</section>` : ''}
      <div class="cta"><button class="btn lg primary" id="sbGo">제출하기</button><p class="note" data-s="left" hidden></p></div>`;

    const stats = () => {
      const done = dates.filter(d => map['d:' + d]).length, left = dates.length - done;
      el.querySelector('[data-s="cnt"]').textContent = `${done}/${dates.length}일`;
      const bar = el.querySelector('.prog');
      bar.setAttribute('aria-valuenow', String(done));
      bar.querySelector('i').style.width = `${Math.round(done / dates.length * 100)}%`;
      const note = el.querySelector('[data-s="left"]');
      const nleft = nights.filter(n => !map['n:' + n.id]).length, day = left ? `${left}일` : '', night = nleft ? `${nleft}${nu}` : '', put = (k, t) => { const x = el.querySelector(`[data-s="${k}"]`); if (x) x.textContent = t && `미선택 ${t}`; };
      put('day', day); put('night', night);
      note.hidden = !(day || night); note.textContent = two ? [day && `주간 ${day}`, night && `야간 ${night}`].filter(Boolean).join(' · ') + ' 미선택' : `미선택 ${day}`;
    };
    stats();
    // 누르면 그 줄만 바꿔요 (다시 누르면 지워져요)
    el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
      const q = 'd:' + b.dataset.d, v = b.dataset.c;
      if (map[q] === v) delete map[q]; else map[q] = v;
      keep();
      b.closest('.sb-cs').querySelectorAll('[data-c]').forEach(x => x.setAttribute('aria-pressed', String(map[q] === x.dataset.c)));
      stats();
    });
    el.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
      const q = 'n:' + b.dataset.n, v = b.dataset.a;
      if (map[q] === v) delete map[q]; else map[q] = v;
      keep();
      b.closest('.sb-ans').querySelectorAll('[data-a]').forEach(x => x.setAttribute('aria-pressed', String(map[q] === x.dataset.a)));
      stats();
    });
    el.querySelector('#sbGo').onclick = e => submit(e.currentTarget, ym, dates, nights, map, key);
    bindMonthBar(el);
  }

  async function submit(btn, ym, dates, nights, map, key) {
    if (busy) return;
    const s = A.session;
    if (!s) { A.auth.openLogin(); return; }
    const un = dates.filter(d => !map['d:' + d]).length, nn = nights.filter(n => !map['n:' + n.id]).length;
    if (un && !await A.confirm({ title: `${nights.length ? '주간' : '미선택'} ${un}일${nn ? `, 야간 ${nn}${A.nightUnit(nights)}` : ''}은 비워 두고 제출할까요?`, text: '마감 전까지 수정할 수 있어요.', ok: '제출하기', cancel: '더 고르기' })) return;
    // 고른 것만 보내요 (이 달 날짜와 지금 있는 야간 문항만). 야간은 안 고른 문항도 빈 값으로 보내요: 하나도 안 보내면 서버가 야간 문항을 못 받은 옛 화면으로 보고 냈던 답을 남겨요
    const keys = [...dates.map(d => 'd:' + d), ...nights.map(n => 'n:' + n.id)];
    const answers = keys.filter(q => map[q] || q.startsWith('n:')).map(q => ({ qkey: q, choice: map[q] || '' }));
    busy = true; btn.setAttribute('aria-busy', 'true');
    const r = await A.api.rpc('submit_shift', { p_staff_id: s.id, p_ym: ym, p_answers: answers, ...A.teamArg() });
    busy = false; btn.removeAttribute('aria-busy');
    if (r === false) return;
    delete editing[key]; delete picks[key]; keep();
    await A.render({ keep: true });
    A.toast(`${monOf(ym)}월 시프트를 제출했어요`);
  }

  function renderDone(el, ym, dates, nights, saved, key) {
    const m = monOf(ym);
    const cnt = v => dates.filter(d => saved['d:' + d] === v).length;
    const done = dates.filter(d => saved['d:' + d]).length, blank = dates.length - done;
    const row = (inner, n, unit = '일') => `<div class="lrow sb-sum"><span class="lm"><span class="lt">${inner}</span></span><span class="la"><b>${n}${unit}</b></span></div>`;
    const sums = STORES().map(wp => row(`<img class="sb-lg" src="${A.logo(wp)}" alt="">${esc(A.storeName(wp))}`, cnt(wp))).join('')
      + row(ANY, cnt(ANY)) + row('출근 불가', cnt(NO)) + (blank ? row('미선택', blank) : '');
    const nOk = nights.filter(n => saved['n:' + n.id] === N_OK).length, nNo = nights.filter(n => saved['n:' + n.id] === N_NO).length, nNone = nights.length - nOk - nNo, nu = A.nightUnit(nights);
    el.innerHTML = `${A.pageHead(`${m}월 시프트 제출 완료`, '마감 전까지 수정 가능')}${monthBar(ym)}
      <div class="sb-stat"><span class="tag green">제출 받는 중</span><b>${done}/${dates.length}일</b></div>
      <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${dates.length}" aria-valuenow="${done}" aria-label="제출한 날"><i style="width:${Math.round(done / dates.length * 100)}%"></i></div>
      <section class="sec sb-sec"><div class="sec-h"><h2>${nights.length ? '주간' : '제출 내용'}</h2></div>${sums}</section>
      ${nights.length ? `<section class="sec sb-sec"><div class="sec-h"><h2>${A.ICON.moon || ''}야간</h2></div>
        ${row('가능', nOk, nu)}${row('불가', nNo, nu)}${nNone ? row('미선택', nNone, nu) : ''}</section>` : ''}
      <div class="cta"><button class="btn lg" id="sbEdit">수정하기</button></div>`;
    el.querySelector('#sbEdit').onclick = () => {
      editing[key] = true; picks[key] = { ...saved }; keep();
      A.render({ keep: true });
      A.toast('수정 후 다시 제출해 주세요');
    };
    bindMonthBar(el);
  }

  A.screen('submit', {
    async render(el) {
      el.dataset.theme = 'all';
      const s = A.session;
      if (!s) {
        el.innerHTML = `${A.pageHead('시프트 제출')}${A.emptyBox('submit', '로그인이 필요해요')}
          <button class="btn lg primary" id="sbLogin">로그인하기</button>`;
        el.querySelector('#sbLogin').onclick = () => A.auth.openLogin();
        return;
      }
      await A.store.loadStatus();
      if (A.unit.list().some(p => p.ends >= A.today())) return A.periodSubmit(el);   // 주 단위로 내는 팀 (29-period.js)
      const open = A.store.openMonths();
      if (!subYM) subYM = startYM(open);
      const ym = subYM;
      if (!open.includes(ym)) {
        el.innerHTML = `${A.pageHead(`${monOf(ym)}월 시프트 제출`)}${monthBar(ym)}${A.emptyBox('lock', '제출 기간이 아니에요')}
          ${open.length ? `<div class="sb-jump">${open.map(x => `<button class="btn" data-ym="${x}">${ymLabel(x)} 제출하기</button>`).join('')}</div>` : ''}`;
        el.querySelectorAll('[data-ym]').forEach(b => b.onclick = () => { subYM = b.dataset.ym; A.render(); });
        bindMonthBar(el);
        return;
      }
      const [allNights, saved, rest] = await Promise.all([A.store.nightQuestions(ym), A.store.submission(ym), A.store.restDays(ym)]);
      const nights = allNights.filter(n => A.teamsLive || !A.isHidden(n.wp));
      const dates = monthDates(ym), key = `${s.id}|${A.teamId()}|${ym}`;
      adopt(s.id, ym, key);
      if (Object.keys(saved).length && !editing[key]) { renderDone(el, ym, dates, nights, saved, key); return; }
      if ((A.teamRow() || {}).submits === false && !editing[key]) {               // 근무 제출이 꺼진 사람. 그래도 낼 수 있어요
        el.innerHTML = `${A.pageHead(`${monOf(ym)}월 시프트 제출`)}${monthBar(ym)}${A.emptyBox('submit', '제출 대상이 아니에요')}<button class="btn lg" id="sbAny">제출하기</button>`;
        el.querySelector('#sbAny').onclick = () => { editing[key] = true; keep(); A.render(); };
        bindMonthBar(el); return;
      }
      const map = picks[key] || (picks[key] = { ...saved });
      renderForm(el, ym, dates, nights, map, key, rest);
    },
  });
}
