// 주 단위로 내는 팀의 제출 화면과 팀 설정의 제출 단위 (supabase-v2-periods.sql). 한 달 팀은 30-submit.js 그대로예요.
// 달력이 곧 고르는 칸이에요: 한 줄이 기간의 첫날부터 이레, 여는 날마다 한 번 누르면 끝. 모두 쉬는 날은 좁게. 위는 주간, 아래는 야간 (선은 주가 바뀌는 곳). 기간을 넘기면 다음 2주의 열림과 마감
{
  const A = window.App, esc = A.esc, U = A.unit, ANY = '상관없음', NO = '출근불가능';
  const dow = ds => A.parse(ds).getDay(), wd = ds => `${U.md(ds)} (${A.DAYS[dow(ds)]})`, sh = ds => `${+ds.slice(5, 7)}/${+ds.slice(8)}(${A.DAYS[dow(ds)]})`, cls = ds => dow(ds) === 0 ? ' sun' : dow(ds) === 6 ? ' sat' : '';
  let key = null, busy = false; const picks = {}, editing = {};                  // '직원|팀|첫날' → 고르던 것 · 수정하기를 눌렀음
  const KEEP = 'period_picks'; try { const k = JSON.parse(sessionStorage.getItem(KEEP) || '{}'); Object.assign(picks, k.picks); Object.assign(editing, k.editing); } catch (e) { /* 저장소를 못 쓰면 메모리만 */ }
  const keep = () => { try { sessionStorage.setItem(KEEP, JSON.stringify({ picks, editing })); } catch (e) { /* 이번만 */ } };
  // 달로 고르다 만 것(30-submit.js 가 남긴 것)이 이 기간에 있으면 이어요
  const fromMonth = (id, days) => { const out = {}; try { const p = (JSON.parse(sessionStorage.getItem('submit_picks') || '{}').picks) || {}, ds = new Set(days); Object.entries(p).forEach(([k, m]) => { if (k.startsWith(id)) Object.entries(m).forEach(([q, v]) => { if (q[0] === 'd' && ds.has(q.slice(2))) out[q] = v; }); }); } catch (e) { /* 없는 것으로 */ } return out; };
  const dueTag = p => { const n = Math.round((A.parse(p.due) - A.parse(A.today())) / 864e5); return n < 0 ? '<b class="red">마감 지남</b>' : `<b class="${n < 2 ? 'red' : ''}">${n ? `${n}일 남음` : '오늘까지'}</b>`; };
  A.nightUnit = nq => new Set(nq.map(n => n.date)).size === nq.length ? '일' : '건';   // 같은 날 두 매장의 야간을 물으면 날이 아니라 건으로
  A.openPeriod = k => { key = k; };                                             // 알림에서 그 기간으로

  A.periodSubmit = async el => {
    const l = U.list(), s = A.session, next = U.next();
    // 처음 뜨는 것: 받는 중인데 안 낸 것 → 받는 중 → 다음 것
    if (!l.some(p => p.starts === key)) key = (l.find(p => p.submit_open && !p.sent) || l.find(p => p.submit_open) || l.find(p => p.starts === next) || l[l.length - 1]).starts;
    const p = U.of(key), days = U.days(key), i = l.indexOf(p), [nq, saved, rest] = await Promise.all([A.store.nightQuestions(key), A.store.submission(key), A.store.restDays(key)]);
    const stores = A.FLOORS.map(f => f[0]), one = stores.length === 1, shut = ds => stores.every(w => rest.has(ds + '|' + w));
    const id = `${s.id}|${A.teamId()}|${key}`, live = p.submit_open, done = !live || (p.sent && !editing[id]), off = (A.teamRow() || {}).submits === false && !editing[id] && !p.sent;
    const map = done ? { ...saved } : picks[id] || (picks[id] = { ...saved, ...fromMonth(`${s.id}|${A.teamId()}|`, days) });
    if (!done) days.forEach(ds => { if (rest.has(ds + '|' + map['d:' + ds])) delete map['d:' + ds]; });      // 고른 뒤에 쉬는 요일이 된 날은 다시 골라요
    // 매장이 하나면 가능 / 불가. 저장되는 값은 달로 낼 때와 같아요 (상관없음으로 낸 답도 가능으로 보여요)
    const kinds = one ? [[stores[0], '가능'], [NO, '불가']] : [...stores.map(w => [w, w]), [ANY, ANY], [NO, '불가']], isOn = (ds, v) => { const c = map['d:' + ds]; return c === v || (one && v === stores[0] && c === ANY); };
    const tint = v => A.THEMES[v] ? ` style="--c:${A.THEMES[v].c};--on:${A.THEMES[v].on || '#fff'}"` : '';
    const btn = (attr, on, c, t, lab, dis, v) => `<button class="pd-b ${c}"${tint(v)} ${attr} aria-pressed="${on}" aria-label="${esc(lab)}"${dis ? ' disabled' : ''}>${esc(t)}</button>`, mark = (c, t, lab, v) => `<span class="pd-b on ${c}"${tint(v)} aria-label="${esc(lab)}">${esc(t)}</span>`, none = '<span class="pd-b none" aria-label="미선택"></span>';
    const num = ds => +ds.slice(8) === 1 ? `${+ds.slice(5, 7)}/1` : +ds.slice(8), head = ds => `<span class="pd-n${cls(ds)}" aria-hidden="true"><b class="pd-w1">${A.DAYS[dow(ds)]}</b><small>${num(ds)}</small></span>`;
    const cell = ds => { if (shut(ds)) return `<div class="pd-d shut">${head(ds)}</div>`; const k = kinds.find(([v]) => isOn(ds, v));
      return `<div class="pd-d" role="group" aria-label="${wd(ds)}">${head(ds)}${done && p.sent || done && k ? (k ? mark(k[0] === NO ? 'no' : k[0] === ANY ? 'any' : 'ok', k[1], `${wd(ds)} ${k[1]}`, k[0]) : none) : kinds.map(([v, t]) => btn(`data-d="${ds}" data-c="${esc(v)}"`, isOn(ds, v), v === NO ? 'no' : v === ANY ? 'any' : 'ok', t, `${wd(ds)} ${t}`, done || rest.has(ds + '|' + v), v)).join('')}</div>`; };
    const night = w => nq.filter(n => w.includes(n.date)).map(n => { const c = map['n:' + n.id], lab = `${wd(n.date)} 야간`; return `<div class="pd-m" role="group" aria-label="${lab}"><span><b>${+n.date.slice(8)}일</b> <i class="${cls(n.date).trim()}">(${A.DAYS[dow(n.date)]})</i>${one ? '' : ` ${esc(n.wp)}`}</span>${done && (p.sent || c) ? (c ? mark(c === '가능' ? 'ng' : 'no', c === '가능' ? '가능' : '불가', lab) : '<span class="pd-no">미선택</span>') : btn(`data-n="${n.id}" data-c="가능"`, c === '가능', 'ng', '가능', `${lab} 가능`, done) + btn(`data-n="${n.id}" data-c="불가능"`, c === '불가능', 'no', '불가', `${lab} 불가`, done)}</div>`; }).join('');
    const weeks = []; for (let k = 0; k < days.length; k += 7) weeks.push(days.slice(k, k + 7));
    const cols = w => [...w, ...Array(7 - w.length).fill(null)].map(ds => ds === null || shut(ds) ? '28px' : 'minmax(0,1fr)').join(' ');
    // 야간을 묻는 기간만 두 묶음. 안 고른 수는 묶음마다 (고르는 중이거나 낸 뒤에만)
    const open = days.filter(ds => !shut(ds)), ask = nq.filter(n => days.includes(n.date)), two = ask.length > 0, nu = A.nightUnit(ask), left = () => open.filter(ds => !map['d:' + ds]).length, nleft = () => ask.filter(n => !map['n:' + n.id]).length;
    const sec = (k, t, body) => `<section class="sec" aria-labelledby="pd-${k}"><div class="sec-h"><h2 id="pd-${k}">${t}</h2><span class="aside" data-left="${k}"></span></div><div class="pd-cal${one ? '' : ' many'}${done && !p.sent ? ' wait' : ''}">${body}</div></section>`;
    const dayCal = weeks.map(w => `<div class="pd-w" style="grid-template-columns:${cols(w)}">${w.map(cell).join('')}</div>`).join(''), nightCal = weeks.map(night).filter(Boolean).map(h => `<div class="pd-nw">${h}</div>`).join('');
    const more = l.slice(i + 1, i + 3), stat = live ? `<span class="tag green">${p.sent ? '제출함' : '제출 받는 중'}</span><span>마감 ${wd(p.due)}</span>${dueTag(p)}` : p.starts > A.today() && p.opens > A.today() ? `<span class="tag soft">받기 전</span><span>${wd(p.opens)}부터</span>` : `<span class="tag soft">마감</span>${p.sent ? '<span>제출함</span>' : ''}`;
    el.innerHTML = `${A.pageHead('시프트 제출')}<div class="datebar sb-mbar"><button class="nav" data-m="-1" aria-label="앞 기간"${i ? '' : ' disabled'}>${A.ICON.prev}</button><div class="dlabel">${U.name(key, undefined, true)}</div><button class="nav" data-m="1" aria-label="다음 기간"${l[i + 1] ? '' : ' disabled'}>${A.ICON.next}</button></div>
      <div class="pd-top">${stat}</div>
      ${off && live ? `${A.emptyBox('submit', '제출 대상이 아니에요')}<button class="btn lg" id="pdAny">제출하기</button>` : `${two ? sec('d', '주간', dayCal) + sec('n', `${A.ICON.moon || ''}야간`, nightCal) : `<div class="pd-cal${one ? '' : ' many'}${done && !p.sent ? ' wait' : ''}">${dayCal}</div>`}
      ${live ? `<div class="pd-cta">${done ? '<button class="btn lg" id="pdEdit">수정하기</button>' : '<button class="btn lg primary" id="sbGo">제출하기</button>' + (two ? '' : '<p class="note" data-left="d"></p>')}</div>` : ''}`}
      ${more.length ? `<section class="sec pd-next"><div class="sec-h"><h2>다음 제출</h2></div>${more.map(x => `<div class="lrow"><span class="lm"><span class="lt">${U.name(x.starts, undefined, true)}</span></span><span class="pd-od"><span>${sh(x.opens)} 열림</span><span>${sh(x.due)} 마감</span></span></div>`).join('')}</section>` : ''}`;
    const paint = () => el.querySelectorAll('[data-left]').forEach(x => { const d = x.dataset.left === 'd', n = done && !p.sent ? 0 : d ? left() : nleft(); x.hidden = !n; x.textContent = n ? `미선택 ${n}${d ? '일' : nu}` : ''; }); paint();
    el.querySelectorAll('button.pd-b').forEach(b => b.onclick = () => { const d = b.dataset.d, q = d ? 'd:' + d : 'n:' + b.dataset.n, was = d ? isOn(d, b.dataset.c) : map[q] === b.dataset.c; if (was) delete map[q]; else map[q] = b.dataset.c; keep();
      el.querySelectorAll(d ? `[data-d="${d}"]` : `[data-n="${b.dataset.n}"]`).forEach(x => x.setAttribute('aria-pressed', String(d ? isOn(d, x.dataset.c) : map[q] === x.dataset.c))); paint(); });
    el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { key = l[i + +b.dataset.m].starts; A.render(); });
    const on = (q, f) => { const b = el.querySelector(q); if (b) b.onclick = () => f(b); };
    on('#pdAny', () => { editing[id] = true; keep(); A.render(); });
    on('#pdEdit', () => { editing[id] = true; picks[id] = { ...saved }; keep(); A.render({ keep: true }); });
    on('#sbGo', async b => {
      if (busy) return; const n = left();
      if (n && !await A.confirm({ title: `${two ? '주간' : '미선택'} ${n}일${nleft() ? `, 야간 ${nleft()}${nu}` : ''}은 비워 두고 제출할까요?`, ok: '제출하기', cancel: '더 고르기' })) return;
      const nid = new Set(nq.map(x => 'n:' + x.id)), ds = new Set(days), answers = Object.entries(map).filter(([q]) => q[0] === 'd' ? ds.has(q.slice(2)) : nid.has(q)).map(([qkey, choice]) => ({ qkey, choice }));
      busy = true; b.setAttribute('aria-busy', 'true'); const r = await A.api.rpc('submit_period', { p_staff_id: s.id, p_team: A.teamId(), p_starts: key, p_answers: answers }); busy = false; b.removeAttribute('aria-busy');
      if (r === false) return; delete picks[id]; delete editing[id]; keep(); await A.store.loadStatus(); await A.render({ keep: true }); A.toast('제출했어요');
    });
  };

  // ── 팀 설정: 제출 단위 (종합 관리자) ── 처음 여는 값은 바꿀 수 있는 가장 이른 날. 서버가 한 번 더 봐요
  const rulesOf = async t => { const r = await A.supa.from('submit_rule_view').select('*').eq('team_id', t); return r.error ? null : (r.data || []).sort((a, b) => a.starts.localeCompare(b.starts)); };
  const live = rs => rs.find(r => (!r.ends || r.ends >= A.today())) || null;
  A.unitText = t => { const l = U.list(t).filter(p => p.ends >= A.today()); return l.length ? `${Math.max(...l.map(p => Math.ceil((Math.round((A.parse(p.ends) - A.parse(p.starts)) / 864e5) + 1) / 7)))}주` : '한 달'; };
  A.unitSheet = async (t, saved) => {
    const rs = await rulesOf(t.id); if (!rs) { A.toast('불러오지 못했어요', true); return; }
    const cur = live(rs), today = A.today(), firstOf = ds => ds.slice(8) === '01' ? ds : A.ymShift(ds.slice(0, 7), 1) + '-01', ms = Array.from({ length: 6 }, (_, i) => A.ymShift(today.slice(0, 7), i + 1));
    let weeks = cur ? cur.weeks : 0, due = cur ? cur.due_before : 7, from = cur ? cur.starts : U.plus(today, (8 - (A.parse(today).getDay() || 7)) % 7 || 7), month = firstOf(cur ? U.plus(today, 1) : today).slice(0, 7);
    A.sheet({ title: `${t.name} 제출 단위`, html: '<div data-u></div><p class="sheet-err" hidden></p>', onOpen: el => {
      const box = el.querySelector('[data-u]'), draw = () => {
        let at = from; while (weeks && U.plus(at, weeks * 7) <= today) at = U.plus(at, weeks * 7);   // 지난 기간은 건너뛰고
        const rows = weeks ? [0, 1, 2].map(i => { const s = U.plus(at, i * weeks * 7); return [s, U.plus(s, weeks * 7 - 1), U.plus(s, -weeks * 7), U.plus(s, -due)]; }) : [], dues = [...new Set([3, 5, 7, 10, 14, due])].filter(n => n <= weeks * 7).sort((a, b) => a - b);
        box.innerHTML = `<div class="seg" role="radiogroup" aria-label="제출 단위">${[[0, '한 달'], [2, '2주']].map(([w, n]) => `<button type="button" role="radio" class="${weeks === w ? 'on' : ''}" aria-checked="${weeks === w}" data-w="${w}">${n}</button>`).join('')}</div>
          ${weeks ? `<div class="fld-row"><label class="fld-l">첫날<input class="fld" type="date" data-f value="${from}" min="${cur && cur.starts < today ? cur.starts : today}"></label><label class="fld-l">마감<select class="fld" data-due>${dues.map(n => `<option value="${n}"${n === due ? ' selected' : ''}>시작 ${n}일 전</option>`).join('')}</select></label></div>
          <table class="ad-tb pd-pv"><thead><tr><th>기간</th><th class="r">열림</th><th class="r">마감</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${U.span(r[0], r[1], true)}</b></td><td class="r">${sh(r[2])}</td><td class="r">${sh(r[3])}</td></tr>`).join('')}</tbody></table>` : cur ? `<label class="fld-l">시작하는 달<select class="fld" data-mo>${ms.map(m => `<option value="${m}"${m === month ? ' selected' : ''}>${+m.slice(0, 4)}년 ${+m.slice(5)}월</option>`).join('')}</select></label>` : ''}`;
        el.querySelector('.sheet-err').hidden = true;
        box.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { weeks = +b.dataset.w; if (weeks && due > weeks * 7) due = 7; draw(); });
        const f = box.querySelector('[data-f]'), d = box.querySelector('[data-due]'), m = box.querySelector('[data-mo]'); if (f) f.onchange = () => { if (f.value) { from = f.value; draw(); } }; if (d) d.onchange = () => { due = +d.value; draw(); }; if (m) m.onchange = () => { month = m.value; };
      }; draw(); },
      actions: [{ label: '취소' }, { label: '저장', kind: 'primary', onClick: async (close, el) => {
        if (busy) return; if (!weeks && !cur) { close(); return; }
        const b = el.querySelector('.sheet-a .primary'); busy = true; b.setAttribute('aria-busy', 'true');
        const s = A.session, r = await A.api.direct('admin_set_submit_rule', { p_admin_id: s.id, p_pin: s.pin, p_team: t.id, p_starts: weeks ? from : month + '-01', p_weeks: weeks || null, p_due_before: due }); busy = false; b.removeAttribute('aria-busy');
        if (r.error) { const e = el.querySelector('.sheet-err'); e.hidden = false; e.textContent = r.text; return; }   // 「2월 12일부터 바꿀 수 있어요」 같은 답을 그 자리에
        close(); await saved(); A.toast(weeks ? `${U.md(from)}부터 ${weeks}주씩 받아요` : `${+month.slice(5)}월부터 한 달씩 받아요`);
      } }] });
  };
}
